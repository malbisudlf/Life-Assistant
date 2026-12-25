"""«Jarvis, enséñamelo en la tele» (`ensenar`, `backend/pantalla.py`, `backend/pantalla.html`).

Lo que se protege: que apagada no exista; que el enlace valga una vez, caduque y no deje
rastro; que sin pase no salga ni un dato ni una imagen; que el modelo no pueda colar HTML ni
una dirección; que con la tele apagada se diga y no se encienda; y que «hecho» solo se
conteste cuando la página ha dicho que lo tiene pintado.
"""
import json
import pathlib
import re
import threading
from datetime import datetime

import pytest

import main
import pantalla
from conftest import FakeResponse

LLAVE = "llave-del-tablero-de-prueba"
JPG = b"\xff\xd8\xff\xe0" + b"0" * 50
AHORA = datetime(2026, 12, 25, 9, 0, tzinfo=main.LOCAL_TZ)


class Reloj:
    t = 1_000_000.0

    def __call__(self):
        return self.t


@pytest.fixture
def reloj():
    return Reloj()


@pytest.fixture
def puestas(reloj):
    return pantalla.Pantallas(reloj)


@pytest.fixture
def tele(monkeypatch, mock_requests):
    """Todo encendido y la tele de mentira: `estado` la dice encendida y `abrir` la abre."""
    monkeypatch.setattr(main, "PANTALLA", True)
    monkeypatch.setattr(main, "TELE_TABLERO_TOKEN", LLAVE)
    monkeypatch.setattr(main, "TELEFONO_URL", "http://centralita:3010")
    monkeypatch.setattr(main, "TELEFONO_TERCEROS_TOKEN", "x" * 30)
    monkeypatch.setattr(main, "BACKEND_URL", "https://backend.test")
    monkeypatch.setattr(main, "_pantallas", pantalla.Pantallas())
    monkeypatch.setattr(main, "_pantalla_camaras", {})
    monkeypatch.setattr(main, "_ahora_local", lambda: AHORA)
    ordenes, estado, pintar = [], {"estado": "on"}, {"si": True}

    def _j_tele(accion, valor=""):
        ordenes.append((accion, valor))
        return {"ok": True, "frase": "Hecho.", **(estado if accion == "estado" else {})}
    monkeypatch.setattr(main, "_j_tele", _j_tele)
    monkeypatch.setattr(main._pantallas, "esperar_pintada", lambda *a: pintar["si"])
    return {"ordenes": ordenes, "estado": estado, "pintar": pintar}


def _tarjetas(**k):
    return main._j_ensenar("tarjetas", tarjetas=[{"titulo": "Luz", "valor": "42 €"}], **k)


def _pase(client):
    r = client.post("/pantalla/entrar", headers={"X-Pantalla": main._pantallas.billete("tele")})
    return {"X-Pantalla": r.json()["pase"]}


def _escena():
    return main._pantallas._puestas["tele"]["escena"]


class TestElEnlace:
    def test_vale_una_vez_y_solo_el_ultimo(self, puestas):
        puestas.poner("tele", {"tipo": "x"}, [], 10)
        viejo, b = puestas.billete("tele"), puestas.billete("tele")
        assert puestas.entrar(viejo) is None
        assert puestas.entrar(b)["escena"] == {"tipo": "x"}
        assert puestas.entrar(b) is None

    def test_caduca_sin_usar(self, puestas, reloj):
        puestas.poner("tele", {}, [], 10)
        b = puestas.billete("tele")
        reloj.t += pantalla.BILLETE_S["tele"] + 1
        assert puestas.entrar(b) is None

    @pytest.mark.parametrize("malo", ["", "x", "é" * 40])
    def test_lo_inventado_no_entra(self, puestas, malo):
        puestas.poner("tele", {}, [{"datos": JPG}], 10)
        assert puestas.entrar(malo) is None and puestas.estado(malo, 0) is None
        assert puestas.imagen(malo, 0) is None

    def test_en_memoria_solo_queda_su_huella(self, puestas):
        puestas.poner("tele", {}, [], 10)
        b = puestas.billete("tele")
        assert len(b) >= 40 and b not in str(puestas._puestas)
        assert puestas.entrar(b)["pase"] not in str(puestas._puestas)


