"""Recordatorios por sitio o por persona: la lógica pura (`backend/recordar.py`).

Lo que se protege: que «Erik» con dos Erik en la agenda pregunte en vez de adivinar; que una
persona se reconozca por su teléfono (y no por una palabra suelta del nombre); que uno de
una vez salte una vez, uno de cada vez no salte en cada mensaje, uno caducado no salte, y
que nada salte por algo que pasó antes de pedirlo.
"""
from datetime import datetime, timedelta, timezone

import recordar

AHORA = datetime(2026, 12, 10, 18, 0, tzinfo=timezone.utc)
ERIK_P = {"nombre": "Erik Pérez", "telefono": "+34600111222"}
ERIK_G = {"nombre": "Erik Gómez", "telefono": "+34600333444"}


def _rec(**extra):
    base = {"id": "r1", "texto": "devolverle el libro", "persona": "Erik Pérez",
            "persona_tel": "+34600111222", "momento": "hablar",
            "creado": (AHORA - timedelta(hours=1)).isoformat()}
    return {**base, **extra}


class TestQuien:
    def test_dos_erik_se_pregunta(self):
        r = recordar.elegir_contacto("Erik", [ERIK_P, ERIK_G])
        assert "error" in r and "Erik Pérez" in r["error"] and "Erik Gómez" in r["error"]
        assert r["candidatos"] == ["Erik Pérez", "Erik Gómez"]

    def test_el_nombre_entero_desempata(self):
        r = recordar.elegir_contacto("erik perez", [ERIK_P, ERIK_G])
        assert r["contacto"] is ERIK_P

    def test_el_mismo_numero_en_outlook_e_icloud_no_es_varios(self):
        copia = {"nombre": "Erik Perez", "telefono": "600 11 12 22"}
        assert recordar.elegir_contacto("Erik", [ERIK_P, copia])["contacto"] is ERIK_P

    def test_nadie(self):
        assert "No encuentro" in recordar.elegir_contacto("Zacarías", [])["error"]


class TestEncaja:
    def test_por_telefono_da_igual_el_formato(self):
        assert recordar.coincide_persona(_rec(), telefono="34600111222@s.whatsapp.net")
        assert recordar.coincide_persona(_rec(), telefono="+34 600 11 12 22")

    def test_otro_numero_no_aunque_se_llame_igual(self):
        assert not recordar.coincide_persona(_rec(), telefono="+34600333444", nombre="Erik Pérez")

    def test_sin_telefono_solo_el_nombre_entero(self):
        rec = _rec(persona_tel=None)
        assert recordar.coincide_persona(rec, nombre="erik pérez")
        assert not recordar.coincide_persona(rec, nombre="Erik")

    def test_uno_de_lugar_no_es_de_persona(self):
        assert not recordar.coincide_persona({"lugar": "casa"}, telefono="+34600111222")

    def test_lugar_y_momento(self):
        rec = {"lugar": "uni", "momento": "llegar"}
        assert recordar.coincide_lugar(rec, "uni", "llegar")
        assert not recordar.coincide_lugar(rec, "uni", "salir")
        assert not recordar.coincide_lugar(rec, "casa", "llegar")
        # Sin momento es «al llegar», como en la tabla.
        assert recordar.coincide_lugar({"lugar": "casa"}, "casa", "llegar")


