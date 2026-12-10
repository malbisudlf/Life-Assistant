"""Tests del backend del taller de Qwen (`taller/README.md`). Escritos por Qwen y corregidos.

Cubre la autenticación por token, el listado de documentos de OneDrive,
la lectura de un documento, la búsqueda de resúmenes y el registro de la
herramienta en el diccionario de Jarvis.
"""

import json

import main
from conftest import FakeResponse


def _cabecera(token):
    return {"Authorization": f"Bearer {token}"}


def test_sin_token_configurado(client, monkeypatch):
    """Sin TALLER_TOKEN configurado, cualquier petición da 401."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "")
    r = client.get("/taller/documentos", headers=_cabecera("x"))
    assert r.status_code == 401


def test_token_incorrecto_o_falta(client, monkeypatch):
    """Con token configurado: token distinto o ausencia de cabecera → 401."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")

    r = client.get("/taller/documentos", headers=_cabecera("otro"))
    assert r.status_code == 401

    r = client.get("/taller/documentos")
    assert r.status_code == 401


def test_listado_documentos(client, monkeypatch):
    """Con token correcto, filtra los documentos legibles de OneDrive."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    monkeypatch.setattr(main, "_drive_token", lambda: "t")

    item_pdf = {
        "id": "A",
        "name": "apuntes.pdf",
        "size": 1000,
        "file": {},
        "webUrl": "https://x/a",
        "lastModifiedDateTime": "2026-12-01T10:00:00Z",
    }
    item_carpeta_sin_file = {
        "id": "B",
        "name": "carpeta",
        "size": 0,
        "webUrl": "https://x/b",
        "lastModifiedDateTime": "2026-12-01T10:00:00Z",
    }
    item_png = {
        "id": "C",
        "name": "foto.png",
        "size": 1000,
        "file": {},
        "webUrl": "https://x/c",
        "lastModifiedDateTime": "2026-12-01T10:00:00Z",
    }
    item_pdf_repetido = {
        "id": "A",
        "name": "apuntes.pdf",
        "size": 1000,
        "file": {},
        "webUrl": "https://x/a",
        "lastModifiedDateTime": "2026-12-01T10:00:00Z",
    }
    item_pdf_gigante = {
        "id": "D",
        "name": "gigante.pdf",
        "size": main.ONEDRIVE_MAX_BYTES * 10,
        "file": {},
        "webUrl": "https://x/d",
        "lastModifiedDateTime": "2026-12-01T10:00:00Z",
    }

    monkeypatch.setattr(
        main.http,
        "get",
        lambda *a, **k: FakeResponse(
            {"value": [item_pdf, item_carpeta_sin_file, item_png, item_pdf_repetido, item_pdf_gigante]}
        ),
    )

    r = client.get("/taller/documentos", headers=_cabecera("tok"))
    assert r.status_code == 200
    docs = r.json()["documentos"]
    assert len(docs) == 1
    doc = docs[0]
    assert doc["id"] == "A"
    assert doc["nombre"] == "apuntes.pdf"
    assert doc["url"] == "https://x/a"
    assert doc["fuente"] == "onedrive"
    assert doc["modificado"] == "2026-12-01"


def test_documentos_apagados(client, monkeypatch):
    """Si _drive_token lanza DocumentosApagados → 503."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")

    def _apagado():
        raise main.DocumentosApagados("apagado")

    monkeypatch.setattr(main, "_drive_token", _apagado)

    r = client.get("/taller/documentos", headers=_cabecera("tok"))
    assert r.status_code == 503


