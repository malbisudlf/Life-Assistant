"""La ubicación, pedida al móvil cuando hace falta (2026-12-22).

Lo que se protege: que un dato viejo no se cuente como de ahora (HA repite cada quince
minutos lo último que sabe), que al móvil se le pida solo si hace falta y no a ráfagas, y
que si no contesta (un túnel, iOS) se siga con lo último diciendo de cuándo es.
"""
from datetime import datetime, timedelta, timezone

import pytest

import main
from conftest import FakeResponse

MOVIL = "/api/states/device_tracker.movil"
PEDIR = "/api/services/notify/mobile_app_movil"


def _estado(minutos, zona="not_home", lat=43.1, lon=-2.1, **attrs):
    visto = (datetime.now(timezone.utc) - timedelta(minutes=minutos)).isoformat()
    return {"state": zona, "last_updated": visto, "last_reported": visto,
            "attributes": {"latitude": lat, "longitude": lon, "gps_accuracy": 20, **attrs}}


@pytest.fixture
def movil(monkeypatch, mock_requests):
    """Un iPhone que informó hace 40 min desde un sitio y contesta (o no) desde otro."""
    monkeypatch.setattr(main, "HA_URL", "http://ha.test:8123")
    monkeypatch.setattr(main, "HA_TOKEN", "ha-token")
    monkeypatch.setattr(main, "GARAJE_MOVIL", "device_tracker.movil")
    monkeypatch.setattr(main, "GARAJE_PEDIR_UBICACION", "notify.mobile_app_movil")
    monkeypatch.setattr(main, "UBICACION_ESPERA_S", 0.05)
    monkeypatch.setattr(main, "UBICACION_SONDEO_S", 0.01)
    m = {"estado": _estado(40), "contesta": None}

    def _pedir(url, **kw):
        if m["contesta"]:
            m["estado"] = m["contesta"]
        return FakeResponse({})

    mock_requests.add("GET", MOVIL, lambda url, **kw: FakeResponse(m["estado"]))
    mock_requests.add("POST", PEDIR, _pedir)
    m["pedidas"] = lambda: mock_requests.called("POST", PEDIR)
    return m


def test_con_un_dato_fresco_no_se_molesta_al_movil(movil):
    movil["estado"] = _estado(1, zona="home")
    r = main._j_donde_estoy()
    assert r["en_casa"] is True and r["al_momento"] is True and not movil["pedidas"]()


def test_con_un_dato_viejo_se_pide_y_se_usa_el_nuevo(movil):
    movil["contesta"] = _estado(0, zona="Gimnasio", lat=43.5)
    r = main._j_donde_estoy()
    assert (r["zona"], r["hace_minutos"], r["al_momento"]) == ("Gimnasio", 0, True)
    (_, _, kw), = movil["pedidas"]()
    assert kw["json"] == {"message": "request_location_update"}
    assert "43.5" not in str(r), "las coordenadas no salen"


def test_si_el_movil_no_contesta_se_dice_de_cuando_es(movil):
    """El túnel: lo último que se sabe, con su edad de verdad."""
    r = main._j_donde_estoy()
    assert r["al_momento"] is False and r["hace_minutos"] == 40


def test_dos_preguntas_seguidas_son_una_peticion(movil):
    main._j_donde_estoy()
    main._j_donde_estoy()
    assert len(movil["pedidas"]()) == 1


def test_si_ha_no_acepta_la_peticion_no_se_espera(movil, monkeypatch, mock_requests):
    mock_requests.routes[:] = [x for x in mock_requests.routes if PEDIR not in x[1]]
    mock_requests.add("POST", PEDIR, FakeResponse({}, 500))
    monkeypatch.setattr(main.time, "sleep", lambda s: pytest.fail("no había nada que esperar"))
    assert main.ubicacion_al_momento()["al_momento"] is False


def test_sin_el_movil_configurado_queda_la_presencia_de_siempre(movil, monkeypatch):
    monkeypatch.setattr(main, "GARAJE_MOVIL", "")
    monkeypatch.setattr(main, "_presencia_panel", lambda: {"conocida": False})
    assert main._j_donde_estoy() == {"conocida": False}


class TestTrafico:
    @pytest.fixture(autouse=True)
    def _google(self, monkeypatch):
        self.origenes = []
        monkeypatch.setattr(main, "coords_presencia", lambda: (40.0, -3.0))
        monkeypatch.setattr(main, "_trafico_rutas", lambda de, a, espera=8.0: self.origenes.append(de) or [
            {"via": "AP-8", "minutos": 20, "normal_min": 20, "retraso_min": 0, "km": 20.0}])

    def test_sale_de_donde_dice_el_movil_ahora(self, movil):
        movil["contesta"] = _estado(0, lat=43.5, lon=-2.5)
        r = main._j_trafico("Villa")
        assert self.origenes == ["43.5,-2.5"] and r["desde"] == "donde estás"
        assert "no me ha contestado" not in r["frase"]

    def test_con_el_origen_viejo_lo_dice(self, movil):
        r = main._j_trafico("Villa")
        assert self.origenes == ["43.1,-2.1"]
        assert "donde estabas hace 40 minutos" in r["frase"]
        movil["estado"] = _estado(180)
        assert "hace 3 horas" in main._j_trafico("Villa")["frase"]

    def test_el_panel_que_se_refresca_no_le_pregunta_al_movil(self, movil):
        main._j_trafico("Villa", preguntar=False)
        assert self.origenes == ["40.0,-3.0"] and not movil["pedidas"]()


class TestGaraje:
    @pytest.fixture(autouse=True)
    def _puerta(self, movil, monkeypatch, mock_requests):
        monkeypatch.setattr(main, "GARAJE_SCRIPT", "script.abrir_garaje")
        monkeypatch.setattr(main, "GARAJE_SENSOR", "binary_sensor.puerta_garaje")
        mock_requests.add("GET", "/api/states/zone.home", FakeResponse(
            {"state": "1", "attributes": {"latitude": 43.0, "longitude": -2.0}}))
        mock_requests.add("GET", "/api/states/binary_sensor.puerta_garaje", FakeResponse({"state": "off"}))

    def test_recien_llegado_no_tiene_que_repetirlo(self, movil):
        movil["contesta"] = _estado(0, zona="home", lat=43.0, lon=-2.0)
        assert main._garaje_previo("abrir")["ok"] is True

    def test_si_contesta_desde_lejos_sigue_sin_abrir(self, movil):
        movil["contesta"] = _estado(0, lat=43.5)
        assert "km de casa" in main._garaje_previo("abrir")["error"]

    def test_si_no_contesta_no_abre(self, movil):
        assert "40 minutos" in main._garaje_previo("abrir")["error"]
