"""Tests de lo que Jarvis ya sabe al descolgar (`_contexto_de_voz`, `GET /telefono/contexto`).

Lo que se prueba es lo que lo hace fiable, no el formato exacto de cada frase: que lo que
no se pudo mirar se diga en vez de sonar a «no tienes nada», que un fallo en una parte no
se lleve a las demás, que diga de qué hora es, que no se pregunte en cada turno y que solo
lo lleve la voz.
"""
from datetime import datetime, timedelta

import main
from test_jarvis import _con_modelo, _mensaje  # noqa: E402

TOKEN = "mcp-telefono-token"


def _iso(dt: datetime) -> str:
    return dt.astimezone(main.LOCAL_TZ).isoformat()


def _fuentes(monkeypatch, eventos=None, clases=None, tareas=None,
             recordatorios=None, lugar=""):
    """Sustituye cada fuente por una fija y cuenta las veces que se pregunta a Outlook."""
    llamadas = {"outlook": 0}

    def _eventos(credentials=None):
        llamadas["outlook"] += 1
        return eventos if eventos is not None else {"events": []}

    monkeypatch.setattr(main, "get_events", _eventos)
    monkeypatch.setattr(main, "get_class_events",
                        lambda credentials=None: clases if clases is not None else {"events": []})
    # El tiempo no va en el contexto: si se volviera a llamar, se notaría aquí.
    monkeypatch.setattr(main, "_brief_clima", lambda: (_ for _ in ()).throw(
        AssertionError("el contexto de voz no lleva el tiempo")))
    monkeypatch.setattr(main, "_j_tareas", lambda: tareas if tareas is not None else
                        {"activo": False, "tareas": []})
    monkeypatch.setattr(main, "_j_mis_recordatorios", lambda: recordatorios or
                        {"recordatorios": []})
    monkeypatch.setattr(main, "_jarvis_contexto_lugar", lambda: lugar)
    return llamadas


class TestTexto:
    def test_lo_que_empezo_ayer_y_sigue_es_de_hoy(self, monkeypatch):
        """A las 00:05, lo de 23:55 a 00:45 está en curso (CI de las 00:01 del 2026-11-21)."""
        ahora = datetime(2026, 11, 21, 0, 5, tzinfo=main.LOCAL_TZ)
        _fuentes(monkeypatch, eventos={"events": [
            {"title": "Guardia", "start": _iso(ahora - timedelta(minutes=10)),
             "end": _iso(ahora + timedelta(minutes=40))}]})
        lineas = main._contexto_agenda(ahora)
        assert "Guardia, en curso hasta las 00:45" in lineas[0]

    def test_lo_de_todo_el_dia_de_ayer_no_es_de_hoy(self, monkeypatch):
        """Graph da los de todo el día de medianoche a medianoche UTC: el 31 acababa a la 01:00
        del 1 en hora local, y a las 00:10 Jarvis lo contaba como lo que queda de hoy."""
        ahora = datetime(2027, 1, 1, 0, 10, tzinfo=main.LOCAL_TZ)
        _fuentes(monkeypatch, eventos={"events": [
            {"title": "Nochevieja", "isAllDay": True,
             "start": "2026-12-31T00:00:00Z", "end": "2027-01-01T00:00:00Z"},
            {"title": "Año Nuevo", "isAllDay": True,
             "start": "2027-01-01T00:00:00Z", "end": "2027-01-02T00:00:00Z"},
            {"title": "Vacaciones", "isAllDay": True,
             "start": "2026-12-24T00:00:00Z", "end": "2027-01-07T00:00:00Z"}]})
        hoy, manana = main._contexto_agenda(ahora)[:2]
        assert "Año Nuevo" in hoy and "Vacaciones" in hoy and "Nochevieja" not in hoy
        assert manana == "Mañana, sábado: nada en la agenda."

    def test_lo_que_queda_de_hoy_y_lo_de_manana(self, monkeypatch, reloj_parado):
        ahora = reloj_parado()
        manana = ahora + timedelta(days=1)
        _fuentes(monkeypatch, eventos={"events": [
            {"title": "Ya pasó", "start": _iso(ahora - timedelta(hours=3)),
             "end": _iso(ahora - timedelta(hours=2))},
            {"title": "En marcha", "start": _iso(ahora - timedelta(minutes=10)),
             "end": _iso(ahora + timedelta(minutes=50))},
            {"title": "Dentista", "location": "Calle Mayor",
             "start": _iso(manana.replace(hour=10, minute=0)),
             "end": _iso(manana.replace(hour=11, minute=0))},
        ]})
        texto = main._contexto_de_voz()
        assert f"a las {ahora.strftime('%H:%M')}" in texto
        assert f"hoy, {main.DIAS_SEMANA[ahora.weekday()]} {ahora.day}," in texto
        assert "Ya pasó" not in texto
        assert "En marcha" in texto and "en curso" in texto
        assert "10:00 Dentista (en Calle Mayor)" in texto
        assert "Tiempo" not in texto

    def test_outlook_caido_no_suena_a_dia_libre(self, monkeypatch):
        _fuentes(monkeypatch, eventos={"error": "sin sesión"})
        texto = main._contexto_de_voz()
        assert "no la he podido mirar" in texto
        assert "nada en la agenda" not in texto

    def test_una_parte_que_revienta_no_se_lleva_las_demas(self, monkeypatch):
        _fuentes(monkeypatch)

        def _revienta():
            raise RuntimeError("Graph no contesta")

        monkeypatch.setattr(main, "_j_tareas", _revienta)
        texto = main._contexto_de_voz()
        assert "Tareas: no lo he podido mirar" in texto
        assert "nada en la agenda" in texto

    def test_tareas_que_vencen_y_to_do_apagado(self, monkeypatch):
        hoy = datetime.now(main.LOCAL_TZ).date()
        _fuentes(monkeypatch, tareas={"activo": True, "tareas": [
            {"titulo": "Pagar el seguro", "fecha": (hoy - timedelta(days=1)).isoformat()},
            {"titulo": "Algún día", "fecha": None},
        ]})
        texto = main._contexto_de_voz()
        assert "2 pendientes" in texto and "Pagar el seguro (vencida)" in texto
        assert "Algún día" not in texto

        main._contexto_voz_cache.clear()
        _fuentes(monkeypatch)                     # To Do apagado: ni se menciona
        assert "Tareas" not in main._contexto_de_voz()

    def test_no_pregunta_en_cada_turno(self, monkeypatch):
        llamadas = _fuentes(monkeypatch)
        main._contexto_de_voz()
        main._contexto_de_voz()
        assert llamadas["outlook"] == 1


