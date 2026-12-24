"""«Cuando llegue a casa, diles que ya he llegado» (2026-12-23), con el puente simulado.

Lo que se protege: que no diga «ya he llegado» sin haber llegado (pasar por delante, un
parpadeo del GPS, pedirlo estando ya en casa); que salga UNA vez aunque se crucen el aviso de
presencia, el temporizador y el tick; que lo confirmado sea lo que sale; que el texto no pase
por Supabase; y que un fallo se cuente en vez de repetirse.
"""
import json
from datetime import datetime, timedelta, timezone

import pytest

import al_llegar
import main
from conftest import FakeResponse

GRUPO = "34600000001-1500000000@g.us"
T0 = 1_800_000_000.0
CRUDO_REAL = main._wa_llegar_crudo      # la fixture `casa` lo sustituye


def _fila(crudo, momento="llegar", lugar="casa", ahora=T0):
    return al_llegar.nuevo(1, GRUPO, "al grupo «Casa»", "Ya he llegado", lugar, momento, crudo, ahora)


class TestCuandoSale:
    def test_de_camino_y_llega(self):
        f = _fila(("fuera", T0 - 900))
        r = al_llegar.mirar([f], ("casa", T0 + 400), T0 + 400)
        assert not r["salen"] and r["espera"] == al_llegar.ESTABLE_S
        r = al_llegar.mirar([f], ("casa", T0 + 400), T0 + 400 + al_llegar.ESTABLE_S)
        assert [x["id"] for x in r["salen"]] == [1] and r["quedan"][0]["saliendo"]

    def test_pasar_por_delante_de_casa_no_es_llegar(self):
        f = _fila(("fuera", T0 - 900))
        al_llegar.mirar([f], ("casa", T0 + 100), T0 + 100)
        r = al_llegar.mirar([f], ("fuera", T0 + 160), T0 + 400)
        assert not r["salen"] and f["armado"]

    def test_pedido_ya_en_casa_no_sale_hasta_irse_y_volver(self):
        f = _fila(("casa", T0 - 900))
        assert not al_llegar.mirar([f], ("casa", T0 - 900), T0 + 3600)["salen"]
        # Un parpadeo del GPS no lo arma…
        al_llegar.mirar([f], ("fuera", T0 + 4000), T0 + 4030)
        assert not f["armado"]
        assert not al_llegar.mirar([f], ("casa", T0 + 4040), T0 + 4400)["salen"]
        # …salir de verdad, sí.
        al_llegar.mirar([f], ("fuera", T0 + 5000), T0 + 5300)
        assert f["armado"]
        assert al_llegar.mirar([f], ("casa", T0 + 6000), T0 + 6200)["salen"]

    def test_sin_saber_donde_esta_no_nace_armado(self):
        f = _fila(None)
        assert not f["armado"]
        assert not al_llegar.mirar([f], None, T0 + 10)["salen"]

    def test_al_salir(self):
        f = _fila(("gimnasio", T0 - 600), momento="salir", lugar="gimnasio")
        assert not al_llegar.mirar([f], ("gimnasio", T0 - 600), T0 + 600)["salen"]
        assert al_llegar.mirar([f], ("fuera", T0 + 900), T0 + 1100)["salen"]

    def test_llegar_a_otro_sitio_no_vale(self):
        f = _fila(("fuera", T0 - 900))
        assert not al_llegar.mirar([f], ("gimnasio", T0 + 60), T0 + 900)["salen"]

    def test_caduca_y_lo_que_se_quedo_a_medias_no_se_repite(self):
        f = _fila(("fuera", T0 - 900))
        r = al_llegar.mirar([dict(f)], ("casa", T0 + al_llegar.CADUCA_S), T0 + al_llegar.CADUCA_S + 200)
        assert r["caducan"] and not r["salen"] and not r["quedan"]
        r = al_llegar.mirar([{**f, "saliendo": T0}], ("casa", T0), T0 + al_llegar.SALIENDO_S + 1)
        assert r["perdidos"] and not r["salen"]

    @pytest.mark.parametrize("lugar,momento,frase", [
        ("casa", "llegar", "al llegar a casa"), ("casa", "salir", "al salir de casa"),
        ("gimnasio", "llegar", "al llegar al gimnasio"), ("gimnasio", "salir", "al salir del gimnasio"),
        ("uni", "llegar", "al llegar a la uni")])
    def test_se_dice_bien(self, lugar, momento, frase):
        assert al_llegar.en_el_sitio(lugar, momento) == frase


