"""Los nombres dichos por teléfono (`backend/nombres_voz.py`) y quién los usa.

Lo que se protege: que una búsqueda de WhatsApp baste aunque el nombre venga en otro orden,
sin tildes o mal oído; que lo que solo se parece vaya marcado y nunca se dé por seguro; y que
nadie reciba una llamada por parecerse a otro sin que Mikel lo haya oído y dicho que sí.
Todos los nombres son inventados.
"""
import time

import pytest

import main
import nombres_voz
from conftest import FakeResponse


class TestEncaja:
    @pytest.mark.parametrize("pedido, guardado", [
        ("Futbito Remo", "Remo - Futbito"), ("Peña Goñi", "PEÑA GOÑI 🎾"), ("Eric", "Erik Zubia"),
        ("Sayoa", "Saioa"), ("el grupo de Remo", "Remo y Futbito"), ("Vivi", "Bibi")])
    def test_en_cualquier_orden_y_como_suene(self, pedido, guardado):
        assert nombres_voz.encaja(pedido, guardado)

    @pytest.mark.parametrize("pedido, guardado", [
        ("Remo Unai", "Remo y Futbito"), ("Ane", "Ana"), ("Ama", "Amaia"), ("", "Ane"), ("Ane", "")])
    def test_lo_que_no_es(self, pedido, guardado):
        assert not nombres_voz.encaja(pedido, guardado)

    def test_la_palabra_entera_gana_al_principio(self):
        filas = [{"nombre": "Amaia"}, {"nombre": "Ama y Aita"}]
        assert nombres_voz.elegir("Ama", filas) == ([filas[1]], 1.0)
        assert nombres_voz.elegir("Ama", filas[:1]) == ([filas[0]], 1.0)

    def test_el_que_se_llama_asi_exactamente_va_delante(self):
        filas = [{"nombre": "Ane Trabajo"}, {"nombre": "Ane"}]
        assert [f["nombre"] for f in nombres_voz.elegir("Ane", filas)[0]] == ["Ane", "Ane Trabajo"]


class TestParecido:
    @pytest.mark.parametrize("pedido, guardado", [
        ("Mendebi", "Mendibil"), ("Ay monte", "Aimonte"), ("monte", "Aimonte"), ("Goicochea", "Goikoetxea")])
    def test_lo_mal_oido_se_ofrece_sin_darlo_por_seguro(self, pedido, guardado):
        filas, certeza = nombres_voz.elegir(pedido, [{"nombre": "Unai"}, {"nombre": guardado}])
        assert [f["nombre"] for f in filas] == [guardado]
        assert nombres_voz.PARECIDO_MIN <= certeza < 1.0

    @pytest.mark.parametrize("pedido, guardado", [
        ("Aimar", "Ama y Aita"), ("Ane", "Ana"), ("Jon", "Joana"), ("Marta", "Marcos"), ("Iker", "Unai")])
    def test_a_otro_no(self, pedido, guardado):
        assert nombres_voz.elegir(pedido, [{"nombre": guardado}]) == ([], 0.0)

    def test_los_trozos_alternan_y_tienen_tope(self):
        t = nombres_voz.trozos("Miquel Aitá Amá")
        assert t[:3] == ["miq", "ait", "ama"] and "mik" in t and len(t) <= 8


# ── WhatsApp ──────────────────────────────────────────────────────────────────

CHATS = [{"chat": "34600-1601@g.us", "nombre": "Remo - Futbito - Unai", "grupo": True},
         {"chat": "34600000001@s.whatsapp.net", "nombre": "Aimonte", "en_agenda": True},
         {"chat": "34600000002@s.whatsapp.net", "nombre": "Amaia", "en_agenda": True}]


@pytest.fixture
def puente(monkeypatch, mock_requests):
    """El puente, buscando como busca el de verdad: un trozo seguido, sin tildes."""
    monkeypatch.setattr(main, "WHATSAPP_PUENTE_URL", "http://whatsapp.prueba:8090")
    monkeypatch.setattr(main, "WHATSAPP_PUENTE_TOKEN", "t")

    def chats(url, params=None, **kw):
        q = main._sin_tildes(params["q"])
        return FakeResponse({"chats": [c for c in CHATS if q in main._sin_tildes(c["nombre"])
                                       or (len(q) >= 4 and q in c["chat"])]})
    mock_requests.add("GET", "/chats", chats)
    return mock_requests


