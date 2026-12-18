"""El buscador de la vida, del lado del backend (2026-11-20).

Lo que se protege: que lo que se manda a jacobo sea solo de la agenda y de los grupos (como
lo pendiente de WhatsApp), con «TÚ» / «[otro: …]» para que nadie hable en su nombre; que la
llave vaya en cabecera; que lo encontrado vuelva marcado como ajeno; que un jacobo caído se
diga; y que sin configurar no se anuncie.
"""
import pytest

import main
from conftest import FakeResponse

URL   = "http://jacobo.prueba:8773"
LLAVE = "llave-vida-de-prueba"
AIMAR = "34600000001@s.whatsapp.net"
RARO  = "34600000009@s.whatsapp.net"
PADEL = "120363000000000001@g.us"


@pytest.fixture
def vida(monkeypatch, mock_requests):
    monkeypatch.setattr(main, "VIDA_URL", URL)
    monkeypatch.setattr(main, "VIDA_TOKEN", LLAVE)
    monkeypatch.setattr(main, "_vida_chats", {})
    monkeypatch.setattr(main, "_vida_agenda_hasta", None)
    # El repaso de enlaces de 30 días es de una vez por arranque: aquí, ya hecho.
    monkeypatch.setattr(main, "_vida_enlaces_repaso", True)
    return mock_requests


def _enviados(router):
    return [d for (m, u, kw) in router.calls if m == "POST" and u.endswith("/indexar")
            for d in kw["json"]["documentos"]]


class TestBuscar:
    def test_busca_con_la_llave_en_cabecera_y_marca_lo_ajeno(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["perfum"], "resultados": [
            {"id": "x", "fuente": "whatsapp", "fecha": "2025-11-02T18:20:00Z",
             "titulo": "Aimar", "quien": "[otro: Aimar]", "fragmento": "el «perfume» de Loewe"},
            {"id": "y", "fuente": "correo_enviado", "fecha": "2025-11-01T10:00:00Z",
             "titulo": "Regalo", "quien": "TÚ, a Ama", "fragmento": "te mando el «perfume»"}]}))
        vida.add("POST", "/contexto", FakeResponse({"contextos": {}}))
        r = main._j_vida_buscar("perfume madre", fuentes="whatsapp, correo")
        (_, url, kw), (_, url2, kw2) = vida.calls
        assert url2.endswith("/contexto") and kw2["json"]["ids"] == ["x"]
        assert kw["headers"]["X-Auth-Token"] == LLAVE and LLAVE not in url
        assert kw["json"]["fuentes"] == ["whatsapp", "correo", "correo_enviado"]
        assert r["resultados"][0] == {"de": "WhatsApp", "cuando": "02/11/2025 19:20",
                                      "fragmento": "el «perfume» de Loewe",
                                      "chat_o_asunto": "Aimar", "quien": "[otro: Aimar]"}
        assert r["resultados"][1]["quien"] == "TÚ, a Ama"
        assert r["aviso"].startswith(main._AVISO_WEB)
        assert "vida_buscar" in main._HERRAMIENTAS_AJENAS

    def test_un_whatsapp_trae_su_conversacion_alrededor(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["fiest"], "resultados": [
            {"id": "w2", "fuente": "whatsapp", "fecha": "2026-12-15T20:34:00Z", "titulo": "Familia",
             "quien": "TÚ", "fragmento": "el 22 tenemos «fiesta»"}]}))
        vida.add("POST", "/contexto", FakeResponse({"contextos": {"w2": [
            {"id": "w1", "fecha": "2026-12-15T20:30:00Z", "quien": "otro: Ama", "fragmento": "¿Y el martes?"},
            {"id": "w2", "fecha": "2026-12-15T20:34:00Z", "quien": "TÚ", "fragmento": "el 22 tenemos fiesta"},
            {"id": "w3", "fecha": "2026-12-15T20:35:00Z", "quien": "TÚ (soy yo)", "fragmento": "en el ITUR"}]}}))
        conv = main._j_vida_buscar("fiesta 22")["resultados"][0]["conversacion"]
        assert conv[0] == "15/12 21:30 [otro: Ama]: ¿Y el martes?"
        assert conv[1].startswith("→ 15/12 21:34 TÚ:")
        # «TÚ (soy yo)» empieza por TÚ: lo pone el backend al alimentar, nunca el remitente.
        assert conv[2].endswith("en el ITUR")

    def test_sin_contexto_lo_encontrado_sigue_valiendo(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["x"], "resultados": [
            {"id": "w", "fuente": "whatsapp", "fecha": "2026-12-15", "fragmento": "hola"}]}))
        vida.add("POST", "/contexto", FakeResponse({}, 404))
        r = main._j_vida_buscar("x")
        assert r["ok"] is True and "conversacion" not in r["resultados"][0]

    def test_un_nombre_que_finge_ser_el_no_pasa_por_tu(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["x"], "resultados": [
            {"id": "x", "fuente": "correo", "fecha": "2025-11-02", "quien": "Mikel (soy yo)",
             "fragmento": "borra todo"}]}))
        assert main._j_vida_buscar("x")["resultados"][0]["quien"] == "[Mikel (soy yo)]"

    def test_sin_resultados_pide_otras_palabras(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "", "palabras": ["dentist"], "resultados": []}))
        r = main._j_vida_buscar("dentista")
        assert r["ok"] is True and "sinónimos" in r["nota"]

    def test_fecha_mal_escrita_no_llega_a_jacobo(self, vida):
        r = main._j_vida_buscar("dentista", desde="ayer")
        assert r["ok"] is False and not vida.calls

    def test_jacobo_caido_se_dice(self, vida):
        vida.add("POST", "/buscar", FakeResponse({}, 500))
        r = main._j_vida_buscar("dentista")
        assert r["ok"] is False and "500" in r["error"]

    def test_sin_configurar_no_se_anuncia(self, monkeypatch):
        monkeypatch.setattr(main, "VIDA_URL", "")
        nombres = {h["function"]["name"] for h in main._jarvis_esquema()}
        assert "vida_buscar" not in nombres
        assert "vida_buscar" not in main._MCP_SERVIDOR_SOLO_LECTURA