@pytest.fixture
def casa(monkeypatch, mock_requests, tmp_path):
    """El puente, un fichero propio, el reloj parado y los avisos apuntados."""
    monkeypatch.setattr(main, "WHATSAPP_PUENTE_URL", "http://whatsapp.prueba:8090")
    monkeypatch.setattr(main, "WHATSAPP_PUENTE_TOKEN", "token")
    monkeypatch.setattr(main, "WA_LLEGAR_FICHERO", str(tmp_path / "al_llegar.json"))
    monkeypatch.setattr(main, "_wa_llegar_filas", None)
    monkeypatch.setattr(main, "_wa_llegar_reloj", None)

    class Casa:
        red, avisos, relojes, ahora = mock_requests, [], [], T0
        sitio = ("fuera", T0 - 900)
        fichero = tmp_path / "al_llegar.json"

        def en(self, lugar, pasan):
            self.ahora += pasan
            if lugar != self.sitio[0]:
                self.sitio = (lugar, self.ahora)
            main._wa_llegar_mirar()

    c = Casa()

    class Reloj:
        def __init__(self, seg, fn):
            c.relojes.append(seg)
        def start(self): pass
        def cancel(self): pass

    class Hilo:
        def __init__(self, target, args=(), **_):
            self.va = lambda: target(*args)
        def start(self): self.va()

    monkeypatch.setattr(main.threading, "Timer", Reloj)
    monkeypatch.setattr(main.threading, "Thread", Hilo)
    monkeypatch.setattr(main.time, "time", lambda: c.ahora)
    monkeypatch.setattr(main, "_wa_llegar_crudo", lambda: c.sitio)
    monkeypatch.setattr(main, "_apuntar_aviso", lambda regla, texto, **kw: c.avisos.append(texto) or True)
    monkeypatch.setattr(main, "_entregar_aviso_ya", lambda pid: "movil")
    mock_requests.add("GET", "/chats", FakeResponse({"chats": [
        {"chat": GRUPO, "nombre": "Casa", "grupo": True}]}))
    mock_requests.add("POST", "/enviar", FakeResponse({"ok": True, "hora": "2026-12-23T05:54:00Z"}))
    return c


ARGS = {"chat": GRUPO, "texto": "Ya he llegado a casa", "lugar": "casa"}


class TestDePuntaAPunta:
    def test_se_confirma_y_la_frase_dice_cuando_a_quien_y_que(self, casa):
        assert main._jarvis_confirma(main._JARVIS_HERRAMIENTAS["whatsapp_programar"], ARGS)
        assert main._propuesta_invalida("whatsapp_programar", ARGS) == ""
        assert main._args_de("whatsapp_programar", ARGS) == ARGS
        d = main._describir_whatsapp_programar(ARGS)
        assert d == {"texto": "Mandar por WhatsApp al llegar a casa al grupo «Casa»: "
                              "«Ya he llegado a casa»"}
        assert "al llegar a casa" in main._pregunta_hablada("whatsapp_programar", d["texto"])

    def test_la_llamada_del_23_de_diciembre(self, casa):
        r = main._jarvis_despachar("whatsapp_programar", dict(ARGS))
        assert r["ok"] and r["cuando"] == "al llegar a casa" and "ojo" not in r
        assert main._lo_hecho("whatsapp_programar", {}, r) == "Hecho. Saldrá al llegar a casa."
        casa.en("casa", 411)                       # 05:52:15, el aviso de presencia
        assert not casa.red.called("POST", "/enviar")
        assert casa.relojes[-1] == pytest.approx(122)
        casa.en("casa", 122)                       # el temporizador, no el tick de las 07:00
        enviados = casa.red.called("POST", "/enviar")
        assert [e[2]["json"] for e in enviados] == [{"chat": GRUPO, "texto": "Ya he llegado a casa"}]
        for _ in range(3):
            casa.en("casa", 300)
        assert len(casa.red.called("POST", "/enviar")) == 1
        assert len(casa.avisos) == 1 and "Enviado" in casa.avisos[0]
        assert "Ya he llegado" not in casa.avisos[0]
        assert json.loads(casa.fichero.read_text(encoding="utf-8")) == []

    def test_sobrevive_a_un_reinicio(self, casa, monkeypatch):
        main._j_whatsapp_programar(**ARGS)
        monkeypatch.setattr(main, "_wa_llegar_filas", None)
        casa.en("casa", 60)
        casa.en("casa", 130)
        assert len(casa.red.called("POST", "/enviar")) == 1

    def test_si_ya_consta_en_casa_se_lo_dice(self, casa):
        casa.sitio = ("casa", T0 - 900)
        r = main._j_whatsapp_programar(**ARGS)
        assert "ya está en casa" in r["ojo"]
        assert "la próxima vez" in main._lo_hecho("whatsapp_programar", {}, r)
        casa.en("casa", 600)
        assert not casa.red.called("POST", "/enviar")

    def test_un_fallo_se_cuenta_y_no_se_repite(self, casa, monkeypatch):
        main._j_whatsapp_programar(**ARGS)
        monkeypatch.setattr(main, "_j_whatsapp_enviar",
                            lambda chat, texto: {"ok": False, "error": "el puente no contesta"})
        casa.en("casa", 60)
        casa.en("casa", 130)
        casa.en("casa", 600)
        assert len(casa.avisos) == 1 and "No me consta" in casa.avisos[0]

    def test_no_pasa_nada_por_supabase(self, casa):
        main._j_whatsapp_programar(**ARGS)
        assert not [x for x in casa.red.calls if "Ya he llegado" in str(x)]

    def test_se_lista_y_se_cancela_como_los_de_hora(self, casa):
        casa.red.add("GET", "/programados", FakeResponse({"programados": []}))
        main._j_whatsapp_programar(**ARGS)
        [p] = main._j_whatsapp_programados()["programados"]
        assert p["id"] == "sitio-1" and p["cuando"] == "al llegar a casa" and p["estado"] == "pendiente"
        assert main._j_whatsapp_cancelar_programado("sitio-1") == {"ok": True, "cancelado": "sitio-1"}
        assert main._j_whatsapp_cancelar_programado("sitio-1")["ok"] is False
        casa.en("casa", 600)
        assert not casa.red.called("POST", "/enviar")

    def test_lo_que_no_vale(self, casa):
        malo = lambda **a: main._propuesta_invalida("whatsapp_programar", {**ARGS, **a})
        assert "sitios" in malo(lugar="la luna")
        assert "momento" in malo(momento="pasar")
        assert "a la vez" in malo(fecha="2027-01-01", hora="10:00")
        assert "lugar" in main._propuesta_invalida("whatsapp_programar", {"chat": GRUPO, "texto": "x"})

    def test_un_fallo_aqui_no_tumba_la_presencia(self, casa, monkeypatch):
        monkeypatch.setattr(main, "_wa_llegar_cargar", lambda: 1 / 0)
        main._wa_llegar_mirar()


