"""«No voy a clase», y la alarma de un solo día (2026-12-24).

Lo que se protege: que un «Día no lectivo» no cuente como estar en el aula; que lo que ha dicho
que no hace deje de callarle los avisos y de ocupar su agenda; que un examen o una entrega no
se pierdan por eso; que «mañana sí voy» funcione dentro de una pausa; y que quitar UNA alarma
UN día no se lleve ni las otras ni las demás semanas.
"""
from datetime import date, datetime, timedelta, timezone

import pytest

import ausencias as au
import main
from conftest import FakeResponse

LUNES = date(2026, 12, 14)


def _ev(titulo, dia, h=10, dur=2, **k):
    ini = datetime(dia.year, dia.month, dia.day, h, tzinfo=main.LOCAL_TZ)
    return {"id": f"{titulo}-{dia}", "title": titulo, "start": ini.astimezone(timezone.utc).isoformat(),
            "end": (ini + timedelta(hours=dur)).astimezone(timezone.utc).isoformat(), "isAllDay": False, **k}


# ── La lógica pura ────────────────────────────────────────────────────────────

class TestQueEsCadaCosa:
    @pytest.mark.parametrize("t", ["Día no lectivo -", "Día festivo -", "Vacaciones de Navidad", "Sin clase"])
    def test_no_son_clases(self, t):
        assert au.dia_sin_clase(t)

    @pytest.mark.parametrize("t", ["Física", "Festivales y eventos", "Examen en día festivo"])
    def test_si_lo_son(self, t):
        assert not au.dia_sin_clase(t)

    @pytest.mark.parametrize("q", ["clases", "clase", "la uni", "ninguna clase", "todas las clases"])
    def test_general(self, q):
        assert au.es_general(q)

    def test_un_nombre_no_es_general(self):
        assert not au.es_general("clase de física") and not au.es_general("la piscina")


class TestFalta:
    def test_no_voy_a_clase_deja_los_examenes(self):
        f = au.poner([], "clases", "2026-12-14")
        assert au.falta(f, "Física", LUNES, True)
        assert not au.falta(f, "Examen de Física", LUNES, True)
        assert not au.falta(f, "Dentista", LUNES, False)
        assert not au.falta(f, "Física", LUNES - timedelta(days=1), True)

    def test_un_examen_solo_si_lo_nombra(self):
        assert not au.falta(au.poner([], "física", "2026-12-14"), "Examen de Física", LUNES, True)
        assert au.falta(au.poner([], "examen de física", "2026-12-14"), "Examen de Física", LUNES, True)

    def test_por_nombre_sin_tildes_ni_articulos(self):
        f = au.poner([], "la analitica", "2026-12-14", "2026-12-14")
        assert au.falta(f, "Analítica de Datos", LUNES, True)
        assert not au.falta(f, "Analítica de Datos", LUNES + timedelta(days=1), True)
        assert not au.falta(f, "Física", LUNES, True)

    def test_el_nombre_entero_no_arrastra_al_que_lo_contiene(self):
        f = au.poner([], "Entrenamiento", "2026-12-14", exacto=True)
        assert au.falta(f, "Entrenamiento", LUNES) and not au.falta(f, "Entrenamiento gente", LUNES)


