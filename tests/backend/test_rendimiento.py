"""Lo que se paralelizó o se copió en memoria el 24/12/2026, y lo que no puede romper:
que una copia sirva la agenda de antes de una escritura."""
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests

from conftest import FakeResponse, main
import medidor

CALENDARIOS = {"value": [{"id": "def", "name": "Calendario", "isDefaultCalendar": True},
                         {"id": "c1", "name": "Deporte"}, {"id": "c2", "name": "Uni"},
                         {"id": "c3", "name": "Trabajo"}]}
SOON = "/ha/events/soon?token=ha-poll-token"


def _evento(minutos: float, asunto: str = "Cita") -> dict:
    ini = datetime.now(timezone.utc) + timedelta(minutes=minutos)
    fin = ini + timedelta(hours=1)
    return {"id": asunto, "subject": asunto, "isAllDay": False,
            "start": {"dateTime": ini.strftime("%Y-%m-%dT%H:%M:%S.0000000"), "timeZone": "UTC"},
            "end": {"dateTime": fin.strftime("%Y-%m-%dT%H:%M:%S.0000000"), "timeZone": "UTC"}}


class RedFalsa:
    """Sustituye a `requests.Session.request`, POR DEBAJO de la sesión del backend: los
    turnos de Graph, las medidas y la señal de «la agenda ha cambiado» viven en ella y con
    el router de siempre no se ejecutarían."""

    def __init__(self, tarda=0.0):
        self.tarda, self.eventos, self.pedidas = tarda, [], []
        self.a_la_vez = self.maximo = 0
        self._lock = threading.Lock()

    def __call__(self, _sesion, method, url, **kwargs):
        with self._lock:
            self.pedidas.append((method, url))
            self.a_la_vez += 1
            self.maximo = max(self.maximo, self.a_la_vez)
        try:
            time.sleep(self.tarda)
            if method != "GET":
                return FakeResponse({"id": "nuevo"}, 201)
            if "/calendars?" in url:
                return FakeResponse(CALENDARIOS)
            if "/me/calendarView" in url:
                return FakeResponse({"value": list(self.eventos)})
            return FakeResponse({"value": []})
        finally:
            with self._lock:
                self.a_la_vez -= 1

    def vistas(self) -> int:
        return sum("calendarView" in u for _, u in self.pedidas)


@pytest.fixture
def red(monkeypatch, graph_token):
    falsa = RedFalsa()
    monkeypatch.setattr(requests.Session, "request",
                        lambda s, method, url, **k: falsa(s, method, url, **k))
    return falsa


class TestAgendaEnParalelo:
    def test_los_calendarios_se_piden_a_la_vez(self, red):
        red.tarda = 0.15
        main._calendarios_extra({})
        inicio = time.monotonic()
        main.get_events(credentials=None)
        assert red.maximo == 4
        assert time.monotonic() - inicio < 0.45      # en fila serían 0,60

    def test_nunca_mas_de_cuatro_a_la_vez_contra_el_buzon(self, red):
        """El límite es del buzón, no de cada consulta: agenda, clases y tick coinciden."""
        red.tarda = 0.05
        main._calendarios_extra({})
        hilos = [threading.Thread(target=main.get_events, kwargs={"credentials": None})
                 for _ in range(4)]
        [h.start() for h in hilos]
        [h.join() for h in hilos]
        assert red.vistas() == 16 and red.maximo <= main.GRAPH_A_LA_VEZ

    def test_un_turno_se_devuelve_aunque_la_peticion_reviente(self, monkeypatch):
        def caerse(*_a, **_k):
            raise requests.ConnectionError("cortada")
        monkeypatch.setattr(requests.Session, "request", caerse)
        for _ in range(main.GRAPH_A_LA_VEZ + 1):
            with pytest.raises(requests.ConnectionError):
                main.http.get("https://graph.microsoft.com/v1.0/me/calendarView")
        turnos = [main._graph_turnos.acquire(blocking=False) for _ in range(main.GRAPH_A_LA_VEZ)]
        [main._graph_turnos.release() for t in turnos if t]
        assert all(turnos)

    def test_un_calendario_caido_sigue_siendo_un_fallo_de_todo(self, client, auth_headers,
                                                               graph_token, mock_requests):
        """Una agenda a medias se lee como horas libres que no lo son."""
        mock_requests.add("GET", "/me/calendars?", FakeResponse(CALENDARIOS))
        mock_requests.add("GET", "/calendars/c2/", FakeResponse({}, 500))
        mock_requests.add("GET", "calendarView", FakeResponse({"value": [_evento(60)]}))
        r = client.get("/calendar/events", headers=auth_headers).json()
        assert "error" in r and "events" not in r


