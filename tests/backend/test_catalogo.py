"""El catálogo de lo que tiene Mikel (2026-12-02), del lado del backend.

Son dos fuentes más del buscador de la vida: los ficheros de OneDrive (`archivo`) y los
adjuntos de los correos (`adjunto`). Lo que se protege: que cada cosa diga dónde está (la
carpeta, el correo, el enlace); que la basura de programación no entre; que lo borrado
salga; que un repaso a medias no pode nada; que lo que se encuentra se pueda leer por su id;
y que el taller reciba los pendientes y devuelva sus resúmenes.
"""
import base64

import pytest
import requests

import main
from conftest import FakeResponse

URL   = "http://jacobo.prueba:8773"
LLAVE = "llave-vida-de-prueba"
DELTA = "https://graph.microsoft.com/v1.0/me/drive/root/delta?token=SIGUE"


@pytest.fixture
def vida(monkeypatch, mock_requests):
    monkeypatch.setattr(main, "VIDA_URL", URL)
    monkeypatch.setattr(main, "VIDA_TOKEN", LLAVE)
    monkeypatch.setattr(main, "ONEDRIVE", True)
    monkeypatch.setattr(main, "_drive_token", lambda: "t")
    monkeypatch.setattr(main, "_od_delta", "")
    monkeypatch.setattr(main, "_od_completa", 0.0)
    monkeypatch.setattr(main, "_od_pasada", "")
    monkeypatch.setattr(main, "_od_carpetas", {})
    monkeypatch.setattr(main, "_od_siguiente", "")
    monkeypatch.setattr(main, "_od_siguiente_completa", False)
    monkeypatch.setattr(main, "_od_vistos", 0)
    monkeypatch.setattr(main, "_vida_carpetas", {})
    monkeypatch.setattr(main, "_vida_carpetas_listadas", 0.0)
    monkeypatch.setattr(main, "_vida_yo", "")
    monkeypatch.setattr(main, "_vida_adjuntos_desde", None)
    monkeypatch.setattr(main, "_vida_correo_fin", {})
    return mock_requests


def _enviados(router):
    return [d for (m, u, kw) in router.calls if m == "POST" and u.endswith("/indexar")
            for d in kw["json"]["documentos"]]


def _paginas(*paginas):
    """Una respuesta por llamada, en orden (la última se repite)."""
    cola = list(paginas)

    def responder(url, **kw):
        return FakeResponse(cola.pop(0) if len(cola) > 1 else cola[0])
    return responder


def _carpeta(id_, nombre, padre="ROOT"):
    return {"id": id_, "name": nombre, "folder": {}, "parentReference": {"id": padre}}


def _fichero(id_, nombre, padre, size=1000, quien="Aita"):
    return {"id": id_, "name": nombre, "file": {}, "size": size, "parentReference": {"id": padre},
            "lastModifiedDateTime": "2026-05-16T09:37:00Z", "cTag": f"c-{id_}",
            "webUrl": f"https://onedrive.live.com/?id={id_}", "createdBy": {"user": {"displayName": quien}}}


ARBOL = [
    {"id": "ROOT", "name": "root", "folder": {}, "root": {}},
    # El hijo llega antes que su carpeta: la ruta tiene que salir igual.
    _fichero("F1", "Mikel - trabajos becario y roadmap cv y github v2.pdf", "C1"),
    _carpeta("C1", "Mikel"),
    _carpeta("C2", "Proyectos"),
    _carpeta("C3", "node_modules", "C2"),
    _fichero("F2", "index.js", "C3"),
    _fichero("F3", "desktop.ini", "C1"),
    _fichero("F4", "foto.jpg", "C1"),
    _fichero("F5", "enorme.pdf", "C1", size=200 * 1024 * 1024),
]