class TestCuandoSalta:
    def test_una_vez(self):
        rec = _rec()
        assert recordar.toca(rec, AHORA)
        rec.update(recordar.tras_disparar(rec, AHORA))
        assert rec["disparado_at"] and rec["veces"] == 1
        assert not recordar.toca(rec, AHORA + timedelta(days=1))

    def test_cada_vez_sigue_vivo_pero_no_en_cada_mensaje(self):
        rec = _rec(cada_vez=True)
        assert recordar.toca(rec, AHORA)
        rec.update(recordar.tras_disparar(rec, AHORA))
        assert "disparado_at" not in rec
        assert not recordar.toca(rec, AHORA + timedelta(minutes=5))
        assert recordar.toca(rec, AHORA + timedelta(hours=recordar.CADA_VEZ_HORAS_DEFECTO, minutes=1))
        rec.update(recordar.tras_disparar(rec, AHORA + timedelta(hours=5)))
        assert rec["veces"] == 2

    def test_caducado_no_salta(self):
        rec = _rec(caduca=(AHORA - timedelta(minutes=1)).isoformat())
        assert not recordar.toca(rec, AHORA)
        assert recordar.toca(_rec(caduca=(AHORA + timedelta(days=1)).isoformat()), AHORA)

    def test_lo_que_paso_antes_de_pedirlo_no_cuenta(self):
        rec = _rec(creado=AHORA.isoformat())
        assert not recordar.toca(rec, AHORA, suceso=AHORA - timedelta(minutes=3))
        assert recordar.toca(rec, AHORA + timedelta(minutes=5), suceso=AHORA + timedelta(minutes=1))

    def test_caducidad_por_dias(self):
        assert recordar.caducidad(7, AHORA) == AHORA + timedelta(days=7)
        assert recordar.caducidad(0, AHORA) is None
        assert recordar.caducidad("x", AHORA) is None
        assert recordar.caducidad(10_000, AHORA) == AHORA + timedelta(days=recordar.DIAS_MAX)

    def test_cada_vez_de_palabra(self):
        assert recordar.es_cada_vez("cada vez") and recordar.es_cada_vez("siempre")
        assert recordar.es_cada_vez(True)
        assert not recordar.es_cada_vez("una") and not recordar.es_cada_vez(None)


class TestQueSeDice:
    def test_aviso_de_persona(self):
        t = recordar.texto_aviso(_rec(), "whatsapp")
        assert t.startswith("Erik Pérez le ha escrito por WhatsApp") and "devolverle el libro" in t

    def test_aviso_de_lugar_es_el_texto(self):
        assert recordar.texto_aviso({"lugar": "uni", "texto": "  sacar  apuntes "}) == "sacar apuntes"

    def test_describir(self):
        rec = _rec(cada_vez=True, caduca="2026-12-17T10:00:00+00:00")
        assert recordar.describir(rec) == "al hablar con Erik Pérez (cada vez, hasta el 17/12)"
        assert recordar.describir({"lugar": "gimnasio", "momento": "salir"}) == "al salir de gimnasio"


# ── El enganche en main.py (con Supabase y el puente simulados) ──────────────────

import pytest  # noqa: E402

import main  # noqa: E402
from conftest import FakeResponse  # noqa: E402

RID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"


@pytest.fixture
def encendido(monkeypatch):
    monkeypatch.setattr(main, "RECORDAR_CUANDO", True)
    main._recordar_cache.update(ts=0.0, filas=[], sin_migracion=False)
    main._recordar_wa.update(arranque=None, visto=0.0, corriendo=False, ultima=0.0)
    monkeypatch.setattr(main, "_recordatorio_marcar", lambda cuando: None)
    yield
    main._recordar_cache.update(ts=0.0, filas=[], sin_migracion=False)


def _fila(**extra):
    hace = datetime.now(timezone.utc) - timedelta(hours=1)
    return {**_rec(id=RID, creado=hace.isoformat()), **extra}


