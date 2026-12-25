"""Que lo que Jarvis dice por su cuenta sirva: lo que se vio midiendo un mes de avisos.

Cada clase es una forma de sobrar que salió en los datos de noviembre y diciembre de 2026:
el festivo que contaba como clase, el informe semanal repetido letra por letra, el correo
dicho dos veces, cinco notificaciones en dos segundos y la llamada que nadie sabía cómo
había acabado. Ver «Lo que se midió» en `docs/JARVIS_PROACTIVO.md`.
"""
import re
from datetime import datetime, timedelta, timezone

import pytest
import requests

import main
from conftest import FakeResponse

MEDIODIA = datetime(2026, 11, 18, 12, 0, tzinfo=main.LOCAL_TZ)


def _iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _graph(asunto, ini="2026-11-18T07:00:00.0000000", fin="2026-11-18T18:00:00.0000000"):
    return {"id": "x", "subject": asunto, "isAllDay": False,
            "start": {"dateTime": ini, "timeZone": "UTC"}, "end": {"dateTime": fin, "timeZone": "UTC"}}


class TestUnFestivoNoEsClase:
    def _clases(self, monkeypatch, mock_requests, asunto):
        monkeypatch.setattr(main, "get_valid_token", lambda: "t")
        monkeypatch.setattr(main, "_id_calendario_clases", lambda h: ("cal", None, False))
        mock_requests.add("GET", "/calendarView", FakeResponse({"value": [_graph(asunto)]}))
        return main.get_class_events(credentials=None)["events"][0]

    @pytest.mark.parametrize("asunto", ["Día no lectivo -", "Día festivo -", "Vacaciones de Navidad"])
    def test_es_de_todo_el_dia(self, monkeypatch, mock_requests, asunto):
        ev = self._clases(monkeypatch, mock_requests, asunto)
        assert ev["isAllDay"] is True
        # Con la forma de Graph: la línea del día compara los literales, fin exclusivo.
        assert (ev["start"][:10], ev["end"][:10]) == ("2026-11-18", "2026-11-19")

    def test_una_clase_sigue_teniendo_sus_horas(self, monkeypatch, mock_requests):
        assert not self._clases(monkeypatch, mock_requests, "Redes")["isAllDay"]

    def test_ni_retiene_avisos_ni_calla_el_telefono(self, monkeypatch, mock_requests):
        ev = self._clases(monkeypatch, mock_requests, "Día no lectivo -")
        monkeypatch.setattr(main, "get_class_events", lambda credentials=None: {"events": [ev]})
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": []})
        assert main._clase_en_curso(MEDIODIA) is None


class TestEnUnExamenNoSuena:
    @pytest.mark.parametrize("titulo, calla", [
        ("Examen Redes", True), ("📝 Examen", True), ("Estudiar examen Redes", False),
        ("NOTA EXAMEN ORDINARIA", False), ("Comida", False)])
    def test_aunque_este_en_el_otro_calendario(self, monkeypatch, titulo, calla):
        monkeypatch.setattr(main, "get_class_events", lambda credentials=None: {"events": []})
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": [
            {"title": titulo, "isAllDay": False, "start": _iso(MEDIODIA - timedelta(hours=1)),
             "end": _iso(MEDIODIA + timedelta(hours=1))}]})
        assert bool(main._clase_en_curso(MEDIODIA)) is calla

    def test_sin_poder_leerlos_las_clases_siguen_contando(self, monkeypatch):
        def _revienta(credentials=None):
            raise RuntimeError("Graph caído")
        monkeypatch.setattr(main, "get_events", _revienta)
        monkeypatch.setattr(main, "get_class_events", lambda credentials=None: {"events": [
            {"title": "Redes", "isAllDay": False, "start": _iso(MEDIODIA), "end": _iso(MEDIODIA + timedelta(hours=1))}]})
        assert main._clase_en_curso(MEDIODIA)["titulo"] == "Redes"


def test_el_nombre_del_curso_se_dice_como_una_persona():
    assert main._sin_curso("Entrega 1 (2026-27 Ingeniería Web (es)(31))") == "Entrega 1, de Ingeniería Web"
    assert main._sin_curso("Entrega 1 (repetida)") == "Entrega 1 (repetida)"


@pytest.mark.parametrize("nombre, es", [
    ("NOTA EXAMEN ORDINARIA", True), ("📚 Notas parcial 1", True), ("Calificación final", True),
    ("Notas de campo", False), ("Entrega final", False), ("Examen final", False)])