def test_lo_crudo_sale_de_la_presencia(monkeypatch):
    desde = datetime.now(timezone.utc) - timedelta(minutes=3)
    monkeypatch.setattr(main, "presencia_vigente", lambda: {"zona": "home", "en_casa": True})
    monkeypatch.setattr(main, "_lugar_estado", {"crudo": ("casa", desde), "firme": ("fuera", desde)})
    assert main._wa_llegar_crudo() == ("casa", desde.timestamp())
    monkeypatch.setattr(main, "presencia_vigente", lambda: None)
    assert main._wa_llegar_crudo() is None


class TestSinSaberDondeEsta:
    """HA dice `unavailable` o `unknown` cuando el móvil o la integración se caen. Para el
    resto del backend eso es «fuera», y aquí mandaba un «ya he salido de casa» sin salir."""

    @pytest.fixture
    def presencia(self, monkeypatch, casa, client):
        crudo_real = CRUDO_REAL
        monkeypatch.setattr(main, "_wa_llegar_crudo", crudo_real)
        monkeypatch.setattr(main, "_lugar_estado", {})
        monkeypatch.setattr(main, "HA_POLL_TOKEN", "ha")
        monkeypatch.setattr(main, "_leer_tramos", lambda *a, **k: [])
        monkeypatch.setattr(main, "_ahora_local", lambda: datetime.fromtimestamp(casa.ahora, timezone.utc))
        monkeypatch.setattr(main, "_edad_presencia", lambda p: 0.0)
        fila = {}
        monkeypatch.setattr(main, "_leer_presencia", lambda: dict(fila) or None)
        monkeypatch.setattr(main, "_cachear_presencia", lambda p: fila.update(p))
        casa.red.add("POST", "/rest/v1/", FakeResponse([], 201))

        def dice(zona, pasan):
            casa.ahora += pasan
            r = client.post("/ha/presencia", json={"zona": zona}, headers={"X-Auth-Token": "ha"})
            assert r.status_code == 200
        return dice

    @pytest.mark.parametrize("zona", ["unavailable", "unknown", ""])
    def test_el_movil_sin_senal_no_es_haber_salido(self, casa, presencia, zona):
        presencia("home", 0)
        assert main._j_whatsapp_programar(GRUPO, "Ya voy", lugar="casa", momento="salir")["ok"]
        presencia(zona, 60)
        presencia(zona, 900)
        assert not casa.red.called("POST", "/enviar")
        presencia("not_home", 60)
        presencia("not_home", 900)
        assert len(casa.red.called("POST", "/enviar")) == 1

    def test_ni_arma_uno_de_llegar_pedido_ya_en_casa(self, casa, presencia):
        presencia("home", 0)
        assert "ya está en casa" in main._j_whatsapp_programar(**ARGS)["ojo"]
        presencia("unavailable", 60)
        presencia("unavailable", 900)
        presencia("home", 60)
        presencia("home", 900)
        assert not casa.red.called("POST", "/enviar")


def test_pedido_dos_veces_sale_uno(casa):
    """La llamada se corta, o Jarvis lo propone otra vez: el grupo no recibe dos iguales."""
    a = main._j_whatsapp_programar(**ARGS)
    b = main._j_whatsapp_programar(**{**ARGS, "texto": " Ya he llegado  a casa "})
    assert b["ok"] and b["id"] == a["id"]
    # Otro texto al mismo chat sí se apunta, pero se le dice que hay dos.
    c = main._j_whatsapp_programar(**{**ARGS, "texto": "Ya estoy"})
    assert c["id"] != a["id"] and "otro" in c["ojo"]
    main._j_whatsapp_cancelar_programado(c["id"])
    casa.en("casa", 60)
    casa.en("casa", 130)
    assert len(casa.red.called("POST", "/enviar")) == 1
