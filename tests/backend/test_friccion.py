"""Fricción (`docs/EVALS.md`, «Fricción»): dónde tropezó Jarvis y qué caso sale de ahí.

Todo con conversaciones inventadas: ni un nombre, ni un mensaje de verdad. Lo que se
protege:
  - los detectores aciertan en lo obvio y callan donde un «no» es una respuesta;
  - de «lo pidió, no salió, lo pidió de otra forma y salió» sale un caso de examen con la
    herramienta buena como `espera` y la mala como `confundible`, y de lo demás no;
  - el enganche no guarda nada si el turno fue bien, no guarda la conversación entera si
    rozó, nace apagado y nunca se lleva la respuesta;
  - el resumen de la mañana no lleva nada de lo que se dijo.
"""
import json

import pytest

import friccion
import main


def _turno(mensaje, respuesta="Hecho, señor.", herramientas=(), **extra):
    return {"boca": "chat", "mensaje": mensaje, "respuesta": respuesta,
            "herramientas": list(herramientas), **extra}


# ── Detectores ────────────────────────────────────────────────────────────────

class TestDetectar:
    def test_un_turno_normal_no_roza(self):
        assert friccion.detectar(_turno("¿Qué tiempo hace mañana?", herramientas=["clima"])) == []

    def test_repetirse_es_un_roce(self):
        anterior = {"mensaje": "pon una alarma a las siete", "respuesta": "He apuntado un recordatorio."}
        roces = friccion.detectar(_turno("que pongas una alarma a las siete de la mañana"), anterior)
        assert [r["tipo"] for r in roces] == ["se_repite"]

    def test_corregir_es_un_roce(self):
        anterior = {"mensaje": "apaga la luz del salón", "respuesta": "He apagado la cocina."}
        roces = friccion.detectar(_turno("No, te he dicho la del salón"), anterior)
        assert "corrige" in [r["tipo"] for r in roces]

    def test_un_no_a_una_pregunta_es_una_respuesta(self):
        anterior = {"mensaje": "pon música", "respuesta": "¿La de siempre, señor?"}
        assert friccion.detectar(_turno("no, otra cosa"), anterior) == []

    def test_no_me_has_contestado(self):
        anterior = {"mensaje": "¿a qué hora sale el tren?", "respuesta": "Hace sol."}
        roces = friccion.detectar(_turno("Eso no es lo que te he preguntado"), anterior)
        assert "no_contesta" in [r["tipo"] for r in roces]

    def test_herramienta_que_falla(self):
        roces = friccion.detectar(_turno("¿qué tengo hoy?", herramientas=["agenda"],
                                         errores=["Outlook no responde"]))
        assert [r["tipo"] for r in roces] == ["herramienta_fallo"]

    def test_lento_segun_la_boca(self):
        assert friccion.detectar(_turno("hola", segundos=12)) == []
        assert [r["tipo"] for r in friccion.detectar(_turno("hola", segundos=12, boca="voz"))] == ["lento"]

    def test_boton_de_mas_y_boton_que_toca(self):
        propuesta = _turno("crea la tarea", pendiente={"herramienta": "tarea_crear", "argumentos": {}})
        assert [r["tipo"] for r in friccion.detectar(propuesta, irreversibles={"garaje"})] == ["confirma_de_mas"]
        garaje = _turno("abre el garaje", pendiente={"herramienta": "garaje", "argumentos": {}})
        assert friccion.detectar(garaje, irreversibles={"garaje"}) == []

    def test_dijo_que_no_podia_sin_intentarlo(self):
        roces = friccion.detectar(_turno("¿cuánto he dormido?", respuesta="No puedo ver eso, señor."))
        assert [r["tipo"] for r in roces] == ["no_puede"]

    def test_motor_caido(self):
        roces = friccion.detectar(_turno("hola", motor_aviso="Claude no ha contestado"))
        assert [r["tipo"] for r in roces] == ["motor_caido"]

    def test_parecido_ignora_tildes_y_relleno(self):
        assert friccion.parecido("Jarvis, ¿qué tengo mañana?", "que tengo mañana por favor") == 1
        assert friccion.parecido("hola", "hola Jarvis") == 0   # una palabra no es repetirse
        assert friccion.parecido("pon la película de anoche", "pon la pelicula de anoche ya") == 1


