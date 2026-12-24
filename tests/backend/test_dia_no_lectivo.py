"""Un «Día no lectivo» del calendario de clases no cuenta como estar en el aula."""
from datetime import datetime

import pytest

import ausencias as au
import main
from conftest import FakeResponse


class TestQueEsCadaCosa:
    @pytest.mark.parametrize("t", ["Día no lectivo -", "Día festivo -", "Vacaciones de Navidad", "Sin clase"])
    def test_no_son_clases(self, t):
        assert au.dia_sin_clase(t)

    @pytest.mark.parametrize("t", ["Física", "Festivales y eventos", "Examen en día festivo"])
    def test_si_lo_son(self, t):
        assert not au.dia_sin_clase(t)


class TestDiaNoLectivo:
    """23 y 24 de diciembre de 2026: «Día no lectivo» de 8 a 19 en el calendario de clases."""

    def _clases(self, mock_requests, titulo, allday=False):
        mock_requests.add("GET", "/me/calendars/", FakeResponse({"value": [{
            "id": "1", "subject": titulo, "isAllDay": allday, "location": {},
            "start": {"dateTime": "2026-12-14T07:00:00", "timeZone": "UTC"},
            "end": {"dateTime": "2026-12-14T18:00:00", "timeZone": "UTC"}}]}))

    @pytest.fixture(autouse=True)
    def _graph(self, monkeypatch):
        monkeypatch.setattr(main, "get_valid_token", lambda: "t")
        monkeypatch.setattr(main, "_id_calendario_clases", lambda h: ("cal", None, False))
        ahora = datetime(2026, 12, 14, 12, 0, tzinfo=main.LOCAL_TZ)
        monkeypatch.setattr(main, "_ahora_local", lambda: ahora)

    def test_no_es_estar_en_clase(self, mock_requests):
        self._clases(mock_requests, "Día no lectivo -")
        ev = main.get_class_events(credentials=None)["events"][0]
        assert ev["isAllDay"] is True
        assert (ev["start"], ev["end"]) == ("2026-12-14T00:00:00Z", "2026-12-15T00:00:00Z")
        assert main._en_clase() is None

    def test_una_clase_de_verdad_si(self, mock_requests):
        self._clases(mock_requests, "Física")
        assert main._en_clase()["titulo"] == "Física"
