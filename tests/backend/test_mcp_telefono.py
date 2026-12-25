"""El servidor MCP que Jarvis-Claude (la sesión de `caja`) consume por teléfono.

Aquí el backend es SERVIDOR, no cliente: expone una lista blanca cerrada de
`_JARVIS_HERRAMIENTAS` sobre Streamable HTTP / JSON-RPC 2.0. Lo que se comprueba es que
la lista blanca es de verdad cerrada (nada de `desplegar`, `mcp_*`, `cobrar_entrenamiento`...) y
que la confirmación hablada reusa el mismo `_jarvis_confirma` que el chat de GPT: una
herramienta que la exige se rechaza, no se ejecuta porque venga de una llamada.
"""
import pytest

import main

TOKEN = {"Authorization": "Bearer mcp-telefono-token"}


@pytest.fixture(autouse=True)
def _configurado(monkeypatch):
    monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", "mcp-telefono-token")


def _initialize(client):
    r = client.post("/mcp/telefono",
                    json={"jsonrpc": "2.0", "id": 0, "method": "initialize",
                          "params": {"protocolVersion": "2025-06-18",
                                    "capabilities": {},
                                    "clientInfo": {"name": "test", "version": "1"}}},
                    headers=TOKEN)
    return r


class TestAuth:
    def test_sin_token_da_401(self, client):
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 0, "method": "tools/list"})
        assert r.status_code == 401

    def test_con_token_incorrecto_da_401(self, client):
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 0, "method": "tools/list"},
                        headers={"Authorization": "Bearer malo"})
        assert r.status_code == 401

    def test_sin_token_un_cuerpo_enorme_no_se_llega_a_cargar(self, client):
        """Invariante 8 de CLAUDE.md: la auth va antes de tocar el cuerpo.

        Un desconocido sin token manda un cuerpo mayor que `MAX_TELEFONO_BYTES` — si el
        backend lo cargara en memoria antes de comprobar el token (como pasaba con
        `body: dict = Body(...)`), esto daría 413, no 401.
        """
        enorme = b"1" * (main.MAX_TELEFONO_BYTES + 1)
        r = client.post("/mcp/telefono", content=enorme,
                        headers={"Content-Type": "application/json"})
        assert r.status_code == 401

    def test_con_token_un_cuerpo_enorme_da_413(self, client):
        """Con token válido, el cuerpo SÍ se acota (mismo invariante, ya del lado de
        alguien autenticado)."""
        enorme = b'{"a": "' + b"1" * main.MAX_TELEFONO_BYTES + b'"}'
        r = client.post("/mcp/telefono", content=enorme,
                        headers={**TOKEN, "Content-Type": "application/json"})
        assert r.status_code == 413


class TestHandshake:
    def test_initialize_devuelve_session_id_en_cabecera(self, client):
        r = _initialize(client)
        assert r.status_code == 200
        assert r.headers.get("mcp-session-id")
        assert r.json()["result"]["protocolVersion"]

    def test_sesion_desconocida_da_404(self, client):
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                        headers={**TOKEN, "Mcp-Session-Id": "no-existe"})
        assert r.status_code == 404


class TestToolsList:
    def test_respeta_la_lista_blanca(self, client):
        sesion = _initialize(client).headers["mcp-session-id"]
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        nombres = {t["name"] for t in r.json()["result"]["tools"]}
        # Están en la lista, pero nacen apagadas (GEMELO_DIR, PANTALLA) y así no se anuncian.
        assert nombres == main._MCP_SERVIDOR_HERRAMIENTAS - {"casa_gemelo", "ensenar"}
        for peligrosa in ("desplegar", "mcp_conectar", "mcp_usar",
                          "encargar_a_una_sesion", "responder_a_la_sesion",
                          "arreglar_revision", "cobrar_entrenamiento", "encargar_al_pc",
                          "leer_pagina", "turno_de_noche"):
            assert peligrosa not in nombres
        # Las del calendario sí están desde el 2026-10-13 (borrar, desde el 2026-10-15),
        # pero no se hacen por teléfono: se mandan al móvil con un botón (ver
        # test_confirmar_en_movil.py).
        assert main._MCP_SERVIDOR_CONFIRMA_EN_MOVIL <= nombres

    def test_solo_lectura_marca_readonlyhint(self, client):
        sesion = _initialize(client).headers["mcp-session-id"]
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        por_nombre = {t["name"]: t for t in r.json()["result"]["tools"]}
        assert por_nombre["agenda"]["annotations"]["readOnlyHint"] is True
        assert por_nombre["recordarme"]["annotations"]["readOnlyHint"] is False


