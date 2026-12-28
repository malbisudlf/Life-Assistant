"""Ninguna ruta puede nacer abierta.

Recorre TODAS las rutas de la app sin credenciales, y con unas inventadas, y exige que
rechacen. Las que no pueden pedir una nuestra (las llama un navegador o un servicio de
fuera) están en `ABIERTAS` con el código que dan y su motivo: una ruta nueva sin
autenticar hace fallar este fichero hasta que alguien escriba ahí por qué.
"""
import re

import pytest
from fastapi.routing import APIRoute
from starlette.routing import WebSocketRoute

import main

UUID = "00000000-0000-4000-8000-000000000000"
RECHAZO = {401, 403}

# (método, ruta) → (códigos que da sin credenciales, por qué no pide una nuestra).
ABIERTAS = {
    ("GET", "/"): ({200}, "comprobación de vida; no dice nada de nadie"),
    ("POST", "/auth/password"): ({401, 422}, "es la que da la sesión; con su límite de intentos"),
    ("GET", "/auth/callback"): ({403, 422}, "la llama Microsoft; la prueba es el `state` firmado"),
    ("GET", "/auth/enablebanking/callback"): ({403, 422}, "la llama el banco; `state` firmado"),
    ("POST", "/alexa"): ({404}, "la firma Amazon; sin skill configurado no existe"),
    ("GET", "/pantalla"): ({404}, "apagada no existe; encendida, la página va sin datos"),
    ("POST", "/pantalla/entrar"): ({404}, "apagada no existe; encendida, 401 sin billete"),
    ("GET", "/pantalla/estado"): ({404}, "apagada no existe; encendida, 401 sin pase"),
    ("GET", "/pantalla/imagen/{n}"): ({404}, "apagada no existe; encendida, 401 sin pase"),
    ("GET", "/escritorio/instalar.ps1"): ({404}, "solo en otras cuentas; el guion no lleva ninguna llave"),
}

# WebSockets: no caben en el recorrido HTTP; cada uno, con quién lo prueba.
WEBSOCKETS = {
    "/voz/oido": "JWT en el primer mensaje",
    "/pc/enlace": "JWT en el primer mensaje; test_panel_cuentas.py",
    "/telefono/media": "contexto firmado de una llamada",
}


def _rutas():
    return sorted((m, r.path) for r in main.app.routes if isinstance(r, APIRoute)
                  for m in r.methods if m != "HEAD")


def _url(ruta):
    """La ruta con ids con pinta de buenos: un 422 por el id taparía que falta la llave."""
    def valor(m):
        return "0" if m.group(1).split(":")[0] == "n" else UUID
    return re.sub(r"\{([^}]+)\}", valor, ruta)


def _ejemplo(esquema, defs):
    """Un valor que cumpla un esquema de OpenAPI: lo justo para que un cuerpo mal formado
    no conteste 422 antes de que la ruta mire la llave."""
    if "$ref" in esquema:
        esquema = defs[esquema["$ref"].rsplit("/", 1)[-1]]
    for junta in ("anyOf", "allOf", "oneOf"):
        if junta in esquema:
            return _ejemplo(esquema[junta][0], defs)
    if "enum" in esquema:
        return esquema["enum"][0]
    if "const" in esquema:
        return esquema["const"]
    tipo = esquema.get("type")
    if tipo == "object" or "properties" in esquema:
        campos = esquema.get("properties", {})
        return {k: _ejemplo(campos.get(k, {}), defs) for k in esquema.get("required", [])}
    if tipo == "array":
        return [_ejemplo(esquema.get("items", {}), defs)] * esquema.get("minItems", 0)
    if tipo in ("integer", "number"):
        return esquema.get("minimum", 1)
    if tipo == "boolean":
        return False
    formatos = {"date": "2026-01-05", "date-time": "2026-01-05T10:00:00+00:00"}
    if esquema.get("format") in formatos:
        return formatos[esquema["format"]]
    if re.match(esquema.get("pattern", ""), UUID):
        return UUID[:esquema.get("maxLength", 36)]
    return "a" * max(1, esquema.get("minLength", 1))


def _pedir(cliente, api, metodo, ruta, cabeceras):
    operacion = api["paths"][ruta][metodo.lower()]
    defs = api.get("components", {}).get("schemas", {})
    query = {p["name"]: _ejemplo(p["schema"], defs) for p in operacion.get("parameters", [])
             if p["in"] == "query" and p.get("required")}
    contenido = operacion.get("requestBody", {}).get("content", {}).get("application/json")
    cuerpo = _ejemplo(contenido["schema"], defs) if contenido else None
    return cliente.request(metodo, _url(ruta), params=query, headers=cabeceras,
                           json=cuerpo).status_code


@pytest.fixture
def api():
    return main.app.openapi()


@pytest.fixture
def cliente(mock_requests):
    from starlette.testclient import TestClient
    # Un fallo por dentro es un 500 en la lista, no una excepción que corte el recorrido.
    return TestClient(main.app, raise_server_exceptions=False)


def _tokens_de_servicio():
    return [n for n, v in vars(main).items() if isinstance(v, str) and n != "SECRET_KEY"
            and re.search(r"_(TOKEN|SECRET)$", n)]


@pytest.mark.parametrize("configurados", [True, False], ids=["con_llaves", "sin_llaves"])
@pytest.mark.parametrize("cabeceras", [
    {}, {"X-Auth-Token": "inventado"}, {"Authorization": "Bearer inventado"},
    {"X-Auth-Token": "contraseña".encode()},
], ids=["nada", "cabecera", "bearer", "con_acentos"])
def test_ninguna_ruta_nace_abierta(cliente, api, monkeypatch, configurados, cabeceras):
    for nombre in _tokens_de_servicio():
        monkeypatch.setattr(main, nombre, f"llave-de-prueba-{nombre}" if configurados else "")
    mal = []
    for metodo, ruta in _rutas():
        codigo = _pedir(cliente, api, metodo, ruta, cabeceras)
        if codigo not in ABIERTAS.get((metodo, ruta), (RECHAZO, ""))[0]:
            mal.append(f"{metodo} {ruta} → {codigo}")
    assert not mal, "Contestan a quien no trae credenciales:\n" + "\n".join(mal)


def test_las_excepciones_y_los_websockets_estan_al_dia():
    assert set(ABIERTAS) <= set(_rutas()), "ABIERTAS nombra una ruta que ya no existe"
    assert {r.path for r in main.app.routes if isinstance(r, WebSocketRoute)} == set(WEBSOCKETS)


def test_los_websockets_no_dejan_entrar_sin_credencial(client):
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/telefono/media?ctx=inventado") as ws:
            ws.receive_text()
    with client.websocket_connect("/voz/oido") as ws:
        ws.send_text('{"token": "inventado"}')
        with pytest.raises(WebSocketDisconnect):
            ws.receive_text()