class TestCuantoDura:
    def test_a_su_hora_se_quita(self, puestas, reloj):
        puestas.poner("tele", {}, [], 1)
        pase = puestas.entrar(puestas.billete("tele"))["pase"]
        reloj.t += 59
        assert puestas.estado(pase, 1)
        reloj.t += 2
        assert puestas.estado(pase, 1) is None and not puestas.hay("tele")

    def test_si_nadie_la_mira_se_quita_antes(self, puestas, reloj):
        puestas.poner("tele", {}, [], 60)
        puestas.entrar(puestas.billete("tele"))
        reloj.t += pantalla.OLVIDADA_S + 1
        assert not puestas.hay("tele")

    def test_otra_encima_cambia_sola(self, puestas):
        v1 = puestas.poner("tele", {"n": 1}, [], 10)
        pase = puestas.entrar(puestas.billete("tele"))["pase"]
        assert "escena" not in puestas.estado(pase, v1)
        puestas.poner("tele", {"n": 2}, [], 10)
        assert puestas.estado(pase, v1)["escena"] == {"n": 2}

    def test_pintada_es_cuando_lo_dice_la_pagina(self):
        p = pantalla.Pantallas()
        v = p.poner("tele", {}, [], 10)
        pase = p.entrar(p.billete("tele"))["pase"]
        assert p.esperar_pintada("tele", v, 0.05) is False
        threading.Timer(0.05, lambda: p.estado(pase, v)).start()
        assert p.esperar_pintada("tele", v, 5) is True


class TestRutas:
    def test_nace_apagada_y_no_existe(self, client, monkeypatch):
        assert main.PANTALLA is False
        monkeypatch.setattr(main, "TELE_TABLERO_TOKEN", LLAVE)
        for r in (client.get("/pantalla"), client.post("/pantalla/entrar"), client.get("/pantalla/estado"),
                  client.get("/pantalla/imagen/0")):
            assert r.status_code == 404
        assert client.get("/tele/escena", headers={"X-Auth-Token": LLAVE}).json()["hay"] is False
        assert "ensenar" not in {h["function"]["name"] for h in main._jarvis_esquema()}
        assert "ensenar" not in main._mcp_telefono_nombres(True)
        monkeypatch.setattr(main, "PANTALLA", True)
        assert "ensenar" in {h["function"]["name"] for h in main._jarvis_esquema()}
        assert "ensenar" in main._mcp_telefono_nombres(True)

    def test_la_pagina_no_trae_datos(self, client, tele):
        _tarjetas(titulo="La factura secreta")
        r = client.get("/pantalla")
        assert r.status_code == 200 and "secreta" not in r.text and "42 €" not in r.text
        assert r.headers["cache-control"] == "no-store" and "noindex" in r.headers["x-robots-tag"]
        csp = r.headers["content-security-policy"]
        assert "default-src 'none'" in csp and "unsafe-inline" not in csp

    def test_de_punta_a_punta(self, client, tele):
        _tarjetas(titulo="Factura")
        d = client.get("/tele/escena", headers={"X-Auth-Token": LLAVE}).json()
        r = client.post("/pantalla/entrar", headers={"X-Pantalla": d["billete"]}).json()
        assert r["escena"]["titulo"] == "Factura" and r["hora"] == "09:00"
        assert client.post("/pantalla/entrar", headers={"X-Pantalla": d["billete"]}).status_code == 401
        h = {"X-Pantalla": r["pase"]}
        assert "escena" not in client.get(f"/pantalla/estado?version={r['version']}", headers=h).json()
        otra = client.get(f"/tele/escena?tengo={d['version']}", headers={"X-Auth-Token": LLAVE}).json()
        assert otra["hay"] and otra["billete"] == ""
        assert main._j_ensenar("quitar") == {"ok": True, "quitado_de": ["la tele de la sala"]}
        assert client.get("/pantalla/estado", headers=h).status_code == 401
        assert main._j_ensenar("quitar")["ok"] is False

    def test_sin_pase_ni_datos_ni_imagenes(self, client, tele):
        main._pantallas.poner("tele", {}, [{"datos": JPG, "mime": "image/jpeg"}], 10)
        for h in ({}, {"X-Pantalla": "inventado"}, {"X-Pantalla": LLAVE}):
            assert client.get("/pantalla/estado", headers=h).status_code == 401
            assert client.get("/pantalla/imagen/0", headers=h).status_code == 401
        assert client.get("/pantalla/imagen/0", headers=_pase(client)).content == JPG

    def test_solo_la_app_cruza_origenes(self, client, tele):
        assert client.get("/tele/escena").status_code == 401
        r = client.get("/tele/escena", headers={"X-Auth-Token": LLAVE, "Origin": "file://"})
        assert r.headers["access-control-allow-origin"] == "*"
        r = client.get("/pantalla/estado", headers={"Origin": "https://otra.web"})
        assert "access-control-allow-origin" not in r.headers


