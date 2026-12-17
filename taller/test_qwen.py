"""Tests del cliente de Qwen del taller (taller/qwen.py): pensar, ceder el paso y no devolver
respuestas vacías. El servidor se sustituye por respuestas SSE preparadas."""
import io
import json
from types import SimpleNamespace

import pytest
import qwen


def _sse(*trozos, motivo="stop"):
    lineas = [{"choices": [{"delta": d}]} for d in trozos]
    if motivo:
        lineas.append({"choices": [{"delta": {}, "finish_reason": motivo}],
                       "timings": {"prompt_n": 10, "predicted_n": 5, "prompt_ms": 500, "predicted_ms": 1500}})
    return "".join(f"data: {json.dumps(x)}\n\n" for x in lineas) + "data: [DONE]\n"


@pytest.fixture(autouse=True)
def _direccion(monkeypatch):
    monkeypatch.setattr(qwen, "URL", "http://jacobo/v1")
    monkeypatch.setattr(qwen, "BASE", "http://jacobo")


@pytest.fixture
def servidor(monkeypatch):
    """Contesta por orden con `respuestas` y guarda los cuerpos pedidos."""
    s = SimpleNamespace(respuestas=[], cuerpos=[], cola=[])

    def urlopen(peticion, timeout=None):
        s.cuerpos.append(json.loads(peticion.data))
        return io.BytesIO(s.respuestas.pop(0).encode())

    monkeypatch.setattr(qwen.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(qwen, "ranuras", lambda: {0: False, 1: False})
    monkeypatch.setattr(qwen, "en_cola", lambda: s.cola.pop(0) if s.cola else 0)
    monkeypatch.setattr(qwen, "MIRAR_COLA_S", 0)
    monkeypatch.setattr(qwen, "PENSAR", True)
    monkeypatch.setattr(qwen, "CEDER", True)
    return s


def test_piensa_al_maximo_con_sitio_aparte(servidor):
    servidor.respuestas = [_sse({"reasoning_content": "a ver"}, {"content": "ho"}, {"content": "la"})]
    texto, m = qwen.pedir([], max_tokens=160, temperatura=0.2)
    c = servidor.cuerpos[0]
    assert texto == "hola"
    assert c["reasoning_effort"] == "xhigh" and c["chat_template_kwargs"]["enable_thinking"] is True
    assert c["max_tokens"] == 160 + qwen.MARGEN and c["temperature"] == 1.0
    assert (m["leidos"], m["escritos"], m["segundos"], m["pensando"]) == (10, 5, 2.0, True)


def test_sin_pensar_queda_como_antes(servidor):
    servidor.respuestas = [_sse({"content": "x"})]
    qwen.pedir([], max_tokens=160, temperatura=0.2, pensar=False)
    c = servidor.cuerpos[0]
    assert (c["max_tokens"], c["temperature"]) == (160, 0.2)
    assert "reasoning_effort" not in c and c["chat_template_kwargs"] == {"enable_thinking": False}


def test_si_se_le_va_todo_en_pensar_contesta_sin_pensar(servidor):
    servidor.respuestas = [_sse({"reasoning_content": "mmm"}, motivo="length"), _sse({"content": "ya"})]
    texto, m = qwen.pedir([])
    assert texto == "ya" and m["pensando"] is False and m["escritos"] == 10
    assert servidor.cuerpos[1]["chat_template_kwargs"]["enable_thinking"] is False


def test_deja_paso_a_quien_espera_y_repite(servidor):
    servidor.cola = [1]
    servidor.respuestas = [_sse({"reasoning_content": "a"}, {"content": "x"}), _sse({"content": "bien"})]
    texto, m = qwen.pedir([])
    assert texto == "bien" and m["cortes"] == 1 and m["pensando"] is True


def test_a_la_tercera_interrupcion_no_piensa(servidor):
    servidor.cola = [1] * qwen.CORTES
    servidor.respuestas = [_sse({"reasoning_content": "a"})] * qwen.CORTES + [_sse({"content": "corto"})]
    texto, m = qwen.pedir([])
    assert texto == "corto" and m["cortes"] == qwen.CORTES and m["pensando"] is False


def test_media_respuesta_no_vale(servidor):
    servidor.respuestas = [_sse({"content": "medi"}, motivo="")]
    with pytest.raises(qwen.Apagado):
        qwen.pedir([])


def test_en_cola_lee_las_metricas(monkeypatch):
    monkeypatch.setattr(qwen.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(
        b"# TYPE llamacpp:requests_deferred gauge\nllamacpp:requests_deferred 2\n"))
    assert qwen.en_cola() == 2


def test_espera_a_que_su_ranura_quede_libre(monkeypatch):
    estados = [{0: False, 1: True}, {0: True, 1: False}, {0: False, 1: False}]
    monkeypatch.setattr(qwen, "CEDER", True)
    monkeypatch.setattr(qwen, "ranuras", lambda: estados.pop(0))
    qwen.esperar_turno(cada=0)
    assert estados == []