class TestArchivos:
    def test_repaso_entero_con_rutas_quien_y_sin_basura(self, vida):
        vida.add("GET", "/root/delta", _paginas(
            {"value": ARBOL[:4], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/drive/root/delta?p=2"},
            {"value": ARBOL[4:], "@odata.deltaLink": DELTA}))
        vida.add("POST", "/indexar", lambda url, **kw: FakeResponse({"guardados": len(kw["json"]["documentos"])}))
        vida.add("POST", "/podar", FakeResponse({"borrados": 3}))
        assert main._vida_archivos({}) == 3
        docs = {d["id"]: d for d in _enviados(vida)}
        assert set(docs) == {"od:F1", "od:F4", "od:F5"}          # ni node_modules ni desktop.ini
        pdf = docs["od:F1"]
        assert pdf["fuente"] == "archivo" and pdf["quien"] == "Aita"
        assert pdf["extra"]["donde"] == "OneDrive/Mikel" and pdf["extra"]["od"] == "F1"
        assert pdf["extra"]["legible"] is True and pdf["extra"]["version"] == "c-F1"
        assert pdf["extra"]["url"].startswith("https://onedrive.live.com/")
        assert "PDF «Mikel - trabajos becario" in pdf["texto"] and "carpeta Mikel" in pdf["texto"]
        assert docs["od:F4"]["extra"]["legible"] is False                    # una foto
        assert docs["od:F5"]["extra"]["legible"] is False                    # demasiado grande
        (_, _, kw), = vida.called("POST", "/podar")
        assert kw["json"] == {"fuente": "archivo", "pasada": main._od_pasada}
        assert pdf["extra"]["pasada"] == main._od_pasada
        assert main._od_delta == DELTA

    def test_luego_solo_lo_que_cambia_y_lo_borrado_se_olvida(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_od_delta", DELTA)
        monkeypatch.setattr(main, "_od_completa", main.time.time())
        monkeypatch.setattr(main, "_od_carpetas", {"C1": ("Mikel", "ROOT")})
        vida.add("GET", "token=SIGUE", FakeResponse({
            "value": [_fichero("F9", "nuevo.docx", "C1"), {"id": "F4", "deleted": {}}],
            "@odata.deltaLink": DELTA + "2"}))
        main._vida_archivos({"archivo": {"n": 3}})
        assert [d["id"] for d in _enviados(vida)] == ["od:F9"]
        assert _enviados(vida)[0]["extra"]["donde"] == "OneDrive/Mikel"
        (_, _, kw), = vida.called("POST", "/olvidar")
        assert kw["json"] == {"ids": ["od:F4"]}
        assert not vida.called("POST", "/podar")
        assert main._od_delta == DELTA + "2"

    def test_un_repaso_que_no_acaba_no_poda_ni_avanza(self, vida):
        vida.add("GET", "/root/delta", FakeResponse({"value": ARBOL, "@odata.nextLink": "http://otro.sitio/x"}))
        main._vida_archivos({})
        assert _enviados(vida) and not vida.called("POST", "/podar") and main._od_delta == ""

    def test_si_de_pronto_hay_la_mitad_no_poda(self, vida):
        vida.add("GET", "/root/delta", FakeResponse({"value": ARBOL, "@odata.deltaLink": DELTA}))
        main._vida_archivos({"archivo": {"n": 100}})
        assert not vida.called("POST", "/podar")

    def test_delta_caducado_vuelve_a_empezar(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_od_delta", DELTA)
        monkeypatch.setattr(main, "_od_completa", main.time.time())
        vida.add("GET", "token=SIGUE", FakeResponse({}, 410))
        assert main._vida_archivos({}) == 0 and main._od_delta == ""

    def test_un_recorrido_que_no_cabe_sigue_en_la_siguiente_pasada(self, vida, monkeypatch):
        # 2026-12-06: con 149.000 elementos no cabía en una pasada, volvía a empezar y no
        # acababa nunca. Ahora sigue desde la página en que se quedó.
        monkeypatch.setattr(main, "_VIDA_DRIVE_PAGINAS", 1)
        p2 = "https://graph.microsoft.com/v1.0/me/drive/root/delta?p=2"
        vida.add("GET", "delta?p=2", FakeResponse({"value": ARBOL[4:], "@odata.deltaLink": DELTA}))
        vida.add("GET", "/root/delta", FakeResponse({"value": ARBOL[:4], "@odata.nextLink": p2}))
        vida.add("POST", "/indexar", lambda url, **kw: FakeResponse({"guardados": len(kw["json"]["documentos"])}))
        vida.add("POST", "/podar", FakeResponse({"borrados": 0}))
        main._vida_archivos({"archivo": {"n": 4}})
        pasada = main._od_pasada
        assert main._od_siguiente == p2 and main._od_delta == "" and not vida.called("POST", "/podar")
        main._vida_archivos({"archivo": {"n": 4}})
        assert vida.calls[-2][1] == p2 or vida.called("GET", "delta?p=2")
        assert main._od_pasada == pasada                     # la misma marca en las dos mitades
        assert {d["id"] for d in _enviados(vida)} == {"od:F1", "od:F4", "od:F5"}
        assert {d["extra"]["pasada"] for d in _enviados(vida)} == {pasada}
        assert main._od_vistos == 3 and main._od_siguiente == "" and main._od_delta == DELTA
        (_, _, kw), = vida.called("POST", "/podar")         # 3 de 4: sí poda
        assert kw["json"]["pasada"] == pasada

    def test_el_token_que_caduca_a_mitad_no_tira_el_repaso(self, vida, monkeypatch, caplog):
        # Issue #367: el 401 de media vuelta salía como error y se perdía lo recorrido.
        p2 = "https://graph.microsoft.com/v1.0/me/drive/root/delta?p=2"
        tokens = iter(["viejo", "nuevo"])
        monkeypatch.setattr(main, "_drive_token", lambda: next(tokens))
        vida.add("GET", "delta?p=2", lambda url, **kw: (
            FakeResponse({"value": ARBOL[4:], "@odata.deltaLink": DELTA})
            if kw["headers"]["Authorization"] == "Bearer nuevo" else FakeResponse({}, 401)))
        vida.add("GET", "/root/delta", FakeResponse({"value": ARBOL[:4], "@odata.nextLink": p2}))
        vida.add("POST", "/indexar", FakeResponse({"guardados": 1}))
        vida.add("POST", "/podar", FakeResponse({"borrados": 0}))
        main._vida_archivos({})
        assert {d["id"] for d in _enviados(vida)} == {"od:F1", "od:F4", "od:F5"}
        assert main._od_delta == DELTA
        assert not [r for r in caplog.records if r.levelname == "ERROR"]

    @pytest.mark.parametrize("fallo", [requests.ReadTimeout("lento"), FakeResponse({}, 503)])
    def test_un_fallo_a_medias_sigue_desde_esa_pagina(self, vida, fallo):
        p2 = "https://graph.microsoft.com/v1.0/me/drive/root/delta?p=2"

        def segunda(url, **kw):
            if isinstance(fallo, Exception):
                raise fallo
            return fallo
        vida.add("GET", "delta?p=2", segunda)
        vida.add("GET", "/root/delta", FakeResponse({"value": ARBOL[:4], "@odata.nextLink": p2}))
        vida.add("POST", "/indexar", FakeResponse({"guardados": 1}))
        main._vida_archivos({})
        assert [d["id"] for d in _enviados(vida)] == ["od:F1"]
        assert main._od_siguiente == p2 and main._od_siguiente_completa and main._od_delta == ""
        assert not vida.called("POST", "/podar")

    def test_lo_que_no_entra_no_se_guarda_en_memoria(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_od_carpetas", {"C2": ("node_modules", "NO-VISTA")})
        assert main._od_ligero(_fichero("F2", "index.js", "C2")) is None
        assert main._od_ligero(_fichero("F3", "cosa.pyc", "C1")) is None
        entero = {**_fichero("F1", "cv.pdf", "C1"), "file": {"hashes": {"quickXorHash": "x" * 40}}}
        assert "file" not in main._od_ligero(entero)
        assert main._vida_doc_archivo(main._od_ligero(entero)) == main._vida_doc_archivo(entero)

    def test_onedrive_apagado_no_hace_nada(self, vida, monkeypatch):
        monkeypatch.setattr(main, "ONEDRIVE", False)
        assert main._vida_archivos({}) == 0 and not vida.calls


MENSAJE = {"id": "MSG1", "subject": "Lo de Microsoft", "receivedDateTime": "2026-05-16T10:00:00Z",
           "webLink": "https://outlook.live.com/owa/?ItemID=MSG1",
           "from": {"emailAddress": {"name": "Aita", "address": "aita@ejemplo.test"}},
           "attachments": [
               {"@odata.type": "#microsoft.graph.fileAttachment", "id": "AT1",
                "name": "roadmap.pdf", "size": 40000, "isInline": False},
               {"@odata.type": "#microsoft.graph.fileAttachment", "id": "AT2",
                "name": "firma.png", "size": 3000, "isInline": True},
               {"@odata.type": "#microsoft.graph.itemAttachment", "id": "AT3",
                "name": "Reenviado.docx", "size": 9000, "isInline": False}]}


class TestAdjuntos:
    def test_cada_adjunto_con_su_correo_y_sin_los_de_la_firma(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "t")
        vida.add("GET", "/me/messages", FakeResponse({"value": [MENSAJE]}))
        main._vida_adjuntos({})
        (_, url, kw), = vida.called("GET", "/me/messages")
        assert "receivedDateTime ge 2000-01-01T00:00:00Z and hasAttachments eq true" in url
        assert kw["headers"]["Prefer"] == 'IdType="ImmutableId"'
        docs = _enviados(vida)
        assert [d["titulo"] for d in docs] == ["roadmap.pdf", "Reenviado.docx"]
        pdf = docs[0]
        assert pdf["fuente"] == "adjunto" and pdf["quien"] == "Aita"
        assert pdf["extra"]["donde"] == "adjunto del correo «Lo de Microsoft» de Aita"
        assert pdf["extra"]["msg"] == "MSG1" and pdf["extra"]["att"] == "AT1"
        assert pdf["extra"]["legible"] is True
        assert docs[1]["extra"]["legible"] is False           # un correo adjunto, no un fichero
        assert main._vida_adjuntos_desde.isoformat().startswith("2026-05-16T10:00")

    def test_sigue_desde_el_ultimo_de_jacobo(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "t")
        vida.add("GET", "/me/messages", FakeResponse({"value": []}))
        main._vida_adjuntos({"adjunto": {"n": 5, "ultimo": "2026-11-01T08:00:00Z"}})
        (_, url, _), = vida.called("GET", "/me/messages")
        assert "receivedDateTime ge 2026-11-01T08:00:00Z" in url

    def test_sin_buzon_no_hace_nada(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "")
        assert main._vida_adjuntos({}) == 0 and not vida.calls


class TestCorreoHaciaAtras:
    def test_baja_desde_el_mas_antiguo_y_para_al_acabar(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "t")
        vida.add("GET", "/mailFolders/inbox/messages", _paginas(
            {"value": [{"id": "V", "subject": "Viejo", "receivedDateTime": "2019-03-01T10:00:00Z",
                        "bodyPreview": "hola", "webLink": "https://outlook.live.com/owa/?ItemID=V",
                        "from": {"emailAddress": {"name": "Ama"}}}]},
            {"value": []}))
        fuentes = {"correo": {"n": 10, "primero": "2025-12-01T00:00:00Z"}}
        main._vida_correo_atras(fuentes, "inbox", "correo")
        (_, url, _) = vida.called("GET", "/mailFolders/inbox/messages")[0]
        assert "receivedDateTime lt 2025-12-01T00:00:00Z" in url and "desc" in url
        (doc,) = _enviados(vida)
        assert doc["titulo"] == "Viejo" and doc["extra"]["url"].endswith("ItemID=V")
        main._vida_correo_atras(fuentes, "inbox", "correo")     # esta ya no trae nada
        assert main._vida_correo_fin == {"correo": True}
        antes = len(vida.calls)
        assert main._vida_correo_atras(fuentes, "inbox", "correo") == 0 and len(vida.calls) == antes


def _carpeta_correo(id_, nombre, hijas=0):
    return {"id": id_, "displayName": nombre, "childFolderCount": hijas}


def _correo(id_, asunto, de="aita@ejemplo.test", nombre="Aita"):
    return {"id": id_, "subject": asunto, "receivedDateTime": "2024-03-01T10:00:00Z",
            "bodyPreview": "texto", "webLink": f"https://outlook.live.com/owa/?ItemID={id_}",
            "from": {"emailAddress": {"name": nombre, "address": de}},
            "toRecipients": [{"emailAddress": {"name": "Aita"}}]}


class TestCorreoEnCarpetas:
    """2026-12-06: Mikel archiva lo recibido en carpetas; la bandeja de entrada solo tiene
    desde junio. Se recorren todas menos las de sistema y las de contraseñas."""

    def _buzon(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "t")
        for nombre, ident in (("inbox", "INBOX"), ("sentitems", "SENT"), ("deleteditems", "DEL")):
            vida.add("GET", f"/mailFolders/{nombre}?$select=id", FakeResponse({"id": ident}))
        vida.add("GET", "/mailFolders/sentitems/messages", FakeResponse(
            {"value": [{"from": {"emailAddress": {"address": "Mikel@Ejemplo.test"}}}]}))
        vida.add("GET", "/mailFolders/UNI/childFolders", FakeResponse(
            {"value": [_carpeta_correo("PRAC", "Prácticas")]}))
        vida.add("GET", "/mailFolders/INBOX/childFolders", FakeResponse(
            {"value": [_carpeta_correo("INB1", "Facturas")]}))
        vida.add("GET", "/mailFolders/VARIOS/childFolders", FakeResponse(
            {"value": [_carpeta_correo("PASS", "Contraseñas", 1)]}))
        vida.add("GET", "/mailFolders?$top=100", FakeResponse({"value": [
            _carpeta_correo("INBOX", "Bandeja de entrada", 1), _carpeta_correo("SENT", "Elementos enviados"),
            _carpeta_correo("DEL", "Elementos eliminados", 1), _carpeta_correo("UNI", "Universidad", 1),
            _carpeta_correo("VARIOS", "Varios", 1)]}))
        vida.add("GET", "/mailFolders/PRAC/messages", _paginas(
            {"value": [_correo("M1", "Convenio de prácticas")],
             "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/mailFolders/PRAC/messages?p=2"},
            {"value": [_correo("M2", "Mi respuesta", de="mikel@ejemplo.test", nombre="Mikel")]}))
        vida.add("GET", "/messages", FakeResponse({"value": []}))
        vida.add("POST", "/indexar", lambda url, **kw: FakeResponse({"guardados": len(kw["json"]["documentos"])}))

    def test_recorre_las_suyas_y_no_las_de_sistema_ni_contrasenas(self, vida, monkeypatch):
        self._buzon(vida, monkeypatch)
        assert main._vida_correo_carpetas({}) == 2
        assert set(main._vida_carpetas) == {"UNI", "PRAC", "VARIOS", "INB1"}
        assert main._vida_carpetas["PRAC"]["ruta"] == "Universidad/Prácticas"
        assert main._vida_carpetas["INB1"]["ruta"] == "Bandeja de entrada/Facturas"
        pedidas = [u for (m, u, _) in vida.calls if "/messages" in u and "sentitems" not in u]
        assert not any(x in u for u in pedidas for x in ("/INBOX/", "/SENT/", "/DEL/", "/PASS/"))
        docs = {d["id"]: d for d in _enviados(vida)}
        m1, m2 = docs[main._vida_id("co:", "M1")], docs[main._vida_id("co:", "M2")]
        assert m1["fuente"] == "correo" and m1["extra"]["carpeta"] == "Universidad/Prácticas"
        assert m2["fuente"] == "correo_enviado"             # lo mandó él y lo archivó
        assert main._vida_carpetas["PRAC"]["hecha"]

    def test_con_el_id_fijo_de_los_adjuntos(self, vida, monkeypatch):
        self._buzon(vida, monkeypatch)
        main._vida_correo_carpetas({})
        (_, _, kw) = vida.called("GET", "/mailFolders/PRAC/messages")[0]
        assert kw["headers"]["Prefer"] == 'IdType="ImmutableId"'

    def test_pocas_paginas_por_pasada_y_sigue_donde_iba(self, vida, monkeypatch):
        self._buzon(vida, monkeypatch)
        monkeypatch.setattr(main, "_VIDA_PAGINAS_CARPETAS", 1)
        main._vida_correo_carpetas({})
        hechas = [k for k, c in main._vida_carpetas.items() if c["hecha"] or c["siguiente"]]
        assert len(hechas) == 1
        for _ in range(6):
            main._vida_correo_carpetas({})
        assert all(c["hecha"] for c in main._vida_carpetas.values())
        assert len(vida.called("GET", "/mailFolders/PRAC/messages")) == 2   # p=2 una sola vez

    def test_sin_buzon_no_hace_nada(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: "")
        assert main._vida_correo_carpetas({}) == 0 and not vida.calls


class TestExcel:
    def test_las_hojas_como_texto(self):
        import io
        import zipfile
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("xl/sharedStrings.xml", '<sst><si><t>Gasto</t></si><si><t>Bali &amp; Lombok</t></si></sst>')
            z.writestr("xl/worksheets/sheet1.xml", '<worksheet><sheetData>'
                       '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Euros</t></is></c></row>'
                       '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>420.5</v></c></row>'
                       '</sheetData></worksheet>')
        texto = main._texto_de_documento("xlsx", b.getvalue())
        assert texto.splitlines() == ["[Hoja 1]", "Gasto\tEuros", "Bali & Lombok\t420.5"]

    def test_excel_y_csv_se_resumen(self):
        assert {"xlsx", "csv"} <= main._VIDA_RESUMIBLES and "xlsx" in main._DRIVE_LEGIBLES


class TestBuscarYLeer:
    def test_dice_donde_esta_y_con_que_id_leerlo(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["microsoft"], "resultados": [
            {"id": "od:F1", "fuente": "archivo", "fecha": "2026-05-16T09:37:00Z",
             "titulo": "Mikel - trabajos becario.pdf", "quien": "Aita", "fragmento": "«Microsoft»",
             "extra": {"donde": "OneDrive/Mikel", "url": "https://onedrive.live.com/?id=F1",
                       "legible": True, "od": "F1"}},
            {"id": "od:F4", "fuente": "archivo", "fecha": "2026-05-16T09:37:00Z", "titulo": "foto.jpg",
             "fragmento": "", "extra": {"donde": "OneDrive/Mikel", "legible": False}}]}))
        r = main._j_vida_buscar("microsoft padre", fuentes="archivo")
        pdf, foto = r["resultados"]
        assert pdf["de"] == "archivo de OneDrive" and pdf["donde"] == "OneDrive/Mikel"
        assert pdf["enlace"].startswith("https://onedrive") and pdf["id_para_leer"] == "od:F1"
        assert pdf["quien"] == "[Aita]"                # lo creó otro: va como ajeno
        assert "id_para_leer" not in foto and "enlace" not in foto
        assert "leer_documento" in r["aviso"]

    def test_leer_documento_entiende_los_ids_del_catalogo(self, vida, monkeypatch):
        leidos = []
        monkeypatch.setattr(main, "_drive_leer", lambda i: leidos.append(i) or {"texto": "x"})
        main._j_leer_documento("od:F1")
        main._j_leer_documento("ABC!12")
        assert leidos == ["F1", "ABC!12"]

    def test_lee_un_adjunto(self, vida, monkeypatch):
        monkeypatch.setattr(main, "get_valid_token", lambda: "t")
        vida.add("POST", "/obtener", FakeResponse({"documentos": [
            {"id": "aj:1", "fuente": "adjunto", "titulo": "nota.txt",
             "extra": {"msg": "M/1", "att": "A=1", "url": "https://outlook.live.com/x"}}]}))
        vida.add("GET", "/attachments/", FakeResponse({"size": 20, "contentBytes":
                                                        base64.b64encode("Prácticas en Microsoft".encode()).decode()}))
        r = main._j_leer_documento("aj:1")
        assert r["texto"] == "Prácticas en Microsoft" and r["aviso"] == main._AVISO_DOCUMENTO
        (_, url, kw), = vida.called("GET", "/attachments/")
        assert "/messages/M%2F1/attachments/A%3D1" in url
        assert kw["headers"]["Prefer"] == 'IdType="ImmutableId"'

    def test_un_adjunto_que_no_esta_se_dice(self, vida):
        vida.add("POST", "/obtener", FakeResponse({"documentos": []}))
        assert "no está en el catálogo" in main._j_leer_documento("aj:nada")["error"]

    def test_vida_buscar_esta_en_el_nucleo_de_jacobo(self):
        assert "vida_buscar" in main.jacobo.NUCLEO


class TestTaller:
    def test_da_los_pendientes_del_catalogo(self, vida, client, monkeypatch):
        monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
        vida.add("POST", "/pendientes", FakeResponse({"total": 1, "documentos": [
            {"id": "od:F1", "fuente": "archivo", "titulo": "roadmap.pdf",
             "extra": {"version": "c-F1", "url": "https://onedrive.live.com/?id=F1", "donde": "OneDrive/Mikel"}}]}))
        r = client.get("/taller/documentos", headers={"Authorization": "Bearer tok"})
        assert r.status_code == 200
        assert r.json()["documentos"] == [{"id": "od:F1", "nombre": "roadmap.pdf", "modificado": "c-F1",
                                           "url": "https://onedrive.live.com/?id=F1", "fuente": "archivo",
                                           "donde": "OneDrive/Mikel"}]

    def test_el_resumen_vuelve_a_jacobo_con_sus_temas(self, vida, client, monkeypatch):
        monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
        vida.add("POST", "/resumir", FakeResponse({"guardado": True, "aplicado": True}))
        r = client.post("/taller/resumen", headers={"Authorization": "Bearer tok"},
                        json={"id": "od:F1", "version": "c-F1", "resumen": "Prácticas\n en Microsoft.",
                              "temas": ["microsoft", " prácticas "]})
        assert r.status_code == 200 and r.json()["aplicado"] is True
        (_, _, kw), = vida.called("POST", "/resumir")
        assert kw["json"] == {"id": "od:F1", "version": "c-F1",
                              "resumen": "Prácticas en Microsoft. Temas: microsoft, prácticas."}

    def test_el_resumen_solo_para_el_catalogo_y_con_llave(self, vida, client, monkeypatch):
        monkeypatch.setattr(main, "TALLER_TOKEN", "tok")
        cuerpo = {"id": "ABC!1", "version": "v", "resumen": "x"}
        assert client.post("/taller/resumen", headers={"Authorization": "Bearer tok"}, json=cuerpo).status_code == 400
        cuerpo["id"] = "od:1"
        assert client.post("/taller/resumen", headers={"Authorization": "Bearer otro"}, json=cuerpo).status_code == 401
        assert not vida.called("POST", "/resumir")