class TestPonerYQuitar:
    def test_repetirlo_no_lo_duplica(self):
        f = au.poner(au.poner([], "clases", "2026-12-14"), "la uni", "2026-12-14")
        assert len(f) == 1

    def test_manana_si_voy_parte_la_pausa(self):
        f, cambio = au.quitar(au.poner([], "clases", "2026-12-14"), "clases", "2026-12-16", "2026-12-16")
        assert cambio and [(x["desde"], x["hasta"]) for x in f] == [
            ("2026-12-14", "2026-12-15"), ("2026-12-17", "")]

    def test_una_asignatura_si_dentro_de_la_pausa(self):
        f, _ = au.quitar(au.poner([], "clases", "2026-12-14"), "física", "2026-12-16", "2026-12-16", clase=True)
        mie = date(2026, 12, 16)
        assert not au.falta(f, "Física", mie, True) and au.falta(f, "Química", mie, True)
        assert au.falta(f, "Física", mie + timedelta(days=1), True)
        # Y «no voy a clase» dicho después vuelve a mandar.
        assert au.falta(au.poner(f, "clases", "2026-12-14"), "Física", mie, True)

    def test_vuelvo_a_clase_se_lleva_las_asignaturas_y_deja_la_piscina(self):
        f = au.poner(au.poner(au.poner([], "clases", "2026-12-14"), "física", "2026-12-14", clase=True),
                     "piscina", "2026-12-14")
        f, _ = au.quitar(f, "clases", "2026-12-14")
        assert [x["que"] for x in f] == ["piscina"]

    def test_quitar_lo_que_no_habia_no_cambia_nada(self):
        assert au.quitar([], "clases", "2026-12-14") == ([], False)

    def test_caducan(self):
        f = au.poner([], "clases", "2026-12-14", "2026-12-15")
        assert au.vigentes(f, date(2026, 12, 15)) and not au.vigentes(f, date(2026, 12, 16))

    @pytest.mark.parametrize("d,h,dice", [
        ("2026-12-14", "", "hasta nuevo aviso"), ("2026-12-15", "2026-12-15", "mañana"),
        ("2026-12-14", "2026-12-18", "hasta el viernes 18"), ("2027-01-07", "2027-01-07", "el jueves 7/1")])
    def test_como_se_dice(self, d, h, dice):
        assert au.tramo(d, h, LUNES) == dice


# ── Enganchado ────────────────────────────────────────────────────────────────

@pytest.fixture
def agenda(monkeypatch):
    """El lunes 14 a las 10:30, con dos asignaturas, un examen, la piscina y el entreno."""
    ahora = datetime(2026, 12, 14, 10, 30, tzinfo=main.LOCAL_TZ)
    monkeypatch.setattr(main, "_ahora_local", lambda: ahora)

    class _Reloj(datetime):
        @classmethod
        def now(cls, tz=None):
            return ahora.astimezone(tz) if tz else ahora.replace(tzinfo=None)
    monkeypatch.setattr(main, "datetime", _Reloj)
    martes = LUNES + timedelta(days=1)
    clases = [_ev("Física", LUNES, tipo="clase"), _ev("Química", martes, 15, tipo="clase"),
              _ev("Examen de Física", martes, 9, tipo="uni")]
    eventos = [_ev("Piscina", martes, 8), _ev("Entrenamiento", martes, 20), _ev("Entrenamiento gente", martes, 7),
               _ev("Dentista", martes, 12)]
    monkeypatch.setattr(main, "get_class_events", lambda credentials=None: {"events": clases})
    monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": eventos})
    return {"clases": clases, "eventos": eventos}


def _titulos(dias=2):
    return [e["titulo"] for e in main._j_agenda(dias)["eventos"]]