class TestBuscarChats:
    @pytest.mark.parametrize("dicho", ["Unai Futbito Remo", "Unay futbitó", "el grupo de Futbito"])
    def test_el_grupo_sale_a_la_primera(self, puente, dicho):
        r = main._j_whatsapp_chats(dicho)
        assert [c["chat"] for c in r["resultados"]] == ["34600-1601@g.us"] and "nota" not in r

    def test_lo_mal_oido_sale_marcado(self, puente):
        r = main._j_whatsapp_chats("Aymontes")
        assert [c["nombre"] for c in r["resultados"]] == ["Aimonte"]
        assert "pregúntale si es ese" in r["nota"]

    def test_si_no_se_parece_a_nadie_se_dice(self, puente):
        r = main._j_whatsapp_chats("Bartolomé")
        assert r["resultados"] == [] and "No encuentro" in r["nota"]
        assert len(puente.called("GET", "/chats")) <= 12

    def test_lo_que_acierta_a_la_primera_no_pregunta_mas(self, puente):
        main._j_whatsapp_chats("Amaia")
        main._j_whatsapp_chats("600000001")
        main._j_whatsapp_chats("")
        assert len(puente.called("GET", "/chats")) == 3

    def test_por_telefono_el_grupo_se_dice_por_su_nombre(self, puente):
        r = main._j_whatsapp_chats("Futbito Remo")
        s = main._mcp_telefono_sanear("whatsapp_chats", {"texto": "Futbito Remo"}, r, sin_shell=True)
        assert s["resultados"][0]["nombre"] == "el grupo «Remo Futbito Unai»"


# ── A quién se llama ──────────────────────────────────────────────────────────

def _c(nombre, tel, **x):
    return {"nombre": nombre, "pila": nombre.split()[0], "telefono": tel,
            "nombres": sorted({main._sin_tildes(nombre), main._sin_tildes(nombre.split()[0])}), **x}


@pytest.fixture
def agenda(monkeypatch):
    filas = [_c("Aimonte", "+34600000001"), _c("Erik Zubia", "+34600000002"), _c("Unai Rey", "+34600000003")]
    monkeypatch.setattr(main, "_contactos_cache", {"ts": time.time(), "filas": filas, "incompleto": ""})
    monkeypatch.setattr(main, "_contactos", lambda fresco=False: filas)
    return filas


class TestAQuienSeLlama:
    def test_suena_igual_es_el(self, agenda):
        assert main._tercero_destino("Eric")["contacto"]["nombre"] == "Erik Zubia"

    def test_lo_parecido_solo_si_antes_se_pregunta(self, agenda):
        assert main._tercero_destino("Aymontes", adivinar=True)["contacto"]["nombre"] == "Aimonte"
        r = main._tercero_destino("Aymontes")
        assert r["parecidos"] == ["Aimonte"] and "Pregúntale si es ese" in r["error"]

    def test_dos_que_se_parecen_igual_no_se_adivinan(self, agenda):
        agenda.append(_c("Aimontes B", "+34600000004"))
        assert "error" in main._tercero_destino("Haimonter", adivinar=True)

    def test_el_vetado_ni_se_sugiere(self, agenda, monkeypatch):
        monkeypatch.setattr(main, "TERCEROS_NUNCA", {"aimonte"})
        for dicho in ("Aymonte", "Aymontes"):
            assert main._tercero_destino(dicho, adivinar=True)["parecidos"] == []

    def test_con_media_agenda_no_se_ofrece_a_otro(self, agenda, monkeypatch):
        monkeypatch.setitem(main._contactos_cache, "incompleto", "iCloud no contesta.")
        r = main._tercero_destino("Aymontes", adivinar=True)
        assert r["parecidos"] == [] and "iCloud" in r["error"]

    def test_a_tres_ofrece_y_el_si_vale_una_vez(self):
        assert main._frase_contacto("Aymontes", "No encuentro a «Aymontes»", ["Aimonte"]) == \
            "No encuentro a Aymontes en sus contactos, señor. ¿Será Aimonte?"
        main._a_tres_ofrecidos["c1"] = ("Aimonte", time.time())
        assert not main._a_tres_ofrecido("c2", "Aimonte")
        assert main._a_tres_ofrecido("c1", "aimonte") and not main._a_tres_ofrecido("c1", "Aimonte")
        main._a_tres_ofrecidos["c1"] = ("Aimonte", time.time())
        assert not main._a_tres_ofrecido("c1", "Otro")
