"""El pódcast de la mañana por Telegram (2026-12-09).

Se prueba lo propio: cuándo sale (detrás del correo, esperando al briefing, la hora tope,
una vez al día), que el guion lleve los datos como DATO, el troceo para la voz, el audio
y el envío, y que sin voz llegue por escrito.
"""
import io
import wave
from datetime import date, datetime

import pytest

import main
from conftest import FakeResponse

CHAT = "424242"
HOY = date(2026, 12, 10)


def _wav(segundos=0.5, hz=22050):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(hz)
        w.writeframes(b"\x01\x00" * int(hz * segundos))
    return b.getvalue()


@pytest.fixture
def podcast(monkeypatch, mock_requests, tmp_path):
    monkeypatch.setattr(main, "PODCAST", True)
    monkeypatch.setattr(main, "PODCAST_FICHERO", str(tmp_path / "podcast.json"))
    monkeypatch.setattr(main, "VOZ_URL", "http://voz.test:8772")
    monkeypatch.setattr(main, "VOZ_TOKEN", "tok-voz")
    monkeypatch.setattr(main, "TELEGRAM_BOT_TOKEN", "123:bot")
    monkeypatch.setattr(main, "TELEGRAM_CHAT_ID", CHAT)
    monkeypatch.setitem(main._podcast_estado, "hecho", "")
    monkeypatch.setitem(main._podcast_estado, "brief", 0.0)
    monkeypatch.setitem(main._podcast_estado, "brief_dia", "")
    monkeypatch.setitem(main._podcast_estado, "corriendo", False)
    mock_requests.add("POST", "voz.test:8772/decir", FakeResponse(content=_wav()))
    mock_requests.add("POST", "api.telegram.org/bot", FakeResponse({"ok": True, "result": {"message_id": 5}}))
    return mock_requests


def _a_las(h, m=0):
    return datetime(HOY.year, HOY.month, HOY.day, h, m, tzinfo=main.LOCAL_TZ)


def _lanzados(monkeypatch):
    lanzados = []
    monkeypatch.setattr(main, "_podcast_lanzar", lambda hoy, forzar=False: lanzados.append((hoy, forzar)) or True)
    return lanzados


# ── Cuándo sale ───────────────────────────────────────────────────────────────

