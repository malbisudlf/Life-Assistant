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