# ── Del roce al caso de examen ────────────────────────────────────────────────

class TestCasoEval:
    def _momento(self, antes, ahora, tipo="se_repite"):
        anterior = {"mensaje": "apúntame lo de la reunión", "respuesta": "Hecho."}
        turno = _turno("que me lo pongas en el calendario, lo de la reunión", herramientas=ahora)
        return friccion.momento(turno, anterior, [{"tipo": tipo, "detalle": ""}],
                                ts="2026-12-09T18:05:00+00:00", herramientas_anteriores=antes)

    def test_reformular_con_otra_herramienta_es_un_caso(self):
        caso = friccion.caso_eval(self._momento(["guardar_idea"], ["crear_evento"]), 1, "2026-12-09")
        assert caso["peticion"] == "apúntame lo de la reunión"
        assert caso["espera"] == ["crear_evento"]
        assert caso["confundible"] == "guardar_idea"
        assert caso["grupo"] == "friccion" and caso["id"] == "friccion-2026-12-09-1"

    def test_la_misma_herramienta_dos_veces_no_es_enrutado(self):
        assert friccion.caso_eval(self._momento(["agenda"], ["agenda"]), 1, "2026-12-09") is None

    def test_sin_herramienta_la_segunda_vez_no_hay_espera(self):
        assert friccion.caso_eval(self._momento(["agenda"], []), 1, "2026-12-09") is None

    def test_lo_que_no_es_enrutado_no_da_caso(self):
        m = friccion.momento(_turno("¿qué tengo?", herramientas=["agenda"], errores=["x"]), None,
                             [{"tipo": "herramienta_fallo", "detalle": ""}], ts="")
        assert friccion.caso_eval(m, 1, "2026-12-09") is None
        assert "agenda" in friccion.hipotesis(m)

    def test_el_caso_lo_entiende_el_runner_del_examen(self):
        import importlib.util
        from pathlib import Path
        ruta = Path(__file__).resolve().parents[2] / "evals" / "correr.py"
        spec = importlib.util.spec_from_file_location("correr_eval", ruta)
        correr = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(correr)
        caso = friccion.caso_eval(self._momento(["guardar_idea"], ["crear_evento"]), 1, "2026-12-09")
        assert correr._juzgar(caso, ["crear_evento"])[0] is True
        assert correr._juzgar(caso, ["guardar_idea"])[0] is False

    def test_un_momento_sin_roce_explicativo_no_guarda_lo_anterior(self):
        anterior = {"mensaje": "algo privado de antes", "respuesta": "y su respuesta"}
        m = friccion.momento(_turno("¿qué tengo?", segundos=50), anterior,
                             [{"tipo": "lento", "detalle": ""}], ts="")
        assert m["anterior"] == "" and m["respuesta_anterior"] == ""

    def test_los_textos_se_recortan(self):
        m = friccion.momento(_turno("a" * 2000), None, [{"tipo": "lento", "detalle": ""}], ts="")
        assert len(m["peticion"]) <= friccion.MAX_TEXTO


class TestTelefono:
    def test_los_roces_del_repaso_se_leen_como_momentos(self):
        llamadas = [{"sesion": {"id": "abcdef1234", "inicio": "2026-12-09T08:00:00Z", "turnos": [
            {"dicho": "abre la puerta del garaje", "voz": "No puedo.", "herramientas": ["casa_leer"], "errores": [], "segundos": 3},
            {"dicho": "que abras la puerta del garaje", "voz": "De acuerdo.", "herramientas": ["garaje"], "errores": [], "segundos": 2},
        ]}, "roces": [{"tipo": "se_repite", "turno": 2, "detalle": "dijo casi lo mismo"}]}]
        momentos = friccion.desde_llamadas(llamadas)
        assert len(momentos) == 1 and momentos[0]["boca"] == "telefono"
        caso = friccion.caso_eval(momentos[0], 1, "2026-12-09")
        assert caso["espera"] == ["garaje"] and caso["confundible"] == "casa_leer"