class TestNoVoy:
    def test_deja_de_estar_en_clase(self, agenda):
        assert main._en_clase()["titulo"] == "Física"
        r = main._j_no_voy("clases", hasta="avise")
        assert r["hecho"] and r["cuantas"] == 2 and "hasta nuevo aviso" in r["frase"]
        assert main._en_clase() is None

    def test_si_consta_en_la_uni_es_que_ha_ido(self, agenda, monkeypatch):
        main._j_no_voy("clases")
        monkeypatch.setattr(main, "lugar_actual", lambda: {"lugar": "uni"})
        assert main._en_clase()["titulo"] == "Física"

    def test_la_agenda_no_lo_cuenta_pero_dice_que_esta(self, agenda):
        assert next(e for e in main._j_agenda(1)["eventos"])["clase"] is True
        main._j_no_voy("clases")
        r = main._j_agenda(2)
        assert "Física" not in _titulos() and "Examen de Física" in _titulos() and "Dentista" in _titulos()
        assert r["no_va"] == ["2026-12-14 10:00 Física", "2026-12-15 15:00 Química"]

    def test_los_huecos_y_el_contexto_de_la_voz(self, agenda):
        martes = LUNES + timedelta(days=1)
        main._j_no_voy("piscina")
        assert "Piscina" not in [o["titulo"] for o in main._j_ocupados({martes})["ocupados"]]
        texto = " ".join(main._contexto_agenda(main._ahora_local()))
        assert "08:00 Piscina" not in texto and "no va a Piscina hasta nuevo aviso" in texto

    def test_el_nombre_entero_es_ese_y_no_el_que_lo_contiene(self, agenda):
        main._j_no_voy("el entrenamiento", desde="2026-12-15")
        assert "Entrenamiento" not in _titulos() and "Entrenamiento gente" in _titulos()

    def test_un_dia_suelto_es_solo_ese(self, agenda):
        main._j_no_voy("clases", desde="2026-12-15")
        assert main._en_clase() and "Química" not in _titulos()

    def test_vuelvo(self, agenda):
        main._j_no_voy("clases")
        assert main._j_no_voy("química", desde="2026-12-15", vuelvo=True)["hecho"]
        assert "Química" in _titulos() and main._en_clase() is None
        assert main._j_no_voy("clases", vuelvo=True)["hecho"] and main._en_clase()
        assert main._j_no_voy("clases", vuelvo=True)["hecho"] is False

    def test_lo_que_no_existe_no_se_apunta(self, agenda):
        r = main._j_no_voy("natación")
        assert r["ok"] is False and "Piscina" in r["hay"]
        r = main._j_no_voy("piscina", desde="2026-12-17")
        assert r["ok"] is False and "2026-12-15" in r["motivo"]
        assert main._j_no_voy()["vigentes"] == []

    @pytest.mark.parametrize("d,h", [("ayer", ""), ("2026-12-20", "2026-12-18"), ("", "2026-12-01"),
                                     ("2026-13-40", "")])
    def test_fechas_malas(self, agenda, d, h):
        assert main._j_no_voy("clases", desde=d, hasta=h)["ok"] is False

    def test_el_preparador_sigue_viendo_lo_que_esta_en_pausa(self, agenda):
        """Si no lo viera, volvería a apuntar una sesión que ya está en el calendario."""
        assert main._j_no_voy("Entrenamiento gente")["hecho"]
        assert "Entrenamiento gente" not in [e["title"] for e in main._eventos_con_fecha(dias=2)]
        assert "Entrenamiento gente" in [e["title"] for e in main._wa_prep_calendario()]

    def test_el_altavoz_no_anuncia_lo_que_esta_en_pausa(self, agenda):
        ahora = datetime(2026, 12, 15, 7, 45, tzinfo=main.LOCAL_TZ).astimezone(timezone.utc)
        crudo = [{"subject": "Piscina", "isAllDay": False,
                  "start": {"dateTime": "2026-12-15T07:00:00", "timeZone": "UTC"}}]
        assert main._evento_en_un_cuarto(crudo, ahora)["title"] == "Piscina"
        assert main._j_no_voy("la piscina")["hecho"]
        assert main._evento_en_un_cuarto(crudo, ahora) is None

    def test_sin_calendario(self, agenda, monkeypatch):
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"error": "No autenticado"})
        assert main._j_no_voy("piscina")["ok"] is False
        assert main._j_no_voy("clases")["ok"] is True      # para esto no hace falta mirarlo

    def test_sobrevive_a_un_reinicio(self, agenda, monkeypatch, tmp_path):
        fichero = tmp_path / "no_voy.json"
        monkeypatch.setattr(main, "AUSENCIAS_FICHERO", str(fichero))
        assert "aviso" not in main._j_no_voy("clases")
        main._ausencias_filas = None
        assert main._en_clase() is None

    def test_un_fichero_roto_no_se_pisa_y_todo_cuenta(self, agenda, monkeypatch, tmp_path):
        fichero = tmp_path / "no_voy.json"
        fichero.write_text("{roto", encoding="utf-8")
        monkeypatch.setattr(main, "AUSENCIAS_FICHERO", str(fichero))
        assert main._en_clase() and main._j_no_voy("clases")["ok"] is False
        assert fichero.read_text(encoding="utf-8") == "{roto"

    def test_sin_disco_lo_dice(self, agenda, monkeypatch, tmp_path):
        monkeypatch.setattr(main, "AUSENCIAS_FICHERO", str(tmp_path / "no" / "existe.json"))
        assert "se pierde" in main._j_no_voy("clases")["aviso"]

    def test_por_telefono_y_tras_leer_algo_ajeno(self):
        assert "no_voy" in main._MCP_SERVIDOR_HERRAMIENTAS
        assert "no_voy" in main._ajeno_pedidas("Pues mañana no voy a clase")
        assert "no_voy" not in main._ajeno_pedidas("¿Qué me han escrito?")
        nombres = {h["function"]["name"] for h in main._esquema_openai(main._jarvis_esquema())}
        assert "no_voy" in nombres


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