def test_donde_cuelgan_la_nota_no_es_una_entrega(nombre, es):
    assert main._es_hueco_de_nota(nombre) is es


class TestInformesQueSeRepiten:
    def _post(self, client, monkeypatch, **cuerpo):
        monkeypatch.setattr(main, "REVISION_TOKEN", "revision-token")
        vistos = []
        monkeypatch.setattr(main, "_apuntar_aviso", lambda regla, texto, **kw: vistos.append(kw) or True)
        r = client.post("/programado/roto", headers={"X-Auth-Token": "revision-token"}, json=cuerpo).json()
        return r, (vistos[0] if vistos else None)

    def test_lo_mismo_no_vuelve_en_un_mes_y_lo_nuevo_si(self, client, monkeypatch):
        base = {"workflow": "Vigías · puertos", "aviso": True}
        largo = "tcp 1, " * 60
        _, a = self._post(client, monkeypatch, detalle=largo, **base)
        _, b = self._post(client, monkeypatch, detalle=largo, **base)
        # Lo nuevo va al final, más allá de los 200 caracteres que caben en el aviso.
        _, c = self._post(client, monkeypatch, detalle=largo + "tcp 9999", **base)
        assert a["huella"] == b["huella"] != c["huella"]
        assert a["repetir_dias"] == main.PROGRAMADO_REPETIR_DIAS

    def test_una_alerta_de_grafana_es_un_suceso(self, client, monkeypatch):
        _, a = self._post(client, monkeypatch, workflow="Grafana · CPU frenada", aviso=True, detalle="x")
        assert a["huella"] == "Grafana · CPU frenada" and a["repetir_dias"] == 0

    @pytest.mark.parametrize("workflow, detalle", [
        ("Vigilante del monitor", "No responde: Prometheus."),
        ("vigilante-green (2026-12-25)", "x"),
        ("Reloj de programados", "No he podido lanzar «copia»."),
        ("Caducidad del dominio", "ejemplo.test caduca el 2027-01-20 (en 26 días).")])
    def test_ni_un_suceso_ni_una_cuenta_atras_son_un_informe(self, client, monkeypatch, workflow, detalle):
        """La segunda caída en un mes dice lo mismo que la primera; y los días que faltan
        cambian cada mañana, que no es una noticia cada mañana."""
        _, a = self._post(client, monkeypatch, workflow=workflow, aviso=True, detalle=detalle)
        assert a["huella"] == workflow and a["repetir_dias"] == 0

    def test_el_dominio_que_no_se_puede_leer_si_lo_es(self, client, monkeypatch):
        _, a = self._post(client, monkeypatch, workflow="Caducidad del dominio", aviso=True,
                          detalle="No he podido leer cuándo caduca ejemplo.test.")
        assert a["repetir_dias"] == main.PROGRAMADO_REPETIR_DIAS

    @pytest.mark.parametrize("caidos, avisa", [(["jacobo"], False), ([], True)])
    def test_el_medidor_mudo_solo_si_jacobo_contesta(self, client, monkeypatch, caidos, avisa):
        monkeypatch.setattr(main, "_servicios_caidos", lambda: caidos)
        r, _ = self._post(client, monkeypatch, aviso=True, detalle="sin respuesta de node de jacobo",
                          workflow="Grafana · Prometheus no llega a un medidor (node)")
        assert r["avisado"] is avisa


class TestElCorreoNoSeRepite:
    @pytest.mark.parametrize("a, b, igual", [
        ("Enviar la solicitud de plaza de movilidad", "Enviar la solicitud para la plaza de movilidad", True),
        ("Asistir a la comida en Casa Pepe", "Comida en Casa Pepe", True),
        ("Asistir a la comida en Pepe", "Asistir a la comida en Bar Luis", False)])
    def test_parecido(self, a, b, igual):
        assert main._es_lo_mismo(a, "2026-11-20", b, "2026-11-21") is igual
        assert main._es_lo_mismo(a, "2026-11-20", b, "2026-12-21") is False

    def test_lee_lo_ya_dicho_y_la_agenda(self, monkeypatch, mock_requests):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse(
            [{"texto": "Del buzón: Pagar la matrícula (2026-11-20)."}, {"texto": "otra cosa"}]))
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": [
            {"title": "Comida", "start": "2026-11-21T12:00:00Z"},
            # Las 00:30 del 1 de enero aquí: en UTC todavía es 31.
            {"title": "Fiesta", "start": "2026-12-31T23:30:00Z"}]})
        assert main._correo_ya_sabido() == [("Pagar la matrícula", "2026-11-20"), ("Comida", "2026-11-21"),
                                            ("Fiesta", "2027-01-01")]

    def test_sin_memoria_se_avisa(self, monkeypatch):
        def _revienta(*a, **k):
            raise RuntimeError("caído")
        monkeypatch.setattr(main.http, "get", _revienta)
        assert main._correo_ya_sabido() == []


