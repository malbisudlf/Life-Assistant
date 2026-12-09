"""La llamada de los lunes y los jueves con lo fuera de lo común del calendario.

Lo que se protege: que lo de siempre (clases, NTT, el deporte propio) no se cuente y los
entrenos que das a otros sí; que sin nada raro no suene; una sola vez al día; que una
llamada que no sonó devuelva la reserva; y que los títulos lleguen como dato.
"""
from datetime import datetime, date

import pytest

import main
from conftest import FakeResponse

JUEVES = datetime(2026, 12, 10, 11, 0, tzinfo=main.LOCAL_TZ)


def _ev(titulo, inicio, fin=None, **extra):
    return {"id": titulo, "title": titulo, "start": inicio, "end": fin or inicio, **extra}


AGENDA = [
    _ev("Piscina", "2026-12-10T07:00:00Z", "2026-12-10T08:00:00Z"),
    _ev("Brindis", "2026-12-11T12:00:00Z", "2026-12-11T13:00:00Z"),
    _ev("Pádel", "2026-12-11T09:00:00Z", "2026-12-11T11:00:00Z"),
    _ev("NTT Data", "2026-12-11T07:30:00Z", "2026-12-11T13:00:00Z"),
    _ev("Comida NTT", "2026-12-12T13:00:00Z", "2026-12-12T14:00:00Z"),
    _ev("Entrenamiento gente (Ane)", "2026-12-12T08:00:00Z", "2026-12-12T09:00:00Z"),
    _ev("Gimnasio", "2026-12-12T17:00:00Z", "2026-12-12T18:00:00Z"),
    _ev("Inteligencia Artificial", "2026-12-14T08:00:00Z", "2026-12-14T10:00:00Z",
        tipo="clase"),
    # Después del lunes: es de la llamada siguiente.
    _ev("Examen Visión", "2026-12-17T07:30:00Z", "2026-12-17T08:30:00Z"),
]


@pytest.fixture
def telefono(monkeypatch):
    monkeypatch.setattr(main, "AGENDA_RARA", True)
    monkeypatch.setattr(main, "AGENDA_RARA_DIAS", (0, 3))
    monkeypatch.setattr(main, "TELEFONO_URL", "http://centralita.test:3000")
    monkeypatch.setattr(main, "TELEFONO_EXTENSION", "100")
    monkeypatch.setattr(main, "_ahora_local", lambda: JUEVES)
    monkeypatch.setattr(main, "_telefono_puede_sonar", lambda ahora: (True, "despierto"))
    monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": AGENDA})
    monkeypatch.setattr(main, "_agenda_rara_estado", {"hecho": "", "intento": 0.0})
    hechas = []
    monkeypatch.setattr(main, "_llamar_telefono",
                        lambda texto, rid="", contexto="": hechas.append(
                            {"texto": texto, "rid": rid, "contexto": contexto}) or True)
    return hechas


class TestQueCuenta:
    @pytest.mark.parametrize("titulo", ["Piscina", "Pádel", "NTT", "NTT Data", "Gimnasio",
                                        "Entrenamiento", "Entreno pierna", "Partido de pádel"])
    def test_lo_de_siempre_no(self, titulo):
        assert main._agenda_rutinaria({"title": titulo})

    @pytest.mark.parametrize("titulo", ["Entrenamiento gente (Ane)", "Entreno (Erik)",
                                        "Comida NTT", "Brindis", "Examen Visión",
                                        "Cumpleaños de Ane"])
    def test_lo_raro_si(self, titulo):
        assert not main._agenda_rutinaria({"title": titulo})

    def test_las_clases_nunca(self):
        assert main._agenda_rutinaria({"title": "Seminario de ética", "tipo": "clase"})


class TestHastaCuando:
    def test_el_jueves_cubre_hasta_el_lunes_y_el_lunes_hasta_el_jueves(self, monkeypatch):
        monkeypatch.setattr(main, "AGENDA_RARA_DIAS", (0, 3))
        assert main._agenda_rara_hasta(date(2026, 12, 10)) == date(2026, 12, 14)
        assert main._agenda_rara_hasta(date(2026, 12, 14)) == date(2026, 12, 17)