class TestTelefono:
    def test_sin_token_no_entra(self, client, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", TOKEN)
        assert client.get("/telefono/contexto").status_code == 401
        assert client.get("/telefono/contexto",
                          headers={"Authorization": "Bearer otro"}).status_code == 401

    def test_lleva_el_lugar(self, client, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", TOKEN)
        _fuentes(monkeypatch, lugar="\nAhora mismo el usuario está en el gimnasio.\n")
        r = client.get("/telefono/contexto", headers={"Authorization": f"Bearer {TOKEN}"})
        assert r.status_code == 200
        assert "en el gimnasio" in r.json()["texto"]


class TestLugar:
    def test_dice_el_dia_si_no_es_hoy(self, monkeypatch):
        ahora = datetime.now(main.LOCAL_TZ)
        for desde, esperado in ((ahora - timedelta(days=1), "desde ayer a las"),
                                (ahora - timedelta(days=3), "desde el "),
                                (ahora, "desde las ")):
            monkeypatch.setattr(main, "_lugar_actual_seguro",
                                lambda d=desde: {"lugar": main.LUGAR_CASA, "desde": d})
            assert esperado in main._jarvis_contexto_lugar()


class TestTurno:
    def test_por_voz_va_al_final_y_por_escrito_no(self, client, auth_headers, monkeypatch):
        _fuentes(monkeypatch)
        cliente = _con_modelo(monkeypatch, [_mensaje("Hola."), _mensaje("Hola.")])
        client.post("/jarvis", json={"mensaje": "hola", "voz": True}, headers=auth_headers)
        mensajes = cliente.recibido[0]["messages"]
        assert "LO QUE YA ESTÁ MIRADO" in mensajes[-2]["content"]
        # El prefijo cacheable no cambia: el prompt de sistema no lo lleva.
        assert "LO QUE YA ESTÁ MIRADO" not in mensajes[0]["content"]

        client.post("/jarvis", json={"mensaje": "hola"}, headers=auth_headers)
        assert all("LO QUE YA ESTÁ MIRADO" not in m["content"]
                   for m in cliente.recibido[-1]["messages"])

    def test_si_revienta_el_turno_sigue(self, client, auth_headers, monkeypatch):
        def _revienta(incluir_lugar=False):
            raise RuntimeError("todo caído")

        monkeypatch.setattr(main, "_contexto_de_voz", _revienta)
        _con_modelo(monkeypatch, [_mensaje("Hola.")])
        r = client.post("/jarvis", json={"mensaje": "hola", "voz": True}, headers=auth_headers)
        assert r.status_code == 200


class TestSuenoYAlarmaPorTelefono:
    """El sueño de anoche y la próxima alarma van solo en el contexto del teléfono: allí se
    paga una vez por llamada, y eran las dos preguntas que costaban una herramienta."""

    def test_hm(self):
        assert main._hm(0.97) == "58 min"
        assert main._hm(5.83) == "5 h 50 min"
        assert main._hm(8) == "8 h"
        assert main._hm(48) == "48 min"       # más de 24: venía en minutos
        assert main._hm(None) == "" and main._hm(0) == ""

    def test_sueno_de_anoche(self, monkeypatch):
        ahora = datetime.now(main.LOCAL_TZ)
        monkeypatch.setattr(main, "_j_sueno", lambda n=7: {"noches": [{
            "fecha": ahora.date().isoformat(), "horas": 5.83, "profundo": 0.97, "rem": 0.8,
            "despierto": None, "acostado": ahora.strftime("%Y-%m-%d") + "T00:03:00"}]})
        texto = main._contexto_sueno(ahora)
        assert texto.startswith("Sueño de anoche: 5 h 50 min (profundo 58 min, REM 48 min)")
        assert "acostado a las 00:03" in texto

    def test_sin_datos_de_anoche_lo_dice(self, monkeypatch):
        ahora = datetime.now(main.LOCAL_TZ)
        vieja = (ahora.date() - timedelta(days=4)).isoformat()
        monkeypatch.setattr(main, "_j_sueno", lambda n=7: {"noches": [{"fecha": vieja, "horas": 7}]})
        assert "no hay datos de anoche" in main._contexto_sueno(ahora)
        monkeypatch.setattr(main, "_j_sueno", lambda n=7: {"noches": []})
        assert "no hay datos" in main._contexto_sueno(ahora)

    def test_proxima_alarma_y_saltadas(self, monkeypatch):
        ahora = datetime(2026, 11, 8, 22, 0, tzinfo=main.LOCAL_TZ)
        monkeypatch.setattr(main, "_alarma_listar", lambda filas=None: [
            {"cuando": "2026-11-09 07:30", "estado": "armada", "etiqueta": "gimnasio", "saltada": False},
            {"cuando": "2026-11-09 07:00", "estado": "armada", "etiqueta": "", "saltada": True},
            {"cuando": "2026-11-12 07:00", "estado": "armada", "etiqueta": "", "saltada": False},
            {"cuando": "2026-11-09 06:00", "estado": "apagada", "etiqueta": "", "saltada": False},
        ])
        assert main._contexto_alarma(ahora) == \
            "Próxima alarma: mañana a las 07:30 (gimnasio); saltadas: mañana a las 07:00."

    def test_sin_alarmas(self, monkeypatch):
        monkeypatch.setattr(main, "_alarma_listar", lambda filas=None: [])
        assert main._contexto_alarma(datetime.now(main.LOCAL_TZ)) == "Alarmas: ninguna en las próximas 36 horas."

    def test_el_telefono_los_lleva_y_si_revientan_empieza_igual(self, client, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", TOKEN)
        _fuentes(monkeypatch)
        monkeypatch.setattr(main, "_contexto_sueno", lambda ahora: "Sueño de anoche: 7 h.")
        monkeypatch.setattr(main, "_contexto_alarma", lambda ahora: (_ for _ in ()).throw(RuntimeError("roto")))
        r = client.get("/telefono/contexto", headers={"Authorization": f"Bearer {TOKEN}"})
        assert r.status_code == 200
        assert "- Sueño de anoche: 7 h." in r.json()["texto"]
        assert "roto" not in r.json()["texto"]

    def test_la_voz_del_dashboard_no_los_lleva(self, monkeypatch):
        _fuentes(monkeypatch)
        monkeypatch.setattr(main, "_contexto_sueno", lambda ahora: (_ for _ in ()).throw(
            AssertionError("el contexto de voz del dashboard no lleva el sueño")))
        main._contexto_voz_cache.clear()
        assert "Sueño" not in main._contexto_de_voz()
