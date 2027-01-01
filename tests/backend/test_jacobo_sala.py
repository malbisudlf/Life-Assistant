"""Tests de la sección Jacobo: `/jacobo/chat`, `/jacobo/extraer`, `/jacobo/modelos` y el
esfuerzo. Escritos por Qwen (la cuadrilla) el 2026-12-02 y revisados."""

import io
import zipfile

import httpx
import openai
import requests

import main
import jacobo
from test_jarvis import _con_modelo, _mensaje, ClienteFalso
from test_jarvis_voz import _eventos
from conftest import FakeResponse


def _fin(r):
    """Último evento de tipo 'fin' y sus datos."""
    eventos = _eventos(r)
    assert eventos[-1][0] == "fin"
    return eventos[-1][1]


def _req(client, auth_headers, payload):
    return client.post("/jacobo/chat", headers=auth_headers, json=payload)


# 1. Sin token
def test_sin_token(client):
    r = client.post("/jacobo/chat", json={"mensaje": "hola"})
    assert r.status_code in (401, 403)


# 2. Mensaje vacío sin adjuntos
def test_mensaje_vacio(client, auth_headers):
    r = _req(client, auth_headers, {"mensaje": "   "})
    assert r.status_code == 400


# 3. Motor openai
def test_openai_modelo_incorrecto(client, auth_headers):
    r = _req(client, auth_headers, {"mensaje": "hola", "motor": "openai", "modelo": "llama-3"})
    assert r.status_code == 400


