"""El amanecer (2026-12-18): la alarma de Jarvis es la principal.

«Despiértame a las 8» quiere decir que a las 8 suena la música. Así que el aviso al móvil
sale dos minutos antes, el cuarto clarea poco a poco hasta la hora (un script de HA), la
música entra 30 s antes, y la primera escalada cae a las 8 en punto. Decir que estás
despierto antes de tiempo para el amanecer.
"""
from datetime import datetime, timedelta, timezone

import pytest

import main
from conftest import FakeResponse

RID = "11111111-1111-1111-1111-111111111111"


def _fila(segundos_hasta=90, estado="armada", avisado_at=None):
    ahora = datetime.now(timezone.utc)
    return {"id": RID, "cuando": (ahora + timedelta(seconds=segundos_hasta)).isoformat(),
            "etiqueta": "Clase", "estado": estado, "intentos": 0, "repetir": None,
            "avisado_at": avisado_at, "escalado_at": None}


@pytest.fixture(autouse=True)
def _base(monkeypatch):
    monkeypatch.setattr(main, "ALARMA_ANTELACION_MIN", 2)
    monkeypatch.setattr(main, "ALARMA_ESPERA_MIN", 2)
    monkeypatch.setattr(main, "_senal_despertar_segura", lambda etiqueta: {"ok": True})
    monkeypatch.setattr(main, "presencia_vigente", lambda: {"en_casa": True})


@pytest.fixture
def canal_movil(monkeypatch):
    monkeypatch.setattr(main, "AVISOS_MOVIL", True)
    main._ultimo_sondeo_avisos = main.time.time()
    return main._avisos_movil


@pytest.fixture
def ha(monkeypatch):
    """HA en directo con el script del amanecer; lo que se le mande queda apuntado."""
    llamadas = []
    monkeypatch.setattr(main, "ALARMA_AMANECER", "script.la_amanecer")
    monkeypatch.setattr(main, "_ha_directo", lambda: True)

    def _llamar(servicio, entidad, datos):
        llamadas.append((servicio, entidad, datos))
        return main._HA_HECHA, None, "HTTP 200"
    monkeypatch.setattr(main, "_ha_llamar_servicio", _llamar)
    return llamadas


def _reserva(apuntadas):
    def _patch(url, **kw):
        apuntadas.append(kw.get("json") or {})
        return FakeResponse([{"id": RID}])
    return _patch


class TestElAvisoSeAdelanta:
    def test_a_falta_de_90_segundos_avisa_y_amanece(self, mock_requests, canal_movil, ha):
        cambios = []
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(90)]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva(cambios))
        main._correr_alarmas()

        assert len(canal_movil) == 1
        assert "suena la música si no confirmas" in canal_movil[0]["texto"]
        # La primera escalada cae a la hora: avisado_at = hora - espera
        cuando = datetime.fromisoformat(_fila(90)["cuando"])
        avisado = datetime.fromisoformat(cambios[0]["avisado_at"])
        assert abs((avisado - (cuando - timedelta(minutes=2))).total_seconds()) < 2

        servicio, entidad, datos = ha[0]
        assert (servicio, entidad) == ("script.turn_on", "script.la_amanecer")
        assert 85 <= datos["variables"]["segundos"] <= 90
        assert datos["variables"]["musica_antes"] == main.ALARMA_MUSICA_ANTES_SEG
        assert datos["variables"]["volumen"] == main.ALARMA_VOLUMEN
        # Y el tick vuelve a mirar justo a la hora de la alarma, para escalar entonces
        assert abs(main._alarma_siguiente - cuando.timestamp()) < 2

    def test_a_falta_de_tres_minutos_todavia_no(self, mock_requests, canal_movil, ha):
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(180)]))
        main._correr_alarmas()
        assert canal_movil == [] and ha == []
        assert mock_requests.called("PATCH", "/rest/v1/alarmas") == []
        cuando = datetime.fromisoformat(_fila(180)["cuando"])
        assert abs(main._alarma_siguiente - (cuando - timedelta(minutes=2)).timestamp()) < 2

    def test_la_escalada_cae_a_la_hora(self, mock_requests, canal_movil, ha):
        # Avisada a las 7:58 (avisado_at = 7:58:00): a las 8:00:05 escala.
        ahora = datetime.now(timezone.utc)
        fila = _fila(-5, estado="avisada",
                     avisado_at=(ahora - timedelta(minutes=2, seconds=5)).isoformat())
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([fila]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva([]))
        assert main._correr_alarmas()["escalar"] == 1

    def test_sin_antelacion_es_lo_de_antes(self, mock_requests, canal_movil, ha, monkeypatch):
        monkeypatch.setattr(main, "ALARMA_ANTELACION_MIN", 0)
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(90)]))
        main._correr_alarmas()
        assert canal_movil == [] and ha == []

    def test_vencida_sin_amanecer(self, mock_requests, canal_movil, ha):
        # Una alarma que se avisa ya pasada su hora (el backend estaba caído) no amanece:
        # no hay nada que preparar, hay que despertar.
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(-30)]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva([]))
        main._correr_alarmas()
        assert len(canal_movil) == 1 and ha == []
        assert "en 2 minutos te despierta" in canal_movil[0]["texto"]


class TestElRelojDelTick:
    def test_una_alarma_recien_puesta_despierta_al_tick_antes_de_su_hora(self, monkeypatch):
        # La prueba del 2026-12-18: puesta para dentro de 4 minutos, el tick dormía hasta
        # su hora y sonaba sin aviso previo ni amanecer.
        monkeypatch.setattr(main, "_alarma_siguiente", main.time.time() + 86400)
        cuando = datetime.now(timezone.utc) + timedelta(minutes=4)
        main._alarma_marcar_pendiente(cuando)
        assert abs(main._alarma_siguiente - (cuando - timedelta(minutes=2)).timestamp()) < 1


class TestElAmanecer:
    def test_fuera_de_casa_no_amanece(self, mock_requests, canal_movil, ha, monkeypatch):
        monkeypatch.setattr(main, "presencia_vigente", lambda: {"en_casa": False, "zona": "calle"})
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(90)]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva([]))
        main._correr_alarmas()
        assert len(canal_movil) == 1, "el aviso al móvil sale igual"
        assert ha == []

    def test_sin_script_o_sin_ha_directo_suena_igual(self, mock_requests, canal_movil, ha, monkeypatch):
        monkeypatch.setattr(main, "_ha_directo", lambda: False)
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(90)]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva([]))
        main._correr_alarmas()
        assert len(canal_movil) == 1 and ha == []

    def test_si_ha_falla_la_alarma_sigue(self, mock_requests, canal_movil, monkeypatch):
        monkeypatch.setattr(main, "ALARMA_AMANECER", "script.la_amanecer")
        monkeypatch.setattr(main, "_ha_directo", lambda: True)

        def _rompe(*a):
            raise RuntimeError("HA en llamas")
        monkeypatch.setattr(main, "_ha_llamar_servicio", _rompe)
        mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse([_fila(90)]))
        mock_requests.add("PATCH", "/rest/v1/alarmas", _reserva([]))
        main._correr_alarmas()
        assert len(canal_movil) == 1

    def test_estoy_despierto_para_el_amanecer(self, ha):
        main._alarma_callar()
        assert ("script.turn_off", "script.la_amanecer", {}) in ha

    def test_un_script_que_no_es_script_no_se_llama(self, ha, monkeypatch):
        monkeypatch.setattr(main, "ALARMA_AMANECER", "light.cuarto")
        main._alarma_callar()
        main._alarma_amanecer(_fila(90), datetime.now(timezone.utc))
        assert ha == []
