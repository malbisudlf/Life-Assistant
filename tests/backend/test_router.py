"""Tests de la sección Router: el backend valida, reenvía al router de caja y retransmite."""

import json

import requests

import main
from conftest import FakeResponse
from test_jarvis_voz import _eventos

URL = "http://172.17.0.1:3342"


class _Flujo:
    """La respuesta en streaming del router: una línea JSON por evento."""

    def __init__(self, eventos, status_code=200, corte=False):
        self.status_code = status_code
        self._lineas = [json.dumps(e) for e in eventos]
        self._corte = corte
        self.cerrada = False

    def iter_lines(self, decode_unicode=False):
        yield from self._lineas
        if self._corte:
            raise requests.ConnectionError("se fue")

    def json(self):
        return {}

    def close(self):
        self.cerrada = True


def _configurar(monkeypatch):
    monkeypatch.setattr(main, "ROUTER_URL", URL)
    monkeypatch.setattr(main, "ROUTER_TOKEN", "secreto")


def test_sin_token_de_usuario(client):
    assert client.post("/router/trabajos", json={"texto": "hola"}).status_code in (401, 403)
    assert client.get("/router/trabajos/abcdef012345/eventos").status_code in (401, 403)


def test_sin_configurar_503(client, auth_headers, monkeypatch):
    monkeypatch.setattr(main, "ROUTER_URL", "")
    r = client.post("/router/trabajos", headers=auth_headers, json={"texto": "hola"})
    assert r.status_code == 503
    assert "ROUTER_URL" in r.json()["detail"]


def test_estado_nunca_falla(client, auth_headers, monkeypatch):
    monkeypatch.setattr(main, "ROUTER_URL", "")
    r = client.get("/router/estado", headers=auth_headers)
    assert r.status_code == 200 and r.json()["router"] is False


def test_crear_reenvia_con_token(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    mock_requests.add("POST", "/trabajos", FakeResponse({"id": "abcdef012345"}))
    cuerpo = {"texto": "haz tests", "modo": "opus", "proyecto": "HomeLab",
              "historial": [{"rol": "user", "texto": "antes"}]}
    r = client.post("/router/trabajos", headers=auth_headers, json=cuerpo)
    assert r.status_code == 200 and r.json() == {"id": "abcdef012345"}
    (_, url, kw), = mock_requests.called("POST", "/trabajos")
    assert url == f"{URL}/trabajos"
    assert kw["headers"]["Authorization"] == "Bearer secreto"
    assert kw["json"]["modo"] == "opus" and kw["json"]["historial"][0]["rol"] == "user"


def test_crear_valida(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    malos = [{"texto": ""}, {"texto": "x", "modo": "sonnet"}, {"texto": "x", "proyecto": "../etc"},
             {"texto": "x", "sesion_claude": "$(id)"}, {"texto": "x", "historial": [{"rol": "system", "texto": "y"}]}]
    for cuerpo in malos:
        assert client.post("/router/trabajos", headers=auth_headers, json=cuerpo).status_code == 422, cuerpo
    assert not mock_requests.called("POST", "/trabajos")


def test_error_del_router_se_traduce(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    mock_requests.add("POST", "/trabajos", FakeResponse({"error": "no conozco el proyecto «X»"}, 400))
    r = client.post("/router/trabajos", headers=auth_headers, json={"texto": "x"})
    assert r.status_code == 400 and "no conozco" in r.json()["detail"]
    mock_requests.routes.clear()
    mock_requests.add("POST", "/trabajos", FakeResponse({"error": "token no válido"}, 401))
    r = client.post("/router/trabajos", headers=auth_headers, json={"texto": "x"})
    assert r.status_code == 502 and "token" in r.json()["detail"]


def test_router_caido_502(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)

    def caido(url, **kw):
        raise requests.ConnectionError("no")
    mock_requests.add("GET", "/proyectos", caido)
    r = client.get("/router/proyectos", headers=auth_headers)
    assert r.status_code == 502 and "no contesta" in r.json()["detail"]


def test_eventos_retransmite_y_traduce_latidos(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    flujo = _Flujo([{"n": 0, "tipo": "ruta", "ruta": "qwen", "motivo": "corta"},
                    {"tipo": "latido"},
                    {"n": 1, "tipo": "texto", "texto": "Ho"},
                    {"n": 2, "tipo": "fin", "respuesta": "Hola"},
                    {"n": 3, "tipo": "<script>"}])
    mock_requests.add("GET", "/eventos", lambda url, **kw: flujo)
    r = client.get("/router/trabajos/abcdef012345/eventos?desde=0", headers=auth_headers)
    assert r.status_code == 200
    assert ": latido" in r.text
    eventos = _eventos(type("R", (), {"text": r.text.replace(": latido\n\n", "")})())
    assert [t for t, _ in eventos] == ["ruta", "texto", "fin"]
    assert eventos[-1][1]["respuesta"] == "Hola" and eventos[-1][1]["n"] == 2
    assert flujo.cerrada
    (_, _, kw), = mock_requests.called("GET", "/eventos")
    assert kw["params"] == {"desde": 0} and kw["stream"] is True


def test_eventos_corte(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    mock_requests.add("GET", "/eventos", lambda url, **kw: _Flujo([{"n": 0, "tipo": "texto", "texto": "a"}], corte=True))
    r = client.get("/router/trabajos/abcdef012345/eventos", headers=auth_headers)
    assert [t for t, _ in _eventos(r)] == ["texto", "corte"]


def test_id_de_trabajo_validado(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    assert client.get("/router/trabajos/..%2Fproyectos/eventos", headers=auth_headers).status_code in (404, 422)
    assert client.post("/router/trabajos/ZZZ/cancelar", headers=auth_headers).status_code == 422
    assert not mock_requests.calls


def test_cancelar(client, auth_headers, monkeypatch, mock_requests):
    _configurar(monkeypatch)
    mock_requests.add("POST", "/cancelar", FakeResponse({"ok": True, "estado": "cancelado"}))
    r = client.post("/router/trabajos/abcdef012345/cancelar", headers=auth_headers)
    assert r.status_code == 200 and r.json()["estado"] == "cancelado"
