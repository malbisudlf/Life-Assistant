"""La herramienta `clima` (2026-12-24): hoy y los próximos días, con a qué horas llueve.

Lo que se protege: que «¿llueve luego?» y «¿y mañana?» se contesten sin mandar a nadie a
buscarlo en internet, y que un fallo del servicio se diga en vez de sonar a buen tiempo.
"""
from datetime import datetime

import pytest

import main
from conftest import FakeResponse


@pytest.fixture
def cielo(monkeypatch, mock_requests):
    # Un miércoles a las 15:20.
    monkeypatch.setattr(main, "_ahora_local", lambda: datetime(2026, 11, 18, 15, 20, tzinfo=main.LOCAL_TZ))
    monkeypatch.setattr(main, "coords_presencia", lambda: None)
    lluvia = {h: 5 for h in range(24)}

    def tiempo(url, params=None, **kw):
        dia = params["start_date"]
        return FakeResponse({
            "current": {"temperature_2m": 11.6, "weather_code": 3, "apparent_temperature": 9.8,
                        "wind_speed_10m": 12, "precipitation": 0},
            "daily": {"weather_code": [61], "temperature_2m_max": [13.4], "temperature_2m_min": [7.6],
                      "wind_speed_10m_max": [55.2]},
            "hourly": {"time": [f"{dia}T{h:02d}:00" for h in range(24)],
                       "precipitation_probability": [lluvia[h] for h in range(24)]}})
    mock_requests.add("GET", "open-meteo", tiempo)
    mock_requests.lluvia = lluvia
    return mock_requests


def test_hoy_dice_a_que_horas_llueve_de_aqui_en_adelante(cielo):
    cielo.lluvia.update({9: 90, 17: 60, 18: 72})
    r = main._j_clima()
    assert r["lluvia"] == "lluvia probable de 17 a 19 h (hasta un 72 %), de aquí a la noche"
    assert r["ahora"] == {"grados": 12, "cielo": "nublado", "lloviendo": False, "sensacion": 10}
    assert (r["max"], r["min"], r["cielo"], r["viento_kmh"]) == (13, 8, "lluvia", 55)


def test_sin_lluvia_se_dice_que_no(cielo):
    assert main._j_clima("hoy")["lluvia"].startswith("no se espera lluvia (como mucho, un 5 %)")


@pytest.mark.parametrize("dicho, fecha", [
    ("mañana", "2026-11-19"), ("pasado mañana", "2026-11-20"), ("el domingo", "2026-11-22"),
    ("Sábado", "2026-11-21"), ("2026-11-24", "2026-11-24"), ("miércoles", "2026-11-18")])
def test_otro_dia(cielo, dicho, fecha):
    cielo.lluvia.update({h: 80 for h in range(24)})
    r = main._j_clima(dicho)
    assert cielo.called("GET", "open-meteo")[0][2]["params"]["start_date"] == fecha
    assert fecha in r["dia"] and "casi todo el rato" in r["lluvia"]
    assert ("ahora" in r) == (fecha == "2026-11-18")


@pytest.mark.parametrize("dicho", ["2026-11-25", "2026-11-17", "en Navidad"])
def test_lo_que_no_llega_la_prevision(cielo, dicho):
    r = main._j_clima(dicho)
    assert r["ok"] is False and "7 días" in r["motivo"] and not cielo.called("GET", "open-meteo")


@pytest.mark.parametrize("respuesta", [FakeResponse({}, 502), FakeResponse({"raro": 1})])
def test_si_el_servicio_falla_se_dice(monkeypatch, mock_requests, respuesta):
    monkeypatch.setattr(main, "coords_presencia", lambda: None)
    mock_requests.add("GET", "open-meteo", respuesta)
    assert main._j_clima() == {"ok": False, "motivo": "El servicio del tiempo no contesta ahora mismo."}


def test_trae_la_frase_para_decirla_sin_otra_vuelta(cielo):
    assert "frase" not in main._j_clima("mañana")   # el cielo dice lluvia y las horas que no
    cielo.lluvia.update({17: 60, 18: 72})
    r = main.llamada_plus.atajo_poner("clima", {"es_todo": True}, main._j_clima())
    assert r["atajo"]["decir"] == ("Señor, ahora 12 grados y nublado; hoy, entre 8 y 13, con lluvia probable "
                                   "de 17 a 19 horas y viento fuerte.")
    assert main._j_clima("mañana")["frase"].startswith("Mañana, lluvia, entre 8 y 13 grados, con lluvia probable")


def test_varios_ratos_de_lluvia(cielo):
    assert main._lluvia_txt([(16, 50), (17, 10), (18, 10), (19, 45), (20, 40), (21, 0), (22, 0), (23, 0)]) == \
        "lluvia probable de 16 a 17 h y de 19 a 21 h (hasta un 50 %)"
    assert main._lluvia_txt([]) == ""
