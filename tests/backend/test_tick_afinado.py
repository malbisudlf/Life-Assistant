"""Lo que se afinó el 2026-12-21 en el tick de Home Assistant: la migración olvidada que se
dice sola, el paso lento con nombre y las rutas que Maps no sabe calcular, preguntadas una vez.
"""
import logging
import threading
import time
from datetime import datetime

import pytest
from fastapi import HTTPException

import main
from conftest import FakeResponse

REPO   = "/contents/supabase/migrations"
TABLA  = "migraciones_aplicadas"
AVISOS = "jarvis_recordatorios"


def _repo(*nombres):
    return FakeResponse([{"name": f"{n}.sql"} for n in nombres] + [{"name": "README.md"}])


def _puestas(*nombres):
    return FakeResponse([{"nombre": n, "aplicada": None} for n in nombres])


class TestMigracionesSinAplicar:
    @pytest.fixture(autouse=True)
    def _entorno(self, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_REPO", "mikel/casa")
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 12, 21, 12, 0, tzinfo=main.LOCAL_TZ))

    def test_la_que_falta_se_avisa_con_su_nombre(self, mock_requests):
        mock_requests.add("GET", REPO, _repo("20261110_recados", "20261130_misiones"))
        mock_requests.add("GET", TABLA, _puestas("20261110_recados"))
        mock_requests.add("POST", AVISOS, FakeResponse([], 201))
        assert main._vigilar_migraciones() == {"migraciones_sin_aplicar": 1, "aviso_migraciones": True}
        aviso = mock_requests.called("POST", AVISOS)[0][2]["json"]
        assert aviso["regla"] == main.REGLA_MIGRACIONES
        assert "20261130_misiones" in aviso["texto"] and "recados" not in aviso["texto"]
        assert len(aviso["texto"]) <= main.RECORDATORIO_MAX_TEXTO

    def test_con_todo_puesto_o_la_de_hoy_calla(self, mock_requests):
        mock_requests.add("GET", REPO, _repo("20261110_recados", "20261221_recien_subida"))
        mock_requests.add("GET", TABLA, _puestas("20261110_recados"))
        assert main._vigilar_migraciones() == {}
        assert not mock_requests.called("POST", AVISOS)

    @pytest.mark.parametrize("repo, tabla", [
        (FakeResponse({}, 403), _puestas("a")),
        (_repo("20261110_recados"), FakeResponse({}, 500)),
    ])
    def test_no_saberlo_no_es_que_falten(self, mock_requests, repo, tabla):
        mock_requests.add("GET", REPO, repo)
        mock_requests.add("GET", TABLA, tabla)
        assert main._vigilar_migraciones() == {}
        assert not mock_requests.called("POST", AVISOS)

    def test_mira_dos_veces_al_dia_y_no_tumba_el_tick(self, mock_requests, monkeypatch):
        mock_requests.add("GET", REPO, _repo())
        mock_requests.add("GET", TABLA, _puestas())
        main._vigilar_migraciones()
        main._vigilar_migraciones()
        assert len(mock_requests.called("GET", REPO)) == 1

        monkeypatch.setattr(main, "_ultima_vigilancia_migraciones", 0.0)
        monkeypatch.setattr(main, "_migraciones_del_repo", lambda: 1 / 0)
        assert main._vigilar_migraciones_seguro() == {}


class TestElPasoLentoTieneNombre:
    def _tick(self, monkeypatch, segundos):
        reloj = [0.0]
        monkeypatch.setattr(main.time, "monotonic", lambda: reloj[0])
        paso = main._CronoTick()

        def _vigilar_algo_seguro():
            reloj[0] += segundos
            return {"algo": 1}

        def _hablar_seguro():
            reloj[0] += 0.5
            return {}
        assert {**paso(_vigilar_algo_seguro), **paso(_hablar_seguro)} == {"algo": 1}
        paso.decir_si_fue_lento()

    def test_el_lento_se_dice(self, monkeypatch, caplog):
        with caplog.at_level(logging.WARNING, logger=main.logger.name):
            self._tick(monkeypatch, 187)
        assert "Tick lento (188 s): vigilar_algo_seguro 187.0 s, hablar_seguro 0.5 s" in caplog.text

    def test_el_normal_no(self, monkeypatch, caplog):
        with caplog.at_level(logging.WARNING, logger=main.logger.name):
            self._tick(monkeypatch, 2)
        assert "Tick lento" not in caplog.text