class TestSesionDelGimnasio:
    @pytest.mark.parametrize("titulo, daba", [("Entrenamiento gente (Ane)", True), ("Gimnasio", False)])
    def test_lo_dice_la_agenda(self, monkeypatch, mock_requests, titulo, daba):
        """Se pregunta al salir, cuando la sesión ya ha acabado. Graph solo da lo que toca el
        rango pedido: mirando desde ahora no estaba nunca, y no se preguntaba nunca."""
        fin = datetime.now(timezone.utc) - timedelta(minutes=10)
        ini = fin - timedelta(hours=1)

        def _graph_de_verdad(url, **k):
            desde = re.search(r"startDateTime=([^&]+)", url)[1]
            return FakeResponse({"value": [_graph(titulo, _iso(ini)[:-1], _iso(fin)[:-1])]
                                 if desde < _iso(fin) else []})
        monkeypatch.setattr(main, "get_valid_token", lambda: "t")
        monkeypatch.setattr(main, "_calendarios_extra", lambda h: [])
        mock_requests.add("GET", "/calendarView", _graph_de_verdad)
        assert main._daba_sesion(ini, fin + timedelta(minutes=5)) is daba

    def test_sin_agenda_no_se_sabe(self, monkeypatch):
        monkeypatch.setattr(main, "_eventos_entre", lambda *a: {"error": "sin token"})
        assert main._daba_sesion(MEDIODIA, MEDIODIA) is None


class TestJuntos:
    @pytest.fixture(autouse=True)
    def _entorno(self, monkeypatch, mock_requests):
        self.enviados, self.parches = [], []
        monkeypatch.setattr(main, "_notificar", lambda t, x, **kw: self.enviados.append((t, x, kw)) or "movil")
        monkeypatch.setattr(main, "_registrar_retraso", lambda *a: None)
        monkeypatch.setattr(main, "_espera_por_lugar", lambda *a: "")
        self.red = mock_requests

    def _despachar(self, *filas):
        ahora = datetime.now(timezone.utc).isoformat()
        self.red.add("GET", "jarvis_recordatorios?enviado=is.false", FakeResponse([
            {"id": f"1111111{i}-2222-3333-4444-555555555555", "texto": texto, "regla": regla,
             "cuando": ahora, "prioridad": 3} for i, (regla, texto) in enumerate(filas)]))
        self.red.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))
        return main._despachar_recordatorios()

    def test_los_que_coinciden_van_en_una(self):
        assert self._despachar(("correo", "Uno"), ("proactivo", "Dos"), ("moodle_vence", "Tres")) \
            == {"recordatorios": 3}
        (titulo, texto, kw), = self.enviados
        assert "(y 2 más)" in titulo and all(t in texto for t in ("Uno", "Dos", "Tres"))
        assert kw["acciones"] == []

    def test_uno_solo_sale_como_siempre(self):
        self._despachar(("correo", "Uno"))
        (titulo, texto, kw), = self.enviados
        assert titulo == "⏰ Uno" and [a["title"] for a in kw["acciones"]] == ["Útil", "No"]

    def test_una_averia_y_lo_que_lleva_boton_van_en_la_suya(self):
        self._despachar(("servicios", "Caído"), ("alarma_tarde", "¿Otra?"), ("correo", "Uno"), ("correo", "Dos"))
        assert len(self.enviados) == 3

    def test_no_se_corta_ninguno(self):
        self._despachar(*[("correo", f"{i}" * 200) for i in range(4)])
        assert len(self.enviados) == 2
        assert all(len(texto) <= 600 for _, texto, _ in self.enviados)

    def test_si_supabase_falla_con_el_siguiente_lo_apartado_sale(self):
        """Ya estaba reservado: sin mandarlo se quedaba como enviado sin haber sonado."""
        def _reserva(url, **k):
            if "11111111-" in url:
                raise requests.exceptions.ReadTimeout("lento")
            return FakeResponse([{"id": "x"}])
        ahora = datetime.now(timezone.utc).isoformat()
        self.red.add("GET", "jarvis_recordatorios?enviado=is.false", FakeResponse([
            {"id": f"1111111{i}-2222-3333-4444-555555555555", "texto": t, "regla": r, "cuando": ahora,
             "prioridad": 3} for i, (r, t) in enumerate((("correo", "Uno"), ("servicios", "Caído")))]))
        self.red.add("PATCH", "jarvis_recordatorios", _reserva)
        with pytest.raises(requests.exceptions.ReadTimeout):
            main._despachar_recordatorios()
        assert [t for t, _, _ in self.enviados] == ["⏰ Uno"]

    def test_si_falla_se_liberan_todos(self, monkeypatch):
        def _falla(*a, **k):
            raise RuntimeError("SMTP")
        monkeypatch.setattr(main, "_notificar", _falla)
        assert self._despachar(("correo", "Uno"), ("correo", "Dos")) == {"recordatorios": 0}
        libres = [c for c in self.red.called("PATCH", "jarvis_recordatorios")
                  if c[2]["json"] == {"enviado": False, "enviado_at": None}]
        assert len(libres) == 2