class TestToolsCall:
    def _sesion(self, client):
        return _initialize(client).headers["mcp-session-id"]

    def test_ejecuta_una_de_solo_lectura(self, client, monkeypatch):
        # `_JARVIS_HERRAMIENTAS["agenda"]["fn"]` ya guarda la referencia a la función:
        # monkeypatchear `main._j_agenda` suelto no la sustituye ahí.
        monkeypatch.setitem(main._JARVIS_HERRAMIENTAS["agenda"], "fn",
                            lambda dias=1: {"eventos": ["reunión"]})
        sesion = self._sesion(client)
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                              "params": {"name": "agenda", "arguments": {"dias": 1}}},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        cuerpo = r.json()
        assert "error" not in cuerpo
        assert "reunión" in cuerpo["result"]["content"][0]["text"]

    def test_la_herramienta_no_corre_dentro_del_bucle_de_eventos(self, client, monkeypatch):
        """El endpoint es `async` y las herramientas hacen HTTP bloqueante: llamadas
        dentro del bucle, una agenda lenta de Graph congelaba el backend entero (el tick
        de HA, n8n, el dashboard) mientras duraba. Se comprueba que al ejecutarse NO
        hay un bucle de eventos corriendo en su hilo."""
        import asyncio

        en_el_bucle = []

        def _agenda(dias=1):
            try:
                asyncio.get_running_loop()
                en_el_bucle.append(True)
            except RuntimeError:
                en_el_bucle.append(False)
            return {"eventos": []}

        monkeypatch.setitem(main._JARVIS_HERRAMIENTAS["agenda"], "fn", _agenda)
        sesion = self._sesion(client)
        client.post("/mcp/telefono",
                    json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                          "params": {"name": "agenda", "arguments": {"dias": 1}}},
                    headers={**TOKEN, "Mcp-Session-Id": sesion})
        assert en_el_bucle == [False]

    def test_rechaza_una_que_exige_confirmacion(self, client):
        antes = len(main._ha_ordenes)
        sesion = self._sesion(client)
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                              "params": {"name": "casa_ordenar",
                                        "arguments": {"servicio": "lock.unlock",
                                                     "entidad": "lock.puerta"}}},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        cuerpo = r.json()
        assert "error" in cuerpo
        # Una cerradura no se abre sola porque se haya pedido por teléfono: ni siquiera
        # llega a encolarse la orden.
        assert len(main._ha_ordenes) == antes

    def test_ejecuta_sobre_dominio_no_sensible(self, client):
        sesion = self._sesion(client)
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                              "params": {"name": "casa_ordenar",
                                        "arguments": {"servicio": "light.turn_on",
                                                     "entidad": "light.salon"}}},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        cuerpo = r.json()
        assert "error" not in cuerpo
        assert cuerpo["result"]["content"][0]["text"]

    def test_herramienta_fuera_de_la_lista_blanca(self, client, monkeypatch):
        llamado = []
        monkeypatch.setattr(main, "_jarvis_despachar",
                            lambda *a, **k: llamado.append(a) or {})
        sesion = self._sesion(client)
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                              "params": {"name": "desplegar", "arguments": {}}},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        assert "error" in r.json()
        assert not llamado

    def test_metodo_desconocido(self, client):
        sesion = self._sesion(client)
        r = client.post("/mcp/telefono",
                        json={"jsonrpc": "2.0", "id": 1, "method": "algo/raro"},
                        headers={**TOKEN, "Mcp-Session-Id": sesion})
        assert "error" in r.json()


class TestListaBlancaEsCoherente:
    def test_toda_herramienta_expuesta_existe_de_verdad(self):
        assert main._MCP_SERVIDOR_HERRAMIENTAS <= set(main._JARVIS_HERRAMIENTAS)


class TestAjenoEnLaLlamada:
    """Lo que la anticipación aprende por teléfono (#346): una llamada que ya ha leído lo
    que dijo un tercero (`recados`) no enseña hábitos con lo que se pida después."""

    def _llamar(self, client, sesion, nombre, args, rpc_id):
        return client.post("/mcp/telefono", headers={**TOKEN, "Mcp-Session-Id": sesion},
                           json={"jsonrpc": "2.0", "id": rpc_id, "method": "tools/call",
                                 "params": {"name": nombre, "arguments": args}})

    def test_tras_leer_un_recado_el_resto_de_la_llamada_es_ajeno(self, client, monkeypatch):
        vistos = []

        def _despachar(nombre, argumentos, tras_ajeno=False):
            vistos.append((nombre, tras_ajeno))
            return {"ok": True}

        monkeypatch.setattr(main, "_jarvis_despachar", _despachar)
        monkeypatch.setattr(main, "_jarvis_confirma", lambda h, a: False)
        monkeypatch.setattr(main, "_mcp_telefono_sanear", lambda n, a, r: r)
        sesion = _initialize(client).headers["mcp-session-id"]
        otra = _initialize(client).headers["mcp-session-id"]
        assert "recados" in main._MCP_SERVIDOR_HERRAMIENTAS
        assert "musica_poner" in main._MCP_SERVIDOR_HERRAMIENTAS

        assert self._llamar(client, sesion, "musica_poner", {"que": "lofi"}, 1).status_code == 200
        assert self._llamar(client, sesion, "recados", {}, 2).status_code == 200
        assert self._llamar(client, sesion, "musica_poner", {"que": "lofi"}, 3).status_code == 200
        # Otra llamada no hereda lo leído en esta.
        assert self._llamar(client, otra, "musica_poner", {"que": "lofi"}, 4).status_code == 200
        assert vistos == [("musica_poner", False), ("recados", False),
                          ("musica_poner", True), ("musica_poner", False)]