class TestRutasImposibles:
    @pytest.fixture
    def maps(self, monkeypatch):
        llamadas = []
        monkeypatch.setattr(main, "GOOGLE_MAPS_API_KEY", "k")

        def _salida(peticion, credentials=None):
            llamadas.append(peticion.destination)
            raise HTTPException(status_code=maps_estado[0], detail="No se pudo calcular la ruta")
        maps_estado = [400]
        monkeypatch.setattr(main, "get_departure_time", _salida)
        return llamadas, maps_estado

    def test_lo_que_maps_no_encuentra_se_pregunta_una_vez(self, maps):
        llamadas, _ = maps
        for _ in range(5):
            assert main._hora_salida("Despacho 214", "2026-12-21T16:00:00Z") is None
        assert llamadas == ["Despacho 214"]

    def test_pasadas_las_horas_se_vuelve_a_probar(self, maps):
        llamadas, _ = maps
        main._hora_salida("Despacho 214", "2026-12-21T16:00:00Z")
        main._sin_ruta["despacho 214"] -= main.SIN_RUTA_TTL_S + 1
        main._hora_salida("Despacho 214", "2026-12-21T16:00:00Z")
        assert len(llamadas) == 2

    def test_una_caida_de_maps_si_se_reintenta(self, maps):
        llamadas, estado = maps
        estado[0] = 502
        main._hora_salida("Bilbao", "2026-12-21T16:00:00Z")
        main._hora_salida("Bilbao", "2026-12-21T16:00:00Z")
        assert len(llamadas) == 2

    @pytest.mark.parametrize("sitio", ["https://meet.google.com/abc-defg-hij", "Reunión de Microsoft Teams",
                                       "Microsoft Teams Meeting", "zoom.us/j/123"])
    def test_a_una_reunion_en_linea_no_se_va(self, maps, sitio):
        assert main._hora_salida(sitio, "2026-12-21T16:00:00Z") is None
        assert maps[0] == []

    @pytest.mark.parametrize("sitio", ["Calle Zoom 3", "Teamsport, Getxo", "Meeting Point Café"])
    def test_un_sitio_de_verdad_si_se_pregunta(self, maps, sitio):
        main._hora_salida(sitio, "2026-12-21T16:00:00Z")
        assert maps[0] == [sitio]


class TestElCorreoNoParaElTick:
    @pytest.fixture(autouse=True)
    def _buzon(self, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: True)

    def _esperar_libre(self):
        assert main._correo_en_curso.acquire(timeout=5)
        main._correo_en_curso.release()

    def test_el_tick_no_espera_a_qwen_ni_lanza_dos_a_la_vez(self, monkeypatch):
        seguir, veces = threading.Event(), []

        def _lento():
            veces.append(1)
            seguir.wait(5)
        monkeypatch.setattr(main, "_revisar_correo", _lento)
        inicio = time.monotonic()
        assert main._revisar_correo_aparte() == 0
        assert main._revisar_correo_aparte() == 0
        assert time.monotonic() - inicio < 2
        seguir.set()
        self._esperar_libre()
        assert len(veces) == 1

    def test_si_revienta_queda_libre_para_la_siguiente(self, monkeypatch):
        monkeypatch.setattr(main, "_revisar_correo", lambda: 1 / 0)
        main._revisar_correo_aparte()
        self._esperar_libre()

    def test_fuera_de_su_turno_no_abre_hilo(self, monkeypatch):
        monkeypatch.setattr(main, "_ultima_revision_correo", time.time())
        monkeypatch.setattr(main, "_revisar_correo", lambda: pytest.fail("no tocaba"))
        assert main._revisar_correo_aparte() == 0
        assert not main._correo_en_curso.locked()

    def test_es_la_que_corre_en_el_tick(self):
        assert "_revisar_correo_aparte" in dict(main._REGLAS)["correo"].__code__.co_names