class TestComoAcabanLasLlamadas:
    @pytest.fixture(autouse=True)
    def _entorno(self, monkeypatch, tmp_path):
        monkeypatch.setattr(main, "LLAMADAS_FIN_FICHERO", str(tmp_path / "fin.json"))
        monkeypatch.setattr(main, "TELEFONO_URL", "http://centralita.test")
        monkeypatch.setattr(main, "_dormir", lambda s: None)
        monkeypatch.setattr(main, "TELEFONO_BUZON", False)
        monkeypatch.setattr(main, "TELEFONO_INTENTOS", 1)

    @pytest.mark.parametrize("info, como", [
        ({"userTurns": 1, "state": "CONVERSING"}, "hablada"),
        ({"userTurns": 0, "state": "COMPLETED", "reason": "remote_hangup", "duration": 3}, "a_medias"),
        ({"userTurns": 0, "state": "COMPLETED", "reason": "remote_hangup", "duration": 20}, "oida"),
        ({"state": "FAILED", "reason": "no_answer"}, "sin_coger"),
        ({"state": "FAILED", "reason": "unplayed"}, "fallo")])
    def test_colgar_no_es_ignorar(self, mock_requests, info, como):
        mock_requests.add("GET", "/api/call/", FakeResponse({"data": {"answeredBy": "person", **info}}))
        main._insistir("c1", {"message": "x" * 150, "to": "1", "device": "J"}, "aviso:hueco_entreno")
        ayer = datetime.now(timezone.utc) - timedelta(days=1)
        assert main._llamadas_como_acabaron(ayer) == {"hueco_entreno": {como: 1}}

    def test_el_mensaje_entero_se_ve_al_pasar_a_conversar(self, mock_requests):
        estados = iter([{"state": "CONVERSING"}, {"state": "COMPLETED", "reason": "remote_hangup", "duration": 1}])
        mock_requests.add("GET", "/api/call/", lambda url, **k: FakeResponse(
            {"data": {"answeredBy": "person", "userTurns": 0, **next(estados)}}))
        visto = {}
        assert main._como_acabo("c1", visto=visto) == "cogida" and visto["conversando"] is True


def test_el_informe_dice_cuales_usa():
    texto = "\n".join(main._render_avisos({"dias": 28, "reglas": [
        {"regla": "revision", "enviados": 7, "semana": 1, "pregunta": True, "contestados": 0},
        {"regla": "correo", "enviados": 9, "semana": 2, "pregunta": False, "contestados": 0}],
        "llamadas": {"hueco_entreno": {"oida": 2, "sin_coger": 1}}}))
    assert "candidatas a quitar: revision (7)." in texto
    assert "correo" in texto and "informa" in texto
    assert "Llamadas por hueco_entreno: 2 oída entera y colgada, 1 sin coger" in texto


def test_una_pregunta_contestada_se_ve(mock_requests):
    mock_requests.add("GET", "jarvis_preguntas", FakeResponse([{"id": "a"}]))
    ids = main._avisos_contestados("2026-11-01T00:00:00+00:00")
    fila, = main._reglas_con_estadistica(
        [{"id": "a", "regla": "alarma_tarde"}, {"id": "b", "regla": "alarma_tarde"}], [], ids)
    assert (fila["pregunta"], fila["enviados"], fila["contestados"]) == (True, 2, 1)