class TestLlegar:
    def test_encendida_abre_la_app(self, tele):
        assert _tarjetas()["ok"] and tele["ordenes"] == [("estado", ""), ("abrir", "tablero")]

    def test_apagada_lo_dice_y_no_la_enciende(self, tele):
        tele["estado"]["estado"] = "apagada"
        r = _tarjetas()
        assert r["ok"] is False and "apagada" in r["motivo"]
        assert tele["ordenes"] == [("estado", "")] and not main._pantallas.hay("tele")
        assert _tarjetas(encender=True)["ok"] and tele["ordenes"][1:] == [("abrir", "tablero")]

    def test_con_la_app_delante_no_se_toca_la_tele(self, client, tele):
        client.get("/tele/escena", headers={"X-Auth-Token": LLAVE})
        assert _tarjetas()["ok"] and tele["ordenes"] == []

    def test_si_no_se_pinta_no_dice_que_si(self, tele):
        tele["pintar"]["si"] = False
        assert _tarjetas()["ok"] is False and not main._pantallas.hay("tele")

    def test_en_el_pc_el_billete_no_vuelve_al_modelo(self, tele, monkeypatch, caplog):
        monkeypatch.setattr(main, "_pc_mcp_configurado", lambda: True)
        abiertas = []
        monkeypatch.setattr(main, "_pc_hacer", lambda h, a: abiertas.append(a["que"]) or
                            {"ok": True, "resultado": "Abierta " + a["que"]})
        with caplog.at_level("DEBUG"):
            r = _tarjetas(donde="pc")
        url, billete = abiertas[0].split("#")
        assert url == "https://backend.test/pantalla" and r["ok"]
        assert billete not in json.dumps(r) and billete not in caplog.text


class TestLasPantallas:
    def test_sin_datos_no_se_toca_la_tele(self, tele):
        for k in ({"tipo": "html"}, {"tipo": "tarjetas"}, {"tipo": "comparativa", "columnas": ["A"]},
                  {"tipo": "fotos"}, {"tipo": "grafica", "fuentes": "agenda"}):
            assert main._j_ensenar(**k)["ok"] is False
        assert tele["ordenes"] == []

    def test_recorrido_con_hora_de_salida(self, tele, monkeypatch, mock_requests):
        monkeypatch.setattr(main, "GOOGLE_MAPS_API_KEY", "x")
        monkeypatch.setattr(main, "_trafico_cache", {})
        mock_requests.add("GET", "directions", FakeResponse({"status": "OK", "routes": [{
            "summary": "A-1", "overview_polyline": {"points": "_p~iF~ps|U_ulLnnqC_mqNvxq`@"},
            "legs": [{"duration": {"value": 1500}, "duration_in_traffic": {"value": 2400},
                      "distance": {"value": 21400}}]}]}))
        k = {"destino": "Ciudad Inventada", "origen": "Otro Sitio"}
        assert main._j_ensenar("recorrido", llegar_a_las="11:00", **k)["ok"]
        d = _escena()["datos"]
        assert d["grande"] == {"rotulo": "Salir a las", "valor": "10:20"} and len(d["trazos"][0]) == 3
        # Ni una coordenada en la página, ni la polilínea en lo que lee el modelo.
        assert "38.5" not in json.dumps(d) and "trazo" not in json.dumps(main._j_trafico(*k.values()))
        main._j_ensenar("recorrido", llegar_a_las="9:30", **k)
        assert _escena()["datos"]["tarde"] and "09:40" in _escena()["datos"]["para"]

    def test_agenda_por_dias_con_los_vacios(self, tele, monkeypatch):
        monkeypatch.setattr(main, "_j_agenda", lambda dias: {"eventos": [
            {"dia": "2026-12-25", "hora": f"{h}:00", "titulo": f"Cita {h}"} for h in range(10, 18)]})
        assert main._j_ensenar("agenda")["ok"]
        dias = _escena()["datos"]["dias"]
        assert [d["nombre"] for d in dias][:3] == ["Hoy", "Mañana", "dom 27"] and len(dias) == 7
        assert len(dias[0]["eventos"]) == 4 and dias[0]["mas"] == 4

    def test_grafica(self, tele, monkeypatch):
        monkeypatch.setattr(main, "_hud_serie", lambda f, dias: [{"d": "2026-12-20", "v": 7.1}] if f == "sueno" else [])
        assert main._j_ensenar("grafica", fuentes="sueno, hrv", dibujo="barras")["ok"]
        assert [s["nombre"] for s in _escena()["datos"]["series"]] == ["Sueño"]
        assert main._j_ensenar("grafica", fuentes="hrv")["ok"] is False

    def test_camara_solo_las_de_la_lista(self, client, tele, monkeypatch):
        monkeypatch.setattr(main, "_ha_directo", lambda: True)
        monkeypatch.setattr(main, "CAMARAS", "garaje=camera.uno,jardin=camera.dos")
        pedidas = []
        monkeypatch.setattr(main, "_camara_foto", lambda e: pedidas.append(e) or JPG)
        assert main._j_ensenar("camara", camara="dormitorio")["ok"] is False
        assert main._j_ensenar("camara", camara="jardin")["ok"] and "camera." not in json.dumps(_escena())
        h = _pase(client)
        assert client.get("/pantalla/imagen/0", headers=h).content == JPG
        assert client.get("/pantalla/imagen/0", headers=h).content == JPG and pedidas == ["camera.dos"]

    def test_fotos_suyas_y_nada_de_claves(self, tele, monkeypatch, mock_requests):
        monkeypatch.setattr(main, "_drive_token", lambda: "t")
        monkeypatch.setattr(main, "_descarga_acotada", lambda r, tope: JPG)
        for ident, nombre in (("AA!1", "playa.heic"), ("AA!2", "contraseñas.png")):
            mock_requests.add("GET", f"/items/{ident}?", FakeResponse({"id": ident, "name": nombre, "file": {}}))
        mock_requests.add("GET", "/thumbnails/0/c1920x1080/content", FakeResponse({}))
        r = main._j_ensenar("fotos", fotos=["od:AA!1", "od:AA!2", "https://mala.web/x.jpg"])
        assert r["ok"] and "2 no se han podido" in r["resumen"]
        assert not [c for c in mock_requests.calls if "mala.web" in c[1]]
        assert "claves" in main._j_ensenar("fotos", fotos=["od:AA!2"])["motivo"]