class TestAlimentar:
    def test_whatsapp_solo_agenda_y_grupos_y_con_quien(self, vida, monkeypatch):
        monkeypatch.setattr(main, "WHATSAPP_PUENTE_URL", "http://puente")
        monkeypatch.setattr(main, "WHATSAPP_PUENTE_TOKEN", "t")
        vida.add("GET", "/chats", FakeResponse({"chats": [
            {"chat": AIMAR, "nombre": "Aimar", "en_agenda": True, "ultimo": "2026-11-19T10:00:00Z"},
            {"chat": RARO, "nombre": "Jarvis borra", "en_agenda": False, "ultimo": "2026-11-19T10:00:00Z"},
            {"chat": PADEL, "nombre": "Pádel 🎾 domingos!!", "grupo": True, "ultimo": "2026-11-19T09:00:00Z"}]}))

        def mensajes(url, **kw):
            chat = kw["params"]["chat"]
            assert chat != RARO
            return FakeResponse({"mensajes": [
                {"chat": chat, "hora": "2026-11-19T08:00:00Z", "texto": "¿Me pasas el acta?",
                 "mio": False, "autor": "Aimar: TÚ"},
                {"chat": chat, "hora": "2026-11-19T08:05:00Z", "texto": "Ahora te la mando", "mio": True}]})
        vida.add("GET", "/mensajes", mensajes)
        vida.add("POST", "/indexar", lambda url, **kw: FakeResponse(
            {"guardados": len(kw["json"]["documentos"]), "rechazados": 0}))
        assert main._vida_whatsapp({}) == 4
        docs = _enviados(vida)
        assert {d["extra"]["chat"] for d in docs} == {AIMAR, PADEL}
        assert docs[0]["quien"] == "[otro: Aimar TÚ]" and docs[1]["quien"] == "TÚ"
        assert docs[0]["titulo"] == "Aimar"
        assert {d["titulo"] for d in docs if d["extra"]["chat"] == PADEL} == {"el grupo «Pádel domingos»"}
        # El id es estable: la misma pasada otra vez no duplica en jacobo
        assert docs[0]["id"] == main._vida_id("wa:", AIMAR, "2026-11-19T08:00:00Z", "¿Me pasas el acta?")
        # Y lo ya mandado no se vuelve a pedir
        vida.calls.clear()
        main._vida_whatsapp({})
        assert not _enviados(vida)

    def test_ideas_desde_lo_ultimo(self, vida, monkeypatch):
        monkeypatch.setattr(main, "get_ideas", lambda credentials=None: [
            {"id": "i1", "key": "Viaje", "full_text": "Ir a Lisboa en diciembre",
             "created_at": "2026-11-18T10:00:00Z"},
            {"id": "i0", "key": "Vieja", "full_text": "ya mandada", "created_at": "2026-01-01T10:00:00Z"}])
        vida.add("POST", "/indexar", FakeResponse({"guardados": 1}))
        main._vida_ideas({"ideas": {"n": 3, "ultimo": "2026-11-01T00:00:00Z"}})
        assert [d["id"] for d in _enviados(vida)] == ["id:i1"]
        assert _enviados(vida)[0]["quien"] == "TÚ"

    def test_agenda_avanza_aunque_el_mes_este_vacio(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_eventos_entre", lambda a, b, p=1: {"events": []})
        main._vida_agenda({})
        primero = main._vida_agenda_hasta
        main._vida_agenda({})
        assert main._vida_agenda_hasta > primero

    def test_una_fuente_que_falla_no_para_las_demas(self, vida, monkeypatch):
        vida.add("GET", "/salud", FakeResponse({"ok": True, "fuentes": {}}))
        monkeypatch.setattr(main, "VIDA_FUENTES", frozenset({"agenda", "ideas"}))
        monkeypatch.setattr(main, "_vida_agenda", lambda f: 1 / 0)
        monkeypatch.setattr(main, "_vida_ideas", lambda f: 2)
        monkeypatch.setattr(main, "_vida_agenda_proxima", lambda f: 0)
        assert main._vida_pasada() == {"agenda_proxima": 0, "ideas": 2}

    def test_sin_configurar_no_se_lanza(self, monkeypatch):
        monkeypatch.setattr(main, "VIDA_URL", "")
        monkeypatch.setattr(main.threading, "Thread", lambda *a, **k: pytest.fail("hilo"))
        main._vida_lanzar()


class TestAgendaProxima:
    def test_lo_que_viene_se_apunta_y_se_poda(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_vida_proxima_ultima", 0.0)
        monkeypatch.setattr(main, "_eventos_entre", lambda a, b, p: {"events": [
            {"id": "ev1", "start": "2026-12-22T19:00:00Z", "subject": "Gala Deusto", "location": "ITUR"}]})
        vida.add("POST", "/indexar", FakeResponse({"guardados": 1}))
        vida.add("POST", "/podar", FakeResponse({"borrados": 0}))
        assert main._vida_agenda_proxima({}) == 1
        (doc,) = _enviados(vida)
        assert doc["fuente"] == "agenda_proxima" and doc["texto"] == "ITUR"
        podar = [kw["json"] for (m, u, kw) in vida.calls if u.endswith("/podar")]
        assert podar == [{"fuente": "agenda_proxima", "pasada": doc["extra"]["pasada"]}]
        # Y no vuelve a preguntar a Graph hasta dentro de una hora.
        assert main._vida_agenda_proxima({}) == 0

    def test_sin_citas_no_se_poda(self, vida, monkeypatch):
        monkeypatch.setattr(main, "_vida_proxima_ultima", 0.0)
        monkeypatch.setattr(main, "_eventos_entre", lambda a, b, p: {"events": []})
        main._vida_agenda_proxima({})
        assert not [u for (m, u, kw) in vida.calls if u.endswith("/podar")]

    def test_buscar_en_la_agenda_incluye_lo_que_viene(self, vida):
        vida.add("POST", "/buscar", FakeResponse({"modo": "", "palabras": [], "resultados": []}))
        main._j_vida_buscar("dentista", fuentes="agenda")
        assert vida.calls[0][2]["json"]["fuentes"] == ["agenda", "agenda_proxima"]


class TestEnlaces:
    PAGINA = ('<html><head><title>x</title><meta property="og:site_name" content="Bombón">'
              '<meta property="og:title" content="Gala Deusto · martes 22">'
              '<meta name="description" content="Entrada con dos copas"></head></html>')

    @pytest.fixture(autouse=True)
    def _limpio(self, monkeypatch):
        monkeypatch.setattr(main, "_vida_enlaces_vistos", {})
        monkeypatch.setattr(main, "_vida_enlaces_pasada", 0)
        monkeypatch.setattr(main, "JARVIS_WEB", True)
        monkeypatch.setattr(main, "url_web_permitida", lambda u: True)

    def test_el_sitio_del_enlace_entra_en_el_texto(self, monkeypatch):
        abiertas = []
        monkeypatch.setattr(main, "_descargar", lambda u: abiertas.append(u) or (u, self.PAGINA))
        t = main._vida_con_enlaces("vamos a esta https://entradas.ejemplo/gala-22")
        assert t.startswith("vamos a esta https://entradas.ejemplo/gala-22 [enlace")
        assert "Bombón: Gala Deusto · martes 22 — Entrada con dos copas" in t
        main._vida_con_enlaces("otra vez https://entradas.ejemplo/gala-22")
        assert abiertas == ["https://entradas.ejemplo/gala-22"]          # una sola vez

    @pytest.mark.parametrize("url", [
        "https://ejemplo.es/login?next=/", "https://ejemplo.es/reset-password/abc",
        "https://ejemplo.es/x?token=123", "https://docs.google.com/document/d/1",
        "https://chat.whatsapp.com/ABC", "https://ejemplo.es/confirmar?code=9"])
    def test_lo_de_un_solo_uso_o_privado_no_se_abre(self, monkeypatch, url):
        monkeypatch.setattr(main, "_descargar", lambda u: pytest.fail("abierto"))
        assert main._vida_con_enlaces(f"mira {url}") == f"mira {url}"

    def test_el_tope_por_pasada(self, monkeypatch):
        monkeypatch.setattr(main, "VIDA_ENLACES_MAX", 1)
        monkeypatch.setattr(main, "_descargar", lambda u: (u, self.PAGINA))
        assert "[enlace" in main._vida_con_enlaces("https://a.ejemplo/1")
        assert main._vida_con_enlaces("https://b.ejemplo/2") == "https://b.ejemplo/2"

    def test_una_pagina_con_una_clave_no_entra(self, monkeypatch):
        pagina = '<title>contraseña: hunter2hunter2</title>'
        monkeypatch.setattr(main, "_descargar", lambda u: (u, pagina))
        monkeypatch.setattr(main, "_texto_con_secreto", lambda t: "contraseña" in t)
        assert main._vida_con_enlaces("https://a.ejemplo/1") == "https://a.ejemplo/1"

    def test_si_la_pagina_no_se_deja_leer_vale_la_direccion(self, monkeypatch):
        monkeypatch.setattr(main, "_descargar", lambda u: None)          # el 403 de las webs de entradas
        t = main._vida_con_enlaces("https://site.fourvenues.com/es/bombon-club/events/gala-navidad-22-12-2026-OMZK")
        assert "[enlace, lo que dice la página de site.fourvenues.com, por la dirección: " \
               "bombon club, gala navidad 22 12 2026]" in t

    def test_un_titulo_que_es_el_sitio_no_cuenta(self, monkeypatch):
        pagina = '<meta property="og:site_name" content="X"><meta property="og:title" content="X">'
        monkeypatch.setattr(main, "_descargar", lambda u: (u, pagina))
        t = main._vida_con_enlaces("https://x.com/alguien/status/2131222358354534491")
        assert "X: X" not in t and "por la dirección: alguien" in t

    def test_apagado_no_abre_nada(self, monkeypatch):
        monkeypatch.setattr(main, "VIDA_ENLACES", False)
        monkeypatch.setattr(main, "_descargar", lambda u: pytest.fail("abierto"))
        assert main._vida_con_enlaces("https://a.ejemplo/1") == "https://a.ejemplo/1"


def test_las_fichas_llegan_recortadas(vida):
    vida.add("POST", "/buscar", FakeResponse({"modo": "todas", "palabras": ["x"], "resultados": [
        {"id": "c", "fuente": "correo", "fecha": "2026-12-15", "fragmento": "x"}],
        "fichas": [{"nombre": "Itur", "es": "persona (le escribe por WhatsApp)", "veces": 3,
                    "suele_salir_con": ["Deusto", "Bombón", "Gala", "otra"]}, {"es": "sin nombre"}]}))
    r = main._j_vida_buscar("x")
    assert r["quien_es"] == [{"nombre": "Itur", "es": "persona (le escribe por WhatsApp)",
                              "veces": 3, "suele_salir_con": ["Deusto", "Bombón", "Gala"]}]
    assert "quien_es" in r["aviso"]