# ── La mañana ─────────────────────────────────────────────────────────────────

class TestResumen:
    def test_sin_roces(self):
        assert friccion.resumen_manana([], []) == "Ayer no tropecé, señor."

    def test_cuenta_sin_decir_lo_que_se_dijo(self):
        momentos = [
            {"tipos": ["se_repite"], "peticion": "SECRETO uno"},
            {"tipos": ["se_repite"], "peticion": "SECRETO dos"},
            {"tipos": ["herramienta_fallo"], "peticion": "SECRETO tres"},
            {"tipos": ["lento"], "peticion": "SECRETO cuatro"},
        ]
        casos = [{"id": "c1", "espera": ["crear_evento"]}, {"id": "c2", "espera": ["clima"]},
                 {"id": "c3", "espera": ["agenda"]}]
        frase = friccion.resumen_manana(momentos, casos, {"c1": False, "c2": True})
        assert frase.startswith("Ayer tropecé 4 veces: 2 por tuvo que repetirse")
        assert "He escrito 3 casos nuevos" in frase and "«crear_evento» ya falla" in frase
        assert "SECRETO" not in frase

    def test_fallos_del_examen_oficial(self):
        examen = {"modelos": {"qwen": {"detalle": [
            {"id": "a", "espera": ["agenda"], "acierto": False, "error": ""},
            {"id": "b", "espera": ["clima"], "acierto": True, "error": ""},
            {"id": "c", "espera": ["salud"], "acierto": False, "error": "429"},
        ]}}}
        assert friccion.fallos_del_examen(examen) == {"agenda": ["a"]}


# ── El enganche en el backend ─────────────────────────────────────────────────

@pytest.fixture
def encendida(monkeypatch, mock_requests):
    monkeypatch.setattr(main, "FRICCION", True)
    monkeypatch.setattr(main, "_friccion_estado", {"sin_tabla": False, "purgado": "hoy-no"})
    main._friccion_recientes.clear()
    guardadas = []
    monkeypatch.setattr(main, "_friccion_guardar", guardadas.append)

    class _Hilo:
        def __init__(self, target, args, **kw):
            self.target, self.args = target, args

        def start(self):
            self.target(*self.args)

    monkeypatch.setattr(main.threading, "Thread", _Hilo)
    return guardadas


def _cuerpo(mensaje, historial=()):
    return main.JarvisIn(mensaje=mensaje, historial=[main.JarvisTurno(rol=r, texto=t) for r, t in historial])