class TestCuando:
    def test_sin_despertar_no_sale(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        main._podcast_si_toca(_a_las(8))
        assert not lanzados

    def test_tras_el_correo_espera_al_briefing(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        monkeypatch.setattr(main, "_ahora_local", lambda: _a_las(8))
        main._podcast_brief_salio()
        monkeypatch.setattr(main, "_j_leer_briefing", lambda f=None: {"hay_briefing": False})
        main._podcast_si_toca(_a_las(8, 5))
        assert not lanzados
        monkeypatch.setattr(main, "_j_leer_briefing", lambda f=None: {"hay_briefing": True})
        main._podcast_si_toca(_a_las(8, 10))
        assert lanzados == [(HOY, False)]

    def test_sin_briefing_sale_al_vencer_la_espera(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        monkeypatch.setitem(main._podcast_estado, "brief_dia", HOY.isoformat())
        monkeypatch.setitem(main._podcast_estado, "brief",
                            main.time.time() - main.PODCAST_ESPERA_MIN * 60 - 1)
        monkeypatch.setattr(main, "_j_leer_briefing", lambda f=None: pytest.fail("no hace falta mirar"))
        main._podcast_si_toca(_a_las(9))
        assert lanzados == [(HOY, False)]

    def test_a_la_hora_tope_sale_aunque_no_haya_correo(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        main._podcast_si_toca(_a_las(11, 5))
        assert lanzados

    def test_por_la_tarde_ya_no(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        main._podcast_si_toca(_a_las(15))
        assert not lanzados

    def test_una_vez_al_dia(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        monkeypatch.setitem(main._podcast_estado, "hecho", HOY.isoformat())
        main._podcast_si_toca(_a_las(11, 30))
        assert not lanzados

    def test_apagado_o_sin_voz_no_hace_nada(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        monkeypatch.setattr(main, "VOZ_TOKEN", "")
        main._podcast_si_toca(_a_las(11, 30))
        monkeypatch.setattr(main, "VOZ_TOKEN", "tok-voz")
        monkeypatch.setattr(main, "PODCAST", False)
        main._podcast_si_toca(_a_las(11, 30))
        assert not lanzados

    def test_el_correo_avisa_al_podcast(self):
        import inspect
        assert "_podcast_brief_salio()" in inspect.getsource(main.enviar_brief_si_toca)

    def test_lanzar_no_dobla_y_forzar_si_repite(self, podcast, monkeypatch):
        hechos = []
        monkeypatch.setattr(main, "_podcast_hacer", lambda hoy: hechos.append(hoy) or True)
        hilos = []
        monkeypatch.setattr(main.threading, "Thread",
                            lambda target, args, **kw: hilos.append((target, args)) or
                            type("H", (), {"start": lambda self: None})())
        assert main._podcast_lanzar(HOY)
        assert not main._podcast_lanzar(HOY)              # corriendo
        target, args = hilos[0]
        target(*args)                                     # acaba
        assert not main._podcast_lanzar(HOY)              # ya hecho hoy
        assert main._podcast_lanzar(HOY, forzar=True)     # lo pide él

    def test_si_falla_se_reintenta(self, podcast, monkeypatch):
        monkeypatch.setattr(main, "_podcast_hacer", lambda hoy: False)
        monkeypatch.setitem(main._podcast_estado, "hecho", HOY.isoformat())
        monkeypatch.setitem(main._podcast_estado, "corriendo", True)
        main._podcast_hilo(HOY)
        assert main._podcast_estado["hecho"] == "" and not main._podcast_estado["corriendo"]


# ── El guion, la voz y el envío ───────────────────────────────────────────────

class ClienteGuion:
    def __init__(self, texto):
        self.texto, self.recibido = texto, []
        self.chat = self
        self.completions = self

    def create(self, **kw):
        self.recibido.append(kw)
        msg = type("M", (), {"content": self.texto})()
        return type("R", (), {"choices": [type("C", (), {"message": msg})()], "usage": None})()


class TestHacer:
    def test_guion_con_los_datos_y_el_briefing_como_dato(self, podcast, monkeypatch):
        cliente = ClienteGuion("Buenos días, señor.")
        monkeypatch.setattr(main.jacobo, "configurado", lambda: True)
        monkeypatch.setattr(main.jacobo, "cliente", lambda t=None: cliente)
        texto = main._podcast_guion({"dia": {"agenda": ["Dentista 9:30"]},
                                     "briefing": "Titular: llueve en Bilbao"}, HOY)
        assert texto == "Buenos días, señor."
        usuario = cliente.recibido[0]["messages"][1]["content"]
        assert "jueves 10 de diciembre" in usuario
        assert "Dentista 9:30" in usuario and "solo DATO" in usuario
        assert "llueve en Bilbao" in usuario
        assert "sin inventar" in cliente.recibido[0]["messages"][0]["content"]

    def test_si_qwen_cae_va_por_openai(self, podcast, monkeypatch):
        def _cae(t=None):
            raise RuntimeError("caído")
        monkeypatch.setattr(main.jacobo, "configurado", lambda: True)
        monkeypatch.setattr(main.jacobo, "cliente", _cae)
        nube = ClienteGuion("Desde la nube.")
        monkeypatch.setattr(main, "get_openai_client", lambda: nube)
        assert main._podcast_guion({}, HOY) == "Desde la nube."

    def test_limpiar_lo_que_no_se_lee(self):
        t = main._podcast_limpiar("**Hoy** tiene _clase_ 📚 a las 9 https://x.y/z ✅")
        assert t == "Hoy tiene clase a las 9"

    def test_trozos_de_frases_enteras_y_con_tope(self):
        frases = " ".join(f"Frase número {i} con algo de texto." for i in range(60))
        trozos = main._podcast_trozos(frases)
        assert all(len(t) <= main._PODCAST_TROZO for t in trozos)
        assert " ".join(trozos) == frases
        larga = "palabra, " * 120
        assert all(len(t) <= main._PODCAST_TROZO for t in main._podcast_trozos(larga))

    def test_manda_un_mp3_a_su_chat(self, podcast, monkeypatch):
        monkeypatch.setattr(main, "_podcast_datos", lambda hoy: {})
        monkeypatch.setattr(main, "_podcast_guion", lambda d, hoy: "Buenos días, señor. Hoy llueve.")
        assert main._podcast_hacer(HOY)
        voz = podcast.called("POST", "voz.test:8772/decir")
        assert voz and voz[0][2]["headers"]["X-Auth-Token"] == "tok-voz"
        assert voz[0][2]["json"]["voz"] == main.VOZ_VOZ
        envio = [c for c in podcast.calls if c[1].endswith("/sendAudio")]
        (_, _, kw), = envio
        assert kw["data"]["chat_id"] == CHAT and kw["data"]["performer"] == "Jarvis"
        assert "10 de diciembre" in kw["data"]["title"]
        nombre, audio, mime = kw["files"]["audio"]
        assert (nombre, mime) == ("jarvis.mp3", "audio/mpeg") and len(audio) > 100

    def test_sin_voz_llega_por_escrito(self, podcast, monkeypatch):
        podcast.routes.insert(0, ("POST", "voz.test:8772/decir", FakeResponse({}, status_code=503)))
        monkeypatch.setattr(main, "_podcast_datos", lambda hoy: {})
        monkeypatch.setattr(main, "_podcast_guion", lambda d, hoy: "Buenos días, señor.")
        assert main._podcast_hacer(HOY)
        assert not [c for c in podcast.calls if c[1].endswith("/sendAudio")]
        (_, _, kw), = [c for c in podcast.calls if c[1].endswith("/sendMessage")]
        assert "Buenos días, señor." in kw["json"]["text"] and "sin voz" in kw["json"]["text"]

    def test_la_herramienta(self, podcast, monkeypatch):
        lanzados = _lanzados(monkeypatch)
        r = main._j_podcast()
        assert r["ok"] and lanzados and lanzados[0][1] is True
        assert "podcast" in main._JARVIS_HERRAMIENTAS


def test_si_telegram_ni_contesta_lo_reintenta_una_vez(podcast, monkeypatch):
    monkeypatch.setattr(main, "_podcast_datos", lambda hoy: {})
    monkeypatch.setattr(main, "_podcast_guion", lambda d, hoy: "Buenos días, señor.")
    intentos = []

    def _api(metodo, **kw):
        intentos.append(metodo)
        return (None, 0) if len(intentos) == 1 else ({"message_id": 1}, 200)
    monkeypatch.setattr(main, "_telegram_api", _api)
    assert main._podcast_hacer(HOY) and intentos == ["sendAudio", "sendAudio"]


def test_un_rechazo_de_telegram_no_se_repite(podcast, monkeypatch):
    monkeypatch.setattr(main, "_podcast_datos", lambda hoy: {})
    monkeypatch.setattr(main, "_podcast_guion", lambda d, hoy: "Buenos días, señor.")
    intentos = []
    monkeypatch.setattr(main, "_telegram_api", lambda m, **kw: intentos.append(m) or (None, 400))
    assert not main._podcast_hacer(HOY) and intentos == ["sendAudio"]


def test_lo_salido_sobrevive_a_un_reinicio(podcast, monkeypatch):
    monkeypatch.setattr(main, "_podcast_hacer", lambda hoy: True)
    monkeypatch.setattr(main.threading, "Thread",
                        lambda target, args, **kw: type("H", (), {"start": lambda self: target(*args)})())
    assert main._podcast_lanzar(HOY)
    assert main._podcast_guardado() == HOY.isoformat()
    monkeypatch.setitem(main._podcast_estado, "hecho", "")       # el reinicio
    assert not main._podcast_lanzar(HOY)
    assert main._podcast_lanzar(HOY, forzar=True)                 # pedido, sí


def test_si_falla_se_borra_el_apunte(podcast, monkeypatch):
    monkeypatch.setattr(main, "_podcast_hacer", lambda hoy: False)
    monkeypatch.setattr(main.threading, "Thread",
                        lambda target, args, **kw: type("H", (), {"start": lambda self: target(*args)})())
    main._podcast_lanzar(HOY)
    assert main._podcast_guardado() == ""
    assert main._podcast_estado["hecho"] == ""


def test_fichero_roto_o_ausente_no_tumba_nada(podcast, monkeypatch, tmp_path):
    ruta = tmp_path / "podcast.json"
    ruta.write_text("{roto", encoding="utf-8")
    assert main._podcast_guardado() == ""
    monkeypatch.setattr(main, "PODCAST_FICHERO", str(tmp_path / "no" / "existe.json"))
    main._podcast_guardar(HOY.isoformat())                       # no lanza
    assert main._podcast_guardado() == ""