class TestLoPuro:
    def test_texto_y_comparativa(self):
        assert pantalla.texto("a\u202eb\n\tc\x00", 20) == "a b c" and pantalla.texto("x" * 30, 10) == "x" * 9 + "…"
        d, e = pantalla.comparativa(["A", "B"], [{"nombre": "Precio", "valores": ["1 €"], "tono": "raro"}, "x"], "b")
        assert not e and d["ganadora"] == 1
        assert d["filas"] == [{"nombre": "Precio", "valores": ["1 €", ""], "tono": "normal"}]

    def test_polilinea_conocida_y_rota(self):
        # El ejemplo de la documentación de Google.
        assert pantalla.decodificar("_p~iF~ps|U_ulLnnqC_mqNvxq`@") == [
            (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]
        for rota in ("", "_p~iF", "\x00\x01", None, "~" * 50):
            pantalla.decodificar(rota)
        assert pantalla.trazos(["", None]) == []

    def test_lo_que_no_es_una_imagen(self):
        assert pantalla.tipo_de_imagen(b"<svg onload=alert(1)>") == ""

    @pytest.mark.parametrize("fichero", ["backend/pantalla.html", "tele/tablero-tizen/index.html"])
    def test_lo_entiende_la_tele(self, fichero):
        """El Chromium de una Samsung de 2020: nada de sintaxis ni de CSS modernos."""
        html = (pathlib.Path(main.__file__).parent.parent / fichero).read_text(encoding="utf-8")
        guion = re.sub(r"//[^\n]*", "", re.search(r"<script>(.*?)</script>", html, re.S).group(1))
        estilo = re.sub(r"/\*.*?\*/", "", re.search(r"<style>(.*?)</style>", html, re.S).group(1), flags=re.S)
        assert not re.search(r"=>|\?\.|\?\?|\b(let|const|async|await|fetch)\b|`", guion)
        assert not re.search(r"\binset\b|(?<!grid-)\bgap\s*:|clamp\(|aspect-ratio", estilo)

    def test_la_pagina_no_pinta_html_ni_guarda_nada(self):
        html = pantalla.pagina()[0]
        assert not re.search(r"innerHTML|insertAdjacentHTML|document\.write|\beval\(|localStorage|\.cookie", html)
        for tipo in pantalla.TIPOS:
            assert f"PINTA.{tipo} = function" in html


@pytest.mark.parametrize("dice,si", [
    ("busca las fotos de la playa y enséñamelas en la tele", True), ("Quítalo", True),
    ("Jarvis, quítamelo.", True), ("¿qué ponen en la tele?", False), ("quita la reunión de mañana", False)])
def test_tras_leer_a_otros_solo_si_lo_pide_el(dice, si):
    assert ("ensenar" in main._ajeno_pedidas(dice)) is si