class TestEventosPronto:
    def test_dos_preguntas_seguidas_son_una_lectura(self, client, red):
        client.get(SOON)
        antes = red.vistas()
        assert client.get(SOON).json() == {"event": None}
        assert red.vistas() == antes

    def test_una_cita_creada_por_el_backend_se_ve_en_la_siguiente(self, client, red, auth_headers):
        """Lo que no puede pasar: la copia de antes de escribir tapando lo escrito."""
        assert client.get(SOON).json() == {"event": None}
        red.eventos = [_evento(15, "Dentista")]
        client.post("/calendar/events", headers=auth_headers, json={
            "subject": "Dentista", "start": "2030-01-01T10:00:00", "end": "2030-01-01T11:00:00"})
        assert client.get(SOON).json()["event"]["title"] == "Dentista"

    @pytest.mark.parametrize("escribir", ["patch", "delete"])
    def test_mover_o_borrar_tambien_tira_la_copia(self, client, red, auth_headers, escribir):
        red.eventos = [_evento(15, "Dentista")]
        assert client.get(SOON).json()["event"]
        red.eventos = []
        cuerpo = {"json": {"start": "2030-01-01T10:00:00"}} if escribir == "patch" else {}
        getattr(client, escribir)("/calendar/events/abc", headers=auth_headers, **cuerpo)
        assert client.get(SOON).json() == {"event": None}

    def test_escribir_mientras_graph_contesta_no_deja_una_copia_vieja(self, client, red, monkeypatch):
        original = red.__call__

        def con_escritura(_s, method, url, **k):
            r = original(_s, method, url, **k)
            if "/me/calendarView" in url:
                main._agenda_ha_cambiado()       # otro hilo escribe con la lectura en vuelo
            return r
        antes = red.vistas()
        monkeypatch.setattr(requests.Session, "request",
                            lambda s, method, url, **k: con_escritura(s, method, url, **k))
        client.get(SOON)
        primera = red.vistas() - antes
        client.get(SOON)
        assert red.vistas() - antes == 2 * primera

    def test_no_anuncia_de_una_copia_vieja_sin_volver_a_mirar(self, client, red):
        """Moviste la cita desde el iPhone: la copia no lo sabe, y HA lo diría en voz alta."""
        red.eventos = [_evento(15, "Dentista")]
        assert client.get(SOON).json()["event"]
        main._eventos_pronto["ts"] -= main.EVENTOS_PRONTO_FRESCO_S + 1
        red.eventos = []
        assert client.get(SOON).json() == {"event": None}

    def test_la_copia_caduca(self, client, red):
        client.get(SOON)
        main._eventos_pronto["ts"] -= main.EVENTOS_PRONTO_COPIA_S + 1
        red.eventos = [_evento(15, "Desde el móvil")]
        assert client.get(SOON).json()["event"]["title"] == "Desde el móvil"

    def test_una_lectura_a_medias_no_se_guarda(self, client, graph_token, mock_requests):
        mock_requests.add("GET", "/me/calendars?", FakeResponse(CALENDARIOS))
        mock_requests.add("GET", "/calendars/c1/", FakeResponse({}, 503))
        mock_requests.add("GET", "calendarView", FakeResponse({"value": []}))
        client.get(SOON)
        assert not main._eventos_pronto

    def test_el_token_se_sigue_exigiendo_con_la_copia_llena(self, client, red):
        client.get(SOON)
        assert client.get("/ha/events/soon?token=malo").status_code == 403


def test_el_contexto_de_la_llamada_no_sobrevive_a_una_cita_nueva(monkeypatch):
    citas = []
    monkeypatch.setattr(main, "_contexto_agenda", lambda _a: [f"Citas: {len(citas)}"])
    monkeypatch.setattr(main, "_contexto_tareas", lambda _a: [])
    monkeypatch.setattr(main, "_contexto_recordatorios", lambda _a: [])
    assert "Citas: 0" in main._contexto_de_voz()
    citas.append(1)
    assert "Citas: 0" in main._contexto_de_voz()         # nadie ha escrito: vale la copia
    main._agenda_ha_cambiado()
    assert "Citas: 1" in main._contexto_de_voz()


