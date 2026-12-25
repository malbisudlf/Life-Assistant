"""El mundo falso del simulador contesta como el backend (`telefono/simulador/formas.json`).

Un mes de noches simuladas se juzgó con un `clima` que no decía si llovía y un
`jellyfin_seguir` con claves inventadas: los roces eran de la mentira, no de Jarvis. Aquí se
comprueba que cada ejemplo solo lleva claves que la herramienta de verdad devuelve; si una
cambia de forma, esto falla y se corrige el ejemplo.
"""
import json
from datetime import datetime, timedelta
from pathlib import Path

import pytest

import main
from conftest import FakeResponse

FORMAS = json.loads((Path(__file__).parents[2] / "telefono/simulador/formas.json").read_text(encoding="utf-8"))
AHORA = datetime(2026, 11, 18, 9, 30, tzinfo=main.LOCAL_TZ)


def _clima(m, red):
    m.setattr(main, "coords_presencia", lambda: None)
    red.add("GET", "open-meteo", FakeResponse({
        "current": {"temperature_2m": 11, "weather_code": 3, "apparent_temperature": 9, "precipitation": 0},
        "daily": {"weather_code": [61], "temperature_2m_max": [13], "temperature_2m_min": [8]},
        "hourly": {"time": ["2026-11-18T17:00"], "precipitation_probability": [70]}}))


def _resumen(m, red):
    m.setattr(main, "_leer_brief_ajustes", lambda: {"activo": True, "pausado_hasta": None})
    red.add("GET", "brief_envios", FakeResponse([{"enviado_at": "2026-11-18T07:12:00+00:00"}]))


def _jellyfin(m, red):
    def capitulo(n):
        return {"Id": str(n) * 32, "Type": "Episode", "Name": "Piloto", "SeriesName": "La isla",
                "ParentIndexNumber": 1, "IndexNumber": n, "RunTimeTicks": 28_800_000_000,
                "UserData": {"PlaybackPositionTicks": 12_000_000_000}}
    m.setattr(main, "_jellyfin", lambda metodo, ruta, params=None:
              {"Items": [capitulo(1 if "Resume" in ruta else 2)]})


def _trafico(m, red):
    m.setattr(main, "GOOGLE_MAPS_API_KEY", "clave")
    m.setattr(main, "_origen_actual", lambda: ("0,0", "donde estás"))
    m.setattr(main, "_trafico_sitio", lambda sitio: ("1,1", "la uni"))
    red.add("GET", "maps.googleapis.com", FakeResponse({"status": "OK", "routes": [{"summary": "A-8", "legs": [{
        "duration": {"value": 1080}, "duration_in_traffic": {"value": 1440}, "distance": {"value": 14200}}]}]}))


def _parking(m, red):
    main._parking_deusto_cache.clear()
    m.setattr(main, "_parking_deusto_cifra", lambda html, panel: 38)
    m.setattr(main, "_parking_luego", lambda *a: {})
    red.add("GET", main.PARKING_DEUSTO_URL, FakeResponse({}))


def _moodle(m, red):
    entrega = main._moodle_entrega({"id": 101, "timesort": 1_800_000_000, "activityname": "Práctica 4"})
    m.setattr(main, "_moodle_entregas", lambda: ([entrega], True))


def _cumples(m, red):
    m.setattr(main, "CUMPLES", True)
    m.setattr(main, "get_valid_token", lambda: "t")
    m.setattr(main, "_cumples_contactos", lambda t: [("Iker", 11, 20, 2005)])
    m.setattr(main, "_cumples_calendario", lambda t, desde, hasta: [])


def _huecos(m, red):
    m.setattr(main, "_hora_habitual_dormir", lambda: None)
    m.setattr(main, "_j_ocupados", lambda dias: {"ok": True, "todo_el_dia": [], "avisos": [], "ocupados": [
        {"titulo": "Clase", "ini": AHORA + timedelta(hours=2), "fin": AHORA + timedelta(hours=4)}]})


def _chats(m, red):
    m.setattr(main, "_wa_buscar_chats", lambda texto, limite: (
        [{"chat": "34600000000@s.whatsapp.net", "nombre": "Ane", "en_agenda": True}], True))


def _agenda(m, red):
    hoy = datetime.now(main.LOCAL_TZ).replace(hour=17, minute=30)
    m.setattr(main, "get_events", lambda credentials=None: {"events": [
        {"id": "ev-1", "title": "Dentista", "start": hoy.isoformat(), "end": hoy.isoformat()}]})
    m.setattr(main, "get_class_events", lambda credentials=None: {"events": []})
    m.setattr(main, "_ausencias_vivas", lambda: [])


MONTAR = {"clima": _clima, "estado_resumen_diario": _resumen, "jellyfin_seguir": _jellyfin,
          "trafico": _trafico, "parking_deusto": _parking, "moodle_entregas": _moodle,
          "cumpleanos": _cumples, "huecos_libres": _huecos, "whatsapp_chats": _chats, "agenda": _agenda}


def _sobran(ejemplo, real, donde="") -> list:
    """Las claves del ejemplo que la respuesta de verdad no tiene, por dentro también."""
    if isinstance(ejemplo, dict):
        if not isinstance(real, dict):
            return [donde]
        return [x for k, v in ejemplo.items()
                for x in (_sobran(v, real[k], f"{donde}.{k}") if k in real else [f"{donde}.{k}"])]
    if isinstance(ejemplo, list) and ejemplo:
        return _sobran(ejemplo[0], real[0], f"{donde}[]") if real else [f"{donde}[] vacía"]
    return []


@pytest.mark.parametrize("nombre", sorted(FORMAS))
def test_el_ejemplo_solo_lleva_lo_que_devuelve_la_herramienta(monkeypatch, mock_requests, nombre):
    if nombre != "agenda":      # la agenda mira el reloj de verdad
        monkeypatch.setattr(main, "_ahora_local", lambda: AHORA)
    MONTAR[nombre](monkeypatch, mock_requests)
    args = {"trafico": {"destino": "uni"}}.get(nombre, {})
    real = main._JARVIS_HERRAMIENTAS[nombre]["fn"](**args)
    assert _sobran(FORMAS[nombre]["ejemplo"], real) == []
    assert set(FORMAS[nombre]["claves"]) <= set(real) & set(FORMAS[nombre]["ejemplo"])