class TestLlamada:
    def test_llama_con_lo_raro_y_solo_eso(self, mock_requests, telefono):
        assert main._agenda_rara_si_toca() == {"agenda_rara": 3}
        texto = telefono[0]["texto"]
        assert texto.startswith("Mikel, soy Jarvis.")
        assert "hasta el lunes" in texto
        assert "mañana a las 13:00, Brindis" in texto
        assert "el sábado 12 a las 9:00, Entrenamiento gente (Ane)" in texto
        assert "Comida NTT" in texto
        for fuera in ("Piscina", "Pádel", "NTT Data", "Gimnasio", "Inteligencia", "Visión"):
            assert fuera not in texto
        reserva = mock_requests.called("POST", "avisos_llamadas")[0][2]["json"]
        assert reserva["regla"] == "agenda_rara"

    def test_los_titulos_van_como_dato(self, mock_requests, telefono):
        main._agenda_rara_si_toca()
        contexto = telefono[0]["contexto"]
        assert "no una avería" in contexto
        assert "<<<AGENDA_FUERA_DE_LO_COMUN" in contexto and "Brindis" in contexto

    def test_sin_nada_raro_no_suena(self, mock_requests, telefono, monkeypatch):
        monkeypatch.setattr(main, "get_events",
                            lambda credentials=None: {"events": AGENDA[:1]})
        assert main._agenda_rara_si_toca() == {"agenda_rara": 0}
        assert telefono == [] and mock_requests.called("POST", "avisos_llamadas") == []
        # Y no vuelve a mirar en el resto del día.
        monkeypatch.setattr(main, "_agenda_rara_estado",
                            {**main._agenda_rara_estado, "intento": 0.0})
        assert main._agenda_rara_si_toca() == {}

    def test_otro_dia_de_la_semana_no(self, mock_requests, telefono, monkeypatch):
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 12, 9, 11, 0, tzinfo=main.LOCAL_TZ))
        assert main._agenda_rara_si_toca() == {}
        assert telefono == []

    @pytest.mark.parametrize("hora", [9, 22])
    def test_ni_antes_de_la_hora_ni_pasado_el_silencio(self, mock_requests, telefono,
                                                       monkeypatch, hora):
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 12, 10, hora, 30, tzinfo=main.LOCAL_TZ))
        assert main._agenda_rara_si_toca() == {}

    def test_dormido_o_en_clase_ni_lee_el_calendario(self, mock_requests, telefono,
                                                     monkeypatch):
        monkeypatch.setattr(main, "_telefono_puede_sonar", lambda ahora: (False, "clase"))
        monkeypatch.setattr(main, "get_events",
                            lambda credentials=None: pytest.fail("no debía leerlo"))
        assert main._agenda_rara_si_toca() == {}

    def test_una_vez_al_dia(self, mock_requests, telefono, monkeypatch):
        assert main._agenda_rara_si_toca()
        monkeypatch.setattr(main, "_agenda_rara_estado",
                            {**main._agenda_rara_estado, "intento": 0.0})
        assert main._agenda_rara_si_toca() == {}
        assert len(telefono) == 1

    def test_otra_instancia_ya_llamo(self, mock_requests, telefono):
        mock_requests.add("POST", "avisos_llamadas", FakeResponse({}, 409))
        assert main._agenda_rara_si_toca() == {}
        assert telefono == []

    def test_si_no_suena_devuelve_la_reserva_y_reintenta_mas_tarde(
            self, mock_requests, telefono, monkeypatch):
        monkeypatch.setattr(main, "_llamar_telefono", lambda *a, **k: False)
        assert main._agenda_rara_si_toca() == {}
        assert len(mock_requests.called("DELETE", "avisos_llamadas")) == 1
        assert main._agenda_rara_estado["hecho"] == ""
        # El tick de cinco minutos después no lo intenta: espera AGENDA_RARA_REINTENTO_MIN.
        monkeypatch.setattr(main, "get_events",
                            lambda credentials=None: pytest.fail("demasiado pronto"))
        assert main._agenda_rara_si_toca() == {}

    def test_sin_calendario_no_llama(self, mock_requests, telefono, monkeypatch):
        monkeypatch.setattr(main, "get_events",
                            lambda credentials=None: {"error": "No autenticado"})
        assert main._agenda_rara_si_toca() == {}
        assert telefono == []

    def test_un_fallo_no_tumba_el_tick(self, telefono, monkeypatch):
        def _revienta(credentials=None):
            raise RuntimeError("Graph")
        monkeypatch.setattr(main, "get_events", _revienta)
        assert main._agenda_rara_seguro() == {}