class TestALaVez:
    def test_revolut_e_indexa_no_se_esperan(self, monkeypatch):
        """Cada una solo termina si la otra ha empezado: en fila, la barrera revienta."""
        barrera = threading.Barrier(2, timeout=3)
        monkeypatch.setattr(main, "INDEXA_TOKEN", "x")
        monkeypatch.setattr(main, "_revolut_datos", lambda: barrera.wait() * 0 or {"saldo": 5})
        monkeypatch.setattr(main, "_finanzas_datos", lambda: barrera.wait() * 0 or {"total": 7})
        r = main.get_finanzas(refrescar=True, credentials=None)
        assert (r["revolut"], r["total"], r["de_cache"]) == ({"saldo": 5}, 7, False)

    def test_moodle_pide_las_tres_listas_a_la_vez_y_las_notas_tambien(self, monkeypatch):
        listas, notas = threading.Barrier(3, timeout=3), threading.Barrier(2, timeout=3)
        cursos = [{"id": i, "fullname": f"Asignatura {i}", "startdate": time.time()} for i in (1, 2)]

        def llamar(funcion, params=None):
            listas.wait()
            return cursos if "users_courses" in funcion else {
                "grades": [{"courseid": 1, "grade": "8"}, {"courseid": 2, "grade": "6"}]}
        monkeypatch.setattr(main, "_moodle_id_usuario", lambda: 9)
        monkeypatch.setattr(main, "_moodle_llamar", llamar)
        monkeypatch.setattr(main, "_moodle_entregas", lambda: (listas.wait() * 0 or [], True))
        monkeypatch.setattr(main, "_moodle_nota_sobre_10",
                            lambda i: (notas.wait(), {"valor": str(i), "corregidas": 1, "evaluables": 1})[1])
        r = main._moodle_uni()
        assert [(a["id"], a["nota_10"]) for a in r["asignaturas"]] == [(1, "1"), (2, "2")]
        assert r["incompleto"] == []


class TestMedidor:
    def test_ninguna_clave_lleva_secretos_ni_ids(self):
        c = medidor.clave_salida
        assert c("post", "https://api.telegram.org/bot123:SECRETO/sendMessage") == "POST api.telegram.org"
        assert c("GET", "https://x.supabase.co/rest/v1/ideas?id=eq.7") == "GET supabase ideas"
        assert c("GET", "https://graph.microsoft.com/v1.0/me/calendars/AAMk%3D/calendarView?x=1"
                 ) == "GET graph calendarView"
        assert c("POST", "https://graph.microsoft.com/v1.0/me/calendars/AAMk/events") == "POST graph events"

    def test_cuentas(self):
        m = medidor.Medidor()
        for ms in range(1, 101):
            m.apuntar("a", ms)
        m.apuntar("b", 9000)
        b, a = m.resumen()
        assert (b["clave"], b["total_s"]) == ("b", 9.0)
        assert (a["n"], a["mediana_ms"], a["p95_ms"], a["max_ms"]) == (100, 51, 96, 100)

    def test_no_crece_sin_fin(self):
        m = medidor.Medidor()
        for i in range(medidor.CLAVES_MAX + 50):
            m.apuntar(f"k{i}", 1)
        assert len(m.resumen(10_000)) == medidor.CLAVES_MAX + 1

    def test_la_ruta_va_por_plantilla(self, client, auth_headers, mock_requests):
        client.delete("/ideas/3fa85f64-5717-4562-b3fc-2c963f66afa6", headers=auth_headers)
        claves = [r["clave"] for r in client.get("/dev/rendimiento", headers=auth_headers).json()["rutas"]]
        assert "DELETE /ideas/{idea_id}" in claves

    def test_pide_jwt(self, client):
        assert client.get("/dev/rendimiento").status_code in (401, 403)


class TestIngestaVacia:
    URL, CABECERA = "/health/ingest", {"X-Auth-Token": "health-token",
                                       "Content-Type": "application/json"}

    def _vacio(self, client):
        return client.post(self.URL, content=b"", headers=self.CABECERA)

    def test_una_tanda_vacia_es_un_solo_aviso_en_el_registro(self, client, mock_requests, caplog):
        with caplog.at_level("WARNING"):
            for _ in range(6):
                assert self._vacio(client).status_code == 400
        assert len([r for r in caplog.records if "ingest" in r.getMessage().lower()
                    and "query string" not in r.getMessage()]) == 1
        assert main._ingestas_vacias["Ingesta de salud"]["tandas"] == 1

    def test_el_aviso_de_la_manana_dice_que_llego_vacio(self, client, mock_requests, monkeypatch):
        ahora = datetime.now(main.LOCAL_TZ)
        monkeypatch.setattr(main, "_ultima_exportacion",
                            lambda: (ahora - timedelta(hours=20), "health_auto_export"))
        self._vacio(client)
        texto = main._donde_esta_el_atasco(ahora - timedelta(minutes=5), ahora)
        assert "desbloquéalo" in texto and "exportador" not in texto

    def test_si_luego_entra_con_datos_ya_no_lo_dice(self, client, mock_requests):
        antes = datetime.now(main.LOCAL_TZ) - timedelta(minutes=5)
        self._vacio(client)
        assert main._ingesta_vacia_tras(antes)
        client.post(self.URL, headers=self.CABECERA, json={"data": {"metrics": []}})
        assert main._ingesta_vacia_tras(antes) is None

    def test_lo_vacio_de_la_familia_no_cuenta_como_de_mikel(self):
        antes = datetime.now(main.LOCAL_TZ) - timedelta(minutes=5)
        main._apuntar_ingesta_vacia("Ingesta de salud (alguien)")
        assert main._ingesta_vacia_tras(antes) is None