class TestEnganche:
    def test_apagada_no_mira_nada(self, monkeypatch, mock_requests):
        monkeypatch.setattr(main, "FRICCION", False)
        llamado = []
        monkeypatch.setattr(main, "_friccion_turno", lambda *a: llamado.append(a))
        monkeypatch.setattr(main, "_jarvis_chat_motor", lambda body, **kw: {"respuesta": "ok", "herramientas": []})
        assert main._jarvis_chat(_cuerpo("hola"))["respuesta"] == "ok"
        assert llamado == []

    def test_un_turno_bueno_no_guarda_nada(self, monkeypatch, encendida):
        monkeypatch.setattr(main, "_jarvis_chat_motor",
                            lambda body, **kw: {"respuesta": "Mañana, sol.", "herramientas": ["clima"]})
        main._jarvis_chat(_cuerpo("¿qué tiempo hará mañana?"))
        assert encendida == []

    def test_reformular_guarda_el_momento_con_lo_usado_antes(self, monkeypatch, encendida):
        respuestas = iter([
            {"respuesta": "Lo he guardado como idea.", "herramientas": ["guardar_idea"]},
            {"respuesta": "Hecho, en el calendario.", "herramientas": ["crear_evento"]},
        ])
        monkeypatch.setattr(main, "_jarvis_chat_motor", lambda body, **kw: next(respuestas))
        main._jarvis_chat(_cuerpo("apúntame la reunión del jueves", [("user", "algo de antes"), ("assistant", "vale")]))
        main._jarvis_chat(_cuerpo("que me apuntes la reunión del jueves en el calendario",
                                  [("user", "algo de antes"), ("assistant", "vale"),
                                   ("user", "apúntame la reunión del jueves"),
                                   ("assistant", "Lo he guardado como idea.")]))
        assert len(encendida) == 1
        fila = encendida[0]
        assert fila["tipos"] == ["se_repite"]
        assert fila["herramientas_anteriores"] == ["guardar_idea"]
        assert fila["herramientas"] == ["crear_evento"]
        # El momento, no la conversación: lo de antes del roce no está.
        assert "algo de antes" not in json.dumps(fila, ensure_ascii=False)

    def test_los_errores_de_herramienta_llegan_por_el_despachador(self, monkeypatch, encendida):
        def motor(body, **kw):
            main._friccion_herramienta("agenda", {"error": "Outlook no responde"})
            return {"respuesta": "No he podido mirar la agenda.", "herramientas": ["agenda"]}
        monkeypatch.setattr(main, "_jarvis_chat_motor", motor)
        main._jarvis_chat(_cuerpo("¿qué tengo hoy?"))
        assert encendida[0]["tipos"] == ["herramienta_fallo"]
        assert encendida[0]["errores"] == ["Outlook no responde"]

    def test_fuera_de_un_turno_el_despachador_no_anota(self):
        main._friccion_herramienta("agenda", {"error": "x"})   # no lanza, no hace nada

    def test_el_boton_de_lo_irreversible_no_es_friccion(self, monkeypatch, encendida):
        monkeypatch.setattr(main, "_jarvis_chat_motor", lambda body, **kw: {
            "respuesta": "¿Lo envío?", "herramientas": [],
            "pendiente": {"herramienta": "whatsapp_enviar", "argumentos": {}}})
        main._jarvis_chat(_cuerpo("manda un whatsapp"))
        assert encendida == []

    def test_una_cerradura_por_casa_ordenar_tampoco(self, monkeypatch, encendida):
        monkeypatch.setattr(main, "_jarvis_chat_motor", lambda body, **kw: {
            "respuesta": "¿La abro?", "herramientas": [],
            "pendiente": {"herramienta": "casa_ordenar", "argumentos": {"entidad": "lock.puerta"}}})
        main._jarvis_chat(_cuerpo("abre la puerta"))
        assert encendida == []

    def test_mirar_nunca_se_lleva_la_respuesta(self, monkeypatch, encendida):
        monkeypatch.setattr(main, "_jarvis_chat_motor", lambda body, **kw: {"respuesta": "ok", "herramientas": []})
        monkeypatch.setattr(main.friccion, "detectar", lambda *a, **k: 1 / 0)
        assert main._jarvis_chat(_cuerpo("hola"))["respuesta"] == "ok"

    def test_guardar_sin_tabla_avisa_una_vez(self, monkeypatch, mock_requests, caplog):
        from conftest import FakeResponse
        mock_requests.add("POST", "jarvis_friccion", FakeResponse({}, 404))
        monkeypatch.setattr(main, "_friccion_estado", {"sin_tabla": False, "purgado": ""})
        main._friccion_guardar({"tipos": ["lento"]})
        main._friccion_guardar({"tipos": ["lento"]})
        assert sum("20261210_jarvis_friccion" in r.getMessage() for r in caplog.records) == 1

    def test_guardar_purga_una_vez_al_dia(self, monkeypatch, mock_requests):
        monkeypatch.setattr(main, "_friccion_estado", {"sin_tabla": False, "purgado": ""})
        main._friccion_guardar({"tipos": ["lento"]})
        main._friccion_guardar({"tipos": ["lento"]})
        assert len(mock_requests.called("POST", "jarvis_friccion")) == 2
        assert len(mock_requests.called("DELETE", "jarvis_friccion?ts=lt.")) == 1