# ── Una alarma, un día ────────────────────────────────────────────────────────

SEIS, OCHO, UNA = ("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222",
                   "33333333-3333-3333-3333-333333333333")


def _alarma(rid, dias_desde_hoy, hora, repetir=None, saltar=None, estado="armada"):
    d = datetime.now(main.LOCAL_TZ).date() + timedelta(days=dias_desde_hoy)
    h, m = map(int, hora.split(":"))
    cuando = datetime(d.year, d.month, d.day, h, m, tzinfo=main.LOCAL_TZ)
    return {"id": rid, "cuando": cuando.astimezone(timezone.utc).isoformat(), "etiqueta": "", "estado": estado,
            "intentos": 0, "repetir": repetir, "saltar": saltar, "avisado_at": None}


def _iso(n):
    return (datetime.now(main.LOCAL_TZ).date() + timedelta(days=n)).isoformat()


TODOS = "1,2,3,4,5,6,7"


def _montar(mock_requests, filas):
    mock_requests.add("GET", "/rest/v1/alarmas", FakeResponse(filas))
    mock_requests.add("PATCH", "/rest/v1/alarmas",
                      lambda url, **k: FakeResponse([f for f in filas if f["id"] in url]))


class TestUnaAlarmaUnDia:
    def test_quita_solo_esa_y_dice_las_que_siguen(self, mock_requests):
        _montar(mock_requests, [_alarma(SEIS, 1, "06:00"), _alarma(OCHO, 1, "08:30", TODOS)])
        r = main._j_dejame_dormir(dia=_iso(1), hora="8:30")
        assert (r["cambiadas"], r["ese_dia_suenan"]) == (["08:30"], ["06:00"])
        _, url, kw = mock_requests.called("PATCH", "/rest/v1/alarmas")[0]
        assert OCHO in url and SEIS not in url and kw["json"] == {"saltar": _iso(1)}

    def test_la_semanal_de_pasado_manana(self, mock_requests):
        """La fila apunta a mañana; se le pide que no suene pasado."""
        _montar(mock_requests, [_alarma(OCHO, 1, "08:30", TODOS)])
        assert main._j_dejame_dormir(dia=_iso(2), hora="08:30")["hecho"]
        assert mock_requests.called("PATCH", "/rest/v1/alarmas")[0][2]["json"] == {"saltar": _iso(2)}

    def test_la_marca_de_mas_adelante_sobrevive_al_rearme(self, mock_requests):
        _montar(mock_requests, [])
        mock_requests.add("PATCH", "/rest/v1/alarmas", FakeResponse([{"id": OCHO}]))
        fila = _alarma(OCHO, 0, "08:30", TODOS, saltar=_iso(2), estado="confirmada")
        main._alarma_reprogramar(fila, "confirmada", datetime.now(timezone.utc))
        assert "saltar" not in mock_requests.called("PATCH", "/rest/v1/alarmas")[-1][2]["json"]
        main._alarma_reprogramar({**fila, "saltar": _iso(0)}, "armada", datetime.now(timezone.utc))
        assert mock_requests.called("PATCH", "/rest/v1/alarmas")[-1][2]["json"]["saltar"] is None

    def test_si_esa_hora_no_existe_no_toca_ninguna(self, mock_requests):
        """El 22 de noviembre: pidió quitar la de las 6:45, no estaba, y se saltaron todas."""
        _montar(mock_requests, [_alarma(SEIS, 1, "07:28"), _alarma(OCHO, 1, "08:30", TODOS)])
        r = main._j_dejame_dormir(dia=_iso(1), hora="06:45")
        assert r["hecho"] is False and r["ese_dia_suenan"] == ["07:28", "08:30"]
        assert not mock_requests.called("PATCH", "/rest/v1/alarmas")

    def test_solo_la_hora_es_la_proxima_vez(self, mock_requests):
        _montar(mock_requests, [_alarma(OCHO, 3, "08:30")])
        assert main._j_dejame_dormir(hora="08:30")["dia"] == _iso(3)

    def test_deshacer_solo_esa(self, mock_requests):
        _montar(mock_requests, [_alarma(SEIS, 1, "06:00", saltar=_iso(1)),
                                _alarma(OCHO, 1, "08:30", TODOS, saltar=_iso(1))])
        r = main._j_dejame_dormir(deshacer=True, hora="08:30")
        assert r["cambiadas"] == ["08:30"] and r["ese_dia_suenan"] == ["08:30"]
        assert mock_requests.called("PATCH", "/rest/v1/alarmas")[0][2]["json"] == {"saltar": None}

    def test_dos_dias_de_la_misma_no_borra_el_primero(self, mock_requests):
        _montar(mock_requests, [_alarma(OCHO, 1, "08:30", TODOS, saltar=_iso(1))])
        r = main._j_dejame_dormir(dia=_iso(2), hora="08:30")
        assert r["hecho"] is False and _iso(1) in r["motivo"]
        assert not mock_requests.called("PATCH", "/rest/v1/alarmas")

    def _semanal_mañana(self, saltar):
        # A ocho horas vista, para que caiga dentro de las 24 de «déjame dormir» a cualquier hora.
        cuando = datetime.now(timezone.utc) + timedelta(hours=8)
        dia = cuando.astimezone(main.LOCAL_TZ).date()
        return {**_alarma(OCHO, 1, "08:30", TODOS), "cuando": cuando.isoformat(),
                "saltar": (dia + timedelta(days=saltar)).isoformat()}

    def test_dejame_dormir_dice_que_se_pierde_la_de_otro_dia(self, mock_requests):
        """«El jueves no» y luego «mañana déjame dormir»: el jueves vuelve a sonar, y se dice."""
        fila = self._semanal_mañana(2)
        _montar(mock_requests, [fila])
        r = main._j_dejame_dormir()
        assert r["hecho"] and fila["saltar"] in r["ojo"]

    def test_deshacer_dejame_dormir_no_toca_la_de_otro_dia(self, mock_requests):
        _montar(mock_requests, [self._semanal_mañana(2)])
        assert main._j_dejame_dormir(deshacer=True)["hecho"] is False
        assert not mock_requests.called("PATCH", "/rest/v1/alarmas")

    @pytest.mark.parametrize("dia,hora", [("mañana", ""), ("", "a las ocho"), ("2020-01-01", "08:30")])
    def test_formato_malo(self, mock_requests, dia, hora):
        _montar(mock_requests, [])
        assert main._j_dejame_dormir(dia=dia, hora=hora)["ok"] is False

    def test_mis_alarmas_dice_el_dia_que_no_suena(self):
        assert main._alarma_listar([_alarma(OCHO, 1, "08:30", TODOS, saltar=_iso(3))])[0]["no_suena_el"] == _iso(3)
        assert "no_suena_el" not in main._alarma_listar([_alarma(OCHO, 1, "08:30", TODOS)])[0]