def test_openai_ok(client, auth_headers, monkeypatch):
    _con_modelo(monkeypatch, [_mensaje("Hola")])
    r = _req(client, auth_headers, {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini"})
    assert r.status_code == 200
    datos = _fin(r)
    assert datos["respuesta"] == "Hola"
    assert datos["motor"] == "openai"
    assert datos["modelo"] == "gpt-5-mini"
    assert datos["mensaje_enviado"].startswith("[Ahora son las ")


# 4. Caída de jacobo
def test_caida_jacobo(client, auth_headers, monkeypatch):
    monkeypatch.setattr(jacobo, "JACOBO_URL", "http://jacobo.test/v1")
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", "x")

    def _cliente_caido(*a, **k):
        class _C:
            class chat:
                class completions:
                    @staticmethod
                    def create(*a, **k):
                        raise openai.APIConnectionError(request=httpx.Request("POST", "http://jacobo.test"))
        return _C()

    monkeypatch.setattr(jacobo, "cliente", _cliente_caido)
    _con_modelo(monkeypatch, [_mensaje("Te contesto yo")])
    r = _req(client, auth_headers, {"mensaje": "hola", "motor": "jacobo"})
    assert r.status_code == 200
    eventos = _eventos(r)
    assert any(e[0] == "aviso" for e in eventos)
    datos = _fin(r)
    assert datos["motor"] == "openai"
    assert datos["respuesta"] == "Te contesto yo"


# 5. Adjunto de texto
def test_adjunto_texto(client, auth_headers, monkeypatch):
    falso = _con_modelo(monkeypatch, [_mensaje("ok")])
    payload = {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini",
               "adjuntos": [{"nombre": "notas.txt", "texto": "comprar pan"}]}
    r = _req(client, auth_headers, payload)
    assert r.status_code == 200
    contenido = falso.recibido[0]["messages"][-1]["content"]
    assert "notas.txt" in contenido
    assert "comprar pan" in contenido
    assert "DATO" in contenido


def test_mensaje_vacio_con_adjunto(client, auth_headers, monkeypatch):
    _con_modelo(monkeypatch, [_mensaje("ok")])
    payload = {"mensaje": "   ", "motor": "openai", "modelo": "gpt-5-mini",
               "adjuntos": [{"nombre": "notas.txt", "texto": "comprar pan"}]}
    r = _req(client, auth_headers, payload)
    assert r.status_code == 200


# 6. Adjunto de imagen
def test_adjunto_imagen_captura(client, auth_headers, monkeypatch):
    falso = _con_modelo(monkeypatch, [_mensaje("ok")])
    monkeypatch.setattr(main, "_describir_imagen", lambda *a, **k: "un gato naranja")
    payload = {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini",
               "adjuntos": [{"nombre": "foto.png", "imagen": "aGVsbG8="}]}
    r = _req(client, auth_headers, payload)
    assert r.status_code == 200
    contenido = str(falso.recibido[0]["messages"][-1]["content"])
    assert "un gato naranja" in contenido


def test_adjunto_imagen_error(client, auth_headers, monkeypatch):
    falso = _con_modelo(monkeypatch, [_mensaje("ok")])

    def _boom(*a, **k):
        raise RuntimeError("boom")

    monkeypatch.setattr(main, "_describir_imagen", _boom)
    payload = {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini",
               "adjuntos": [{"nombre": "foto.png", "imagen": "aGVsbG8="}]}
    r = _req(client, auth_headers, payload)
    assert r.status_code == 200
    contenido = str(falso.recibido[0]["messages"][-1]["content"])
    assert "no se ha podido ver" in contenido


# 7. Esfuerzo con Qwen
def _jacobo_cliente(monkeypatch, mensajes):
    monkeypatch.setattr(jacobo, "JACOBO_URL", "http://jacobo.test/v1")
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", "x")
    falso = ClienteFalso(mensajes)
    monkeypatch.setattr(jacobo, "cliente", lambda *a, **k: falso)
    return falso


def test_esfuerzo_pensar_qwen(client, auth_headers, monkeypatch):
    m = _mensaje("Listo")
    m.reasoning_content = "lo he pensado"
    falso = _jacobo_cliente(monkeypatch, [m])
    r = _req(client, auth_headers, {"mensaje": "hola", "motor": "jacobo", "esfuerzo": "pensar"})
    assert r.status_code == 200
    extra = falso.recibido[0]["extra_body"]["chat_template_kwargs"]
    assert extra["enable_thinking"] is True
    assert falso.recibido[0]["max_tokens"] >= 4096
    datos = _fin(r)
    assert datos["razonamiento"] == "lo he pensado"


def test_esfuerzo_vacio_qwen(client, auth_headers, monkeypatch):
    m = _mensaje("Listo")
    m.reasoning_content = "lo he pensado"
    falso = _jacobo_cliente(monkeypatch, [m])
    r = _req(client, auth_headers, {"mensaje": "hola", "motor": "jacobo", "esfuerzo": ""})
    assert r.status_code == 200
    extra = falso.recibido[0]["extra_body"]["chat_template_kwargs"]
    assert extra["enable_thinking"] is False
    assert _fin(r)["respuesta"] == "Listo"


# 8. Unitarios de main._con_esfuerzo
def test_con_esfuerzo_gpt5():
    p = {"max_completion_tokens": 100}
    out = main._con_esfuerzo("gpt-5-mini", p, "a_fondo")
    assert out["reasoning_effort"] == "high"


def test_con_esfuerzo_gpt6():
    p = {"max_completion_tokens": 100}
    out = main._con_esfuerzo("gpt-6-luna", p, "pensar")
    assert out == p


def test_con_esfuerzo_qwen():
    p = jacobo.parametros(1200, 0)
    out = main._con_esfuerzo("qwen3.8-27b", p, "rapido")
    assert out == p


# 9. POST /jacobo/extraer
def _extraer(client, auth_headers, nombre, data, content_type="application/octet-stream"):
    return client.post("/jacobo/extraer", headers=auth_headers,
                       files={"archivo": (nombre, io.BytesIO(data), content_type)})


def test_extraer_txt(client, auth_headers):
    r = _extraer(client, auth_headers, "a.txt", b"hola mundo", "text/plain")
    assert r.status_code == 200
    assert r.json()["texto"] == "hola mundo"


def test_extraer_docx(client, auth_headers):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml",
                   "<w:p><w:r><w:t>Hola Word</w:t></w:r></w:p>")
    r = _extraer(client, auth_headers, "a.docx", buf.getvalue(),
                 "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    assert r.status_code == 200
    assert "Hola Word" in r.json()["texto"]


def test_extraer_bin(client, auth_headers):
    r = _extraer(client, auth_headers, "a.bin", b"\x00\x01\x02")
    assert r.status_code == 422


def test_extraer_muy_grande(client, auth_headers, monkeypatch):
    monkeypatch.setattr(main, "JACOBO_MAX_ARCHIVO", 5)
    r = _extraer(client, auth_headers, "a.bin", b"x" * 50)
    assert r.status_code == 413


def test_extraer_sin_token(client):
    r = client.post("/jacobo/extraer", files={"archivo": ("a.txt", io.BytesIO(b"hola"), "text/plain")})
    assert r.status_code in (401, 403)


# 10. GET /jacobo/modelos
def test_modelos_ok(client, auth_headers, monkeypatch):
    monkeypatch.setattr(jacobo, "JACOBO_URL", "http://jacobo.test/v1")
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", "x")
    resp = FakeResponse({"data": [{"id": "qwen3.8-27b"}]})
    resp.ok = True
    resp.status_code = 200
    monkeypatch.setattr(main.requests, "get", lambda *a, **k: resp)
    r = client.get("/jacobo/modelos", headers=auth_headers)
    assert r.status_code == 200
    datos = r.json()
    assert datos["jacobo"]["encendido"] is True
    assert "qwen3.8-27b" in datos["jacobo"]["modelos"]
    assert isinstance(datos["openai"], list)
    assert main.JARVIS_MODEL_ACCION in datos["openai"]
    assert datos["esfuerzos"] == ["rapido", "pensar", "a_fondo"]


def test_modelos_caida(client, auth_headers, monkeypatch):
    monkeypatch.setattr(jacobo, "JACOBO_URL", "http://jacobo.test/v1")
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", "x")

    def _boom(*a, **k):
        raise requests.ConnectionError("no hay red")

    monkeypatch.setattr(main.requests, "get", _boom)
    r = client.get("/jacobo/modelos", headers=auth_headers)
    assert r.status_code == 200
    datos = r.json()
    assert datos["jacobo"]["encendido"] is False
    assert datos["jacobo"]["modelos"] == [jacobo.JACOBO_MODELO]


# Velocidad de escritura
def test_tokens_por_segundo_suma_las_llamadas_del_turno():
    t = [{"predicted_n": 100, "predicted_ms": 1000.0}, None, {"predicted_n": 300, "predicted_ms": 2000.0},
         {"predicted_n": 0, "predicted_ms": 0}]
    assert jacobo.tokens_por_segundo(t) == 133.3
    assert jacobo.tokens_por_segundo([None, {}]) is None


def test_fin_dice_los_tokens_por_segundo(client, auth_headers, monkeypatch):
    m = _mensaje("Hola")
    m.timings = {"predicted_n": 70, "predicted_ms": 500.0}
    _jacobo_cliente(monkeypatch, [m])
    assert _fin(_req(client, auth_headers, {"mensaje": "hola", "motor": "jacobo"}))["tokens_s"] == 140.0


def test_jacobo_se_ve_escribir(client, auth_headers, monkeypatch):
    m = _mensaje("Aquí tiene su Tetris, señor.")
    m.timings = {"predicted_n": 70, "predicted_ms": 500.0}
    m.reasoning_content = "un tablero de 10x20"
    falso = _jacobo_cliente(monkeypatch, [m])
    ev = _eventos(_req(client, auth_headers, {"mensaje": "un tetris", "motor": "jacobo", "esfuerzo": "pensar"}))
    textos = [d for t, d in ev if t == "texto"]
    assert textos[0] == {"delta": "", "nuevo": True}
    assert "".join(d["delta"] for d in textos) == "Aquí tiene su Tetris, señor."
    assert textos[1]["tokens_s"] == 140.0
    assert [d["delta"] for t, d in ev if t == "pensando"] == ["un tablero de 10x20"]
    assert ev[-1][0] == "fin" and ev[-1][1]["respuesta"] == "Aquí tiene su Tetris, señor."
    assert falso.recibido[0]["extra_body"]["timings_per_token"] is True
    # Sitio para pensar Y para el programa entero.
    assert falso.recibido[0]["max_tokens"] == main.JACOBO_MAX_TOKENS + jacobo.ESFUERZOS["pensar"]


def test_openai_en_la_sala_sigue_de_una_pieza(client, auth_headers, monkeypatch):
    falso = _con_modelo(monkeypatch, [_mensaje("Hola")])
    ev = _eventos(_req(client, auth_headers, {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini"}))
    assert not [t for t, _ in ev if t == "texto"]
    assert ev[-1][1]["respuesta"] == "Hola"
    assert not (falso and falso.recibido[0].get("stream"))


def test_fin_sin_tiempos_no_inventa_velocidad(client, auth_headers, monkeypatch):
    _con_modelo(monkeypatch, [_mensaje("Hola")])
    datos = _fin(_req(client, auth_headers, {"mensaje": "hola", "motor": "openai", "modelo": "gpt-5-mini"}))
    assert "tokens_s" not in datos