class TestApuntar:
    def test_apagado_no_se_ofrece_ni_se_apunta(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "RECORDAR_CUANDO", False)
        assert main._j_recordarme_con_alguien("Erik", "x")["ok"] is False
        assert not mock_requests.called("POST", "recordatorios_lugar")

    def test_con_dos_erik_pregunta(self, mock_requests, encendido, monkeypatch):
        monkeypatch.setattr(main, "_buscar_contacto", lambda n: [ERIK_P, ERIK_G])
        r = main._j_recordarme_con_alguien("Erik", "devolverle el libro")
        assert r["ok"] is False and r["candidatos"] == ["Erik Pérez", "Erik Gómez"]
        assert not mock_requests.called("POST", "recordatorios_lugar")

    def test_se_apunta_con_su_telefono(self, mock_requests, encendido, monkeypatch):
        monkeypatch.setattr(main, "_buscar_contacto", lambda n: [ERIK_P])
        mock_requests.add("POST", "recordatorios_lugar", FakeResponse([{"id": RID}], 201))
        r = main._j_recordarme_con_alguien("Erik", "devolverle el libro", "cada_vez", 7)
        assert r["ok"] is True and r["persona"] == "Erik Pérez"
        fila = mock_requests.called("POST", "recordatorios_lugar")[0][2]["json"]
        assert fila["persona_tel"] == "+34600111222" and fila["momento"] == "hablar"
        assert fila["cada_vez"] is True and fila["caduca"] and fila["lugar"] is None

    def test_sin_migracion_lo_dice(self, mock_requests, encendido, monkeypatch):
        monkeypatch.setattr(main, "_buscar_contacto", lambda n: [ERIK_P])
        mock_requests.add("POST", "recordatorios_lugar", FakeResponse({}, 400))
        r = main._j_recordarme_con_alguien("Erik", "x")
        assert r["ok"] is False and "20261210_recordar_cuando" in r["motivo"]

    def test_lugar_apagado_sigue_como_siempre(self, mock_requests):
        mock_requests.add("POST", "recordatorios_lugar", FakeResponse([{"id": "r1"}], 201))
        r = main._j_recordarme_lugar("x", "uni", "llegar", "cada_vez", 7)
        cuerpo = mock_requests.called("POST", "recordatorios_lugar")[0][2]["json"]
        assert cuerpo == {"texto": "x", "lugar": "uni", "momento": "llegar"}
        assert "RECORDAR_CUANDO" in r["nota"]

    def test_lugar_encendido_lleva_cada_vez(self, mock_requests, encendido):
        mock_requests.add("POST", "recordatorios_lugar", FakeResponse([{"id": "r1"}], 201))
        main._j_recordarme_lugar("pesarme", "gimnasio", "llegar", "cada_vez")
        cuerpo = mock_requests.called("POST", "recordatorios_lugar")[0][2]["json"]
        assert cuerpo["cada_vez"] is True and "caduca" not in cuerpo

    def test_la_herramienta_solo_existe_encendida(self, monkeypatch):
        monkeypatch.setattr(main, "RECORDAR_CUANDO", False)
        assert "recordarme_con_alguien" not in _nombres_disponibles()
        monkeypatch.setattr(main, "RECORDAR_CUANDO", True)
        assert "recordarme_con_alguien" in _nombres_disponibles()


def _nombres_disponibles():
    return {h["function"]["name"] for h in main._jarvis_esquema()}


class TestDisparar:
    def test_una_vez_al_llegar_reserva_y_avisa(self, mock_requests, encendido):
        fila = {"id": RID, "texto": "sacar apuntes", "lugar": "uni", "momento": "llegar",
                "creado": (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()}
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([fila]))
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": RID}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._disparar_recordatorios_lugar("uni", "llegar", datetime.now(timezone.utc)) == 1
        patch = mock_requests.called("PATCH", "recordatorios_lugar")[0]
        assert "disparado_at=is.null" in patch[1] and patch[2]["json"]["disparado_at"]
        assert mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"] == "sacar apuntes"

    def test_al_salir_no_salta_el_de_llegar(self, mock_requests, encendido):
        fila = {"id": RID, "texto": "x", "lugar": "uni", "momento": "llegar",
                "creado": (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()}
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([fila]))
        assert main._disparar_recordatorios_lugar("uni", "salir", datetime.now(timezone.utc)) == 0

    def test_caducado_se_cierra_sin_avisar(self, mock_requests, encendido):
        fila = _fila(caduca=(datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat())
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([fila]))
        assert main._recordar_por_persona("+34600111222", suceso="whatsapp") == []
        assert mock_requests.called("PATCH", "recordatorios_lugar")
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_cada_vez_no_cierra_la_fila(self, mock_requests, encendido):
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([_fila(cada_vez=True)]))
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": RID}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._recordar_por_persona("34600111222@s.whatsapp.net", suceso="whatsapp")
        patch = mock_requests.called("PATCH", "recordatorios_lugar")[0]
        assert "ultimo_disparo=is.null" in patch[1]
        assert "disparado_at" not in patch[2]["json"] and patch[2]["json"]["ultimo_disparo"]

    def test_otra_persona_no(self, mock_requests, encendido):
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([_fila()]))
        assert main._recordar_por_persona("+34600333444", "Erik Gómez", "whatsapp") == []
        assert not mock_requests.called("PATCH", "recordatorios_lugar")

    def test_si_falla_el_alta_se_libera(self, mock_requests, encendido):
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([_fila()]))
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": RID}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse({}, 500))
        assert main._recordar_por_persona("+34600111222", suceso="whatsapp") == []
        liberar = mock_requests.called("PATCH", "recordatorios_lugar")[-1][2]["json"]
        assert liberar["disparado_at"] is None

    def test_encendido_sin_migracion_los_de_lugar_siguen(self, mock_requests, encendido):
        rid = RID

        def _get(url, **kw):
            if "cada_vez" in url:                     # la consulta nueva: columnas que no hay
                return FakeResponse({}, 400)
            return FakeResponse([{"id": rid, "texto": "sacar la basura"}])
        mock_requests.add("GET", "recordatorios_lugar", _get)
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": rid}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._disparar_recordatorios_lugar("casa", "llegar", datetime.now(timezone.utc)) == 1

    def test_apagado_no_dispara_nada(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "RECORDAR_CUANDO", False)
        assert main._recordar_por_persona("+34600111222", suceso="whatsapp") == []
        assert not mock_requests.calls