def test_lectura_documento_ok(client, monkeypatch):
    """GET /taller/documento?id=A con lectura correcta → 200 y texto."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    monkeypatch.setattr(
        main,
        "_drive_leer",
        lambda *a, **k: {"nombre": "a.pdf", "url": "u", "texto": "hola", "truncado": False},
    )

    r = client.get("/taller/documento", params={"id": "A"}, headers=_cabecera("tok"))
    assert r.status_code == 200
    assert r.json()["texto"] == "hola"


def test_lectura_documento_no(client, monkeypatch):
    """GET /taller/documento?id=A con error de lectura → 404."""
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    monkeypatch.setattr(main, "_drive_leer", lambda *a, **k: {"error": "no"})

    r = client.get("/taller/documento", params={"id": "A"}, headers=_cabecera("tok"))
    assert r.status_code == 404


def test_buscar_resumenes(client, monkeypatch, tmp_path):
    """_j_resumenes_buscar: sin directorio, con coincidencias y consulta corta."""
    # Sin directorio configurado → ok False
    monkeypatch.setattr(main, "TALLER_RESUMENES_DIR", "")
    r = main._j_resumenes_buscar("alquiler")
    assert r["ok"] is False

    # Directorio con dos resúmenes válidos y un fichero roto
    (tmp_path / "r1.json").write_text(
        json.dumps(
            {
                "id": "1",
                "nombre": "Contrato de alquiler.pdf",
                "resumen": "Piso en Bilbao, 900 euros",
                "temas": ["alquiler", "vivienda"],
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "r2.json").write_text(
        json.dumps(
            {
                "id": "2",
                "nombre": "Apuntes de cálculo",
                "resumen": "Integrales",
                "temas": ["matematicas"],
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "roto.json").write_text("esto no es json", encoding="utf-8")
    monkeypatch.setattr(main, "TALLER_RESUMENES_DIR", str(tmp_path))

    # Buscar "alquiler" → solo el id 1
    r = main._j_resumenes_buscar("alquiler")
    assert r["ok"] is True
    assert r["resumenes"][0]["id"] == "1"
    assert all(x["id"] != "2" for x in r["resumenes"])

    # Buscar "calculo" (sin tilde) → sale el 2
    r = main._j_resumenes_buscar("calculo")
    assert r["ok"] is True
    assert any(x["id"] == "2" for x in r["resumenes"])

    # Consulta de menos de 3 letras → ok False
    r = main._j_resumenes_buscar("xx")
    assert r["ok"] is False


def test_herramienta_registrada():
    """La herramienta resumenes_buscar está registrada en _JARVIS_HERRAMIENTAS."""
    assert "resumenes_buscar" in main._JARVIS_HERRAMIENTAS
    assert main._JARVIS_HERRAMIENTAS["resumenes_buscar"]["fn"] is main._j_resumenes_buscar


# ─── POST /taller/revision: lo grave de un commit, a la zona dev sin aviso ───

_REVISION = {"repo": "malbisudlf/Life-Assistant", "sha": "af268c4b925a",
             "titulo": "jarvis: la voz en directo",
             "hallazgos": [{"fichero": "backend/main.py", "linea": 41913,
                            "problema": "Inserta en una posición que puede no ser la buena.",
                            "por_que": "Si cambia el orden de los argumentos."}]}


def test_revision_exige_token(client, monkeypatch, mock_requests):
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    r = client.post("/taller/revision", json=_REVISION, headers=_cabecera("otro"))
    assert r.status_code == 401
    assert mock_requests.called("POST", "/rest/v1/ideas_dev") == []


def test_revision_crea_una_idea_del_area_taller(client, monkeypatch, mock_requests):
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    mock_requests.add("GET", "/rest/v1/ideas_dev", FakeResponse([]))
    mock_requests.add("POST", "/rest/v1/ideas_dev", FakeResponse([], 201))
    r = client.post("/taller/revision", json=_REVISION, headers=_cabecera("tok"))
    assert r.status_code == 200 and r.json() == {"ok": True}
    (_, _, kwargs), = mock_requests.called("POST", "/rest/v1/ideas_dev")
    fila = kwargs["json"][0]
    assert fila["area"] == "taller" and fila["estado"] == "pendiente"
    assert "jarvis: la voz en directo" in fila["titulo"]
    assert "SIN VERIFICAR" in fila["porque"] and "backend/main.py:41913" in fila["porque"]
    assert fila["por_donde"].startswith("malbisudlf/Life-Assistant@af268c4")


def test_revision_repetida_no_duplica(client, monkeypatch, mock_requests):
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    mock_requests.add("GET", "/rest/v1/ideas_dev", FakeResponse([{"id": "x"}]))
    r = client.post("/taller/revision", json=_REVISION, headers=_cabecera("tok"))
    assert r.json() == {"ok": True, "repetida": True}
    assert mock_requests.called("POST", "/rest/v1/ideas_dev") == []


def test_revision_sin_hallazgos_o_sha_raro_es_422(client, monkeypatch, mock_requests):
    monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
    for malo in ({**_REVISION, "hallazgos": []}, {**_REVISION, "sha": "../x"}):
        assert client.post("/taller/revision", json=malo, headers=_cabecera("tok")).status_code == 422


def test_sin_pendientes_pide_los_resumenes_por_completar(monkeypatch):
    """Cuando no queda nada por resumir, el taller completa el «Se busca como» de los de antes."""
    pedidos = []

    def vida(ruta, cuerpo=None):
        pedidos.append(cuerpo)
        if not cuerpo.get("sin"):
            return {"documentos": []}
        return {"documentos": [{"id": "od:1", "fuente": "archivo", "titulo": "cv.pdf", "fragmento": "CV. Temas: cv.",
                                "extra": {"version": "v1", "donde": "OneDrive/CV"}}]}
    monkeypatch.setattr(main, "_vida", vida)
    docs = main._taller_pendientes_catalogo()
    assert pedidos[1]["sin"] == main.TALLER_MARCA_BUSQUEDAS
    assert docs == [{"id": "od:1", "nombre": "cv.pdf", "modificado": "v1", "url": "", "fuente": "archivo",
                     "donde": "OneDrive/CV", "resumen_actual": "CV. Temas: cv."}]


def test_la_marca_de_busquedas_es_la_misma_que_la_del_taller():
    """El backend busca los resúmenes sin «Se busca como:» con la misma marca que el
    taller de jacobo escribe y detecta. Viven en dos ficheros: si una cambia sin la
    otra, los pendientes dejan de encontrarse (o no se acaban nunca) sin que nada falle.
    Se lee del fuente con ast para no importar el taller (arrastra sus dependencias)."""
    import ast
    from pathlib import Path

    fuente = Path(__file__).resolve().parents[2] / "taller" / "taller.py"
    arbol = ast.parse(fuente.read_text(encoding="utf-8"))
    valores = [n.value.value for n in arbol.body
               if isinstance(n, ast.Assign)
               and any(isinstance(t, ast.Name) and t.id == "MARCA_BUSQUEDAS" for t in n.targets)
               and isinstance(n.value, ast.Constant)]
    assert valores == [main.TALLER_MARCA_BUSQUEDAS]