class TestPonerSoloEsta:
    def _poner(self, mock_requests, **k):
        _montar(mock_requests, [_alarma(OCHO, 1, "08:30", TODOS)])
        mock_requests.add("POST", "/rest/v1/alarmas", FakeResponse([{"id": SEIS}]))
        return main._j_poner_alarma(fecha=_iso(1), hora="06:00", **k)

    def test_dice_las_otras_del_dia(self, mock_requests):
        r = self._poner(mock_requests)
        assert r["ese_dia_tambien_suenan"] == ["08:30"]
        assert not mock_requests.called("PATCH", "/rest/v1/alarmas")

    def test_y_por_telefono_no_se_calla_eso(self):
        import llamada
        r = {"ok": True, "id": SEIS, "ese_dia_tambien_suenan": ["08:30"]}
        assert "atajo" not in llamada.atajo_poner("poner_alarma", {"decir_al_acabar": "Hecho, señor."}, r)

    def test_solo_esta_salta_las_demas_ese_dia(self, mock_requests):
        r = self._poner(mock_requests, solo_esta=True)
        assert r["ese_dia_no_suenan"] == ["08:30"] and "ese_dia_tambien_suenan" not in r
        assert mock_requests.called("PATCH", "/rest/v1/alarmas")[0][2]["json"] == {"saltar": _iso(1)}

    def test_si_falla_lo_de_las_otras_la_alarma_consta(self, mock_requests, monkeypatch):
        def _roto(*a, **k):
            raise RuntimeError("Supabase")
        monkeypatch.setattr(main, "_alarma_saltar_dia", _roto)
        r = self._poner(mock_requests, solo_esta=True)
        assert r["ok"] is True and "puesta" in r["motivo"]