class TestWhatsapp:
    def _puente(self, monkeypatch, mensajes):
        monkeypatch.setattr(main, "_whatsapp", lambda *a, **k: {"mensajes": mensajes})

    def test_lo_de_antes_de_arrancar_no_cuenta_y_lo_nuevo_si(self, mock_requests, encendido,
                                                             monkeypatch):
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([_fila()]))
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": RID}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._recordar_wa_pasada() == 0          # la primera solo fija el arranque
        main._recordar_wa["visto"] -= 120
        reciente = (datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat()
        self._puente(monkeypatch, [
            {"chat": "34600111222@s.whatsapp.net", "hora": reciente, "texto": "hola", "mio": False},
            {"chat": "34600999888@s.whatsapp.net", "hora": reciente, "texto": "otro"},
            {"chat": "123456789-111@g.us", "hora": reciente, "texto": "grupo", "grupo": True},
        ])
        assert main._recordar_wa_pasada() == 1
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert aviso.startswith("Erik Pérez le ha escrito por WhatsApp")

    def test_sin_pendientes_no_se_pregunta_al_puente(self, mock_requests, encendido, monkeypatch):
        llamado = []
        monkeypatch.setattr(main, "_whatsapp", lambda *a, **k: llamado.append(a) or {})
        main._recordar_wa_pasada()
        main._recordar_wa_pasada()
        assert not llamado


class TestLlamadas:
    def test_la_llamada_a_tercero_lo_lleva_en_el_encargo(self, mock_requests, encendido, monkeypatch):
        monkeypatch.setattr(main, "_terceros_configurado", lambda: True)
        monkeypatch.setattr(main, "TERCEROS_DESDE", 0)
        monkeypatch.setattr(main, "TERCEROS_HASTA", 24)
        monkeypatch.setattr(main, "_tercero_en_curso", lambda: None)
        monkeypatch.setattr(main, "_tercero_destino", lambda n, **k: {
            "contacto": {"nombre": "Erik Pérez", "pila": "Erik", "telefono": "+34600111222"},
            "propio": False})
        monkeypatch.setattr(main, "_tercero_con_claude", lambda: False)
        monkeypatch.setattr(main, "_lanzar_llamada", lambda cuerpo: None)
        mock_requests.add("GET", "recordatorios_lugar", FakeResponse([_fila()]))
        mock_requests.add("PATCH", "recordatorios_lugar", FakeResponse([{"id": RID}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._j_llamar_a_alguien("Erik", "Hola Erik", "preguntarle si come")
        mision = [m for m in main._terceros.values() if m["telefono"] == "+34600111222"][-1]
        assert "devolverle el libro" in mision["objetivo"]
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert aviso.startswith("Llamo a Erik Pérez y se lo digo de su parte")
