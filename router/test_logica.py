"""Tests de la lógica pura del router. `python -m pytest router -q`."""
import json
import os

import logica


def _l(d):
    return json.dumps(d)


def test_validar_pedido_limpia_y_recorta():
    p, e = logica.validar_pedido({"texto": "  hola  ", "modo": "auto", "proyecto": "HomeLab",
                                  "historial": [{"rol": "user", "texto": "a"}, {"rol": "system", "texto": "x"},
                                                {"rol": "assistant", "texto": " "}]}, ["HomeLab"])
    assert e is None
    assert p["texto"] == "hola"
    assert p["historial"] == [{"rol": "user", "texto": "a"}]


def test_validar_pedido_rechaza():
    assert logica.validar_pedido({"texto": ""}, [])[1]
    assert logica.validar_pedido({"texto": "x", "modo": "sonnet"}, [])[1]
    assert logica.validar_pedido({"texto": "x", "proyecto": "../etc"}, ["HomeLab"])[1]
    assert logica.validar_pedido({"texto": "x", "sesion_claude": "; rm -rf"}, [])[1]


def test_listar_proyectos_solo_repos(tmp_path):
    (tmp_path / "Uno" / ".git").mkdir(parents=True)
    (tmp_path / "suelto").mkdir()
    (tmp_path / ".oculto" / ".git").mkdir(parents=True)
    assert logica.listar_proyectos(str(tmp_path)) == ["Uno"]
    assert logica.listar_proyectos(str(tmp_path / "no-existe")) == []


def test_leer_decision():
    bien = _l({"structured_output": {"ruta": "qwen", "motivo": "pregunta corta"}})
    assert logica.leer_decision(bien) == {"ruta": "qwen", "motivo": "pregunta corta"}
    # Lo que no se entiende va a Opus: es la opción segura.
    assert logica.leer_decision("no es json")["ruta"] == "opus"
    assert logica.leer_decision(_l({"structured_output": {"ruta": "gpt"}}))["ruta"] == "opus"


def test_comando_decidir_sin_herramientas():
    args = logica.comando_decidir("claude", "haiku", "hola", "")
    assert args[args.index("--tools") + 1] == ""
    assert "--strict-mcp-config" in args
    assert args[-1].endswith("hola")


def test_comando_jefe_sin_terminal_ni_web():
    args = logica.comando_jefe("claude", "claude-opus-5-5", "high", "/tmp/mcp.json", "")
    permitidas = args[args.index("--allowedTools") + 1].split(",")
    assert "Bash" not in permitidas and "WebFetch" not in permitidas and "WebSearch" not in permitidas
    assert all(not h.startswith("Bash(") or h.startswith("Bash(git ") for h in permitidas)
    assert not any("push" in h for h in permitidas)
    assert json.loads(args[args.index("--settings") + 1])["includeCoAuthoredBy"] is False
    assert args[args.index("--permission-mode") + 1] == "dontAsk"
    assert "--resume" not in args
    con = logica.comando_jefe("claude", "m", "high", "/tmp/mcp.json", "0" * 8 + "-0000-0000-0000-" + "0" * 12)
    assert con[con.index("--resume") + 1].startswith("00000000")


def test_cuerpo_qwen_ranura_y_sin_pensar():
    c = logica.cuerpo_qwen("q", 2, [{"rol": "user", "texto": "a"}, {"rol": "assistant", "texto": "b"}], "c")
    assert c["id_slot"] == 2
    assert c["chat_template_kwargs"] == {"enable_thinking": False}
    assert [m["role"] for m in c["messages"]] == ["system", "user", "assistant", "user"]


def test_eventos_qwen():
    lineas = [b'data: {"choices":[{"delta":{"content":"Ho"}}]}', "data: ", "basura",
              'data: {"choices":[{"delta":{"content":"la"}}],"timings":{"predicted_n":2,"predicted_per_second":30.44}}',
              "data: [DONE]"]
    evs = list(logica.eventos_qwen(lineas))
    assert [e["texto"] for e in evs if e["tipo"] == "texto"] == ["Ho", "la"]
    assert evs[-1] == {"tipo": "_tiempos", "tokens": 2, "tps": 30.4}


def test_prompt_jefe_lleva_contexto_si_no_reanuda():
    h = [{"rol": "user", "texto": "pregunta"}, {"rol": "assistant", "texto": "respuesta de Qwen"}]
    assert logica.prompt_jefe("sigue", h, reanuda=True) == "sigue"
    p = logica.prompt_jefe("sigue", h, reanuda=False)
    assert "respuesta de Qwen" in p and p.endswith("sigue")


def test_describir_herramienta():
    d = logica.describir_herramienta
    assert d("mcp__cuadrilla__encargar", {"titulo": "tests de fechas", "pensar": True}) == \
        "Encarga a Qwen (pensando): tests de fechas"
    assert d("mcp__cuadrilla__aplicar", {}) == "Aplica el trabajo de Qwen"
    assert d("Read", {"file_path": "/home/x/repo/backend/main.py"}) == "Lee main.py"
    assert d("Edit", {"file_path": "C:\\a\\b.py"}) == "Edita b.py"
    assert d("Rara", {}) == "Rara"


def test_eventos_jefe_de_una_sesion_real():
    """Formato visto el 2026-12-06 con Claude Code 2.1.335 (`muestra` de una lectura)."""
    lineas = [
        _l({"type": "system", "subtype": "init", "session_id": "s-1"}),
        _l({"type": "stream_event", "event": {"type": "message_start"}}),
        _l({"type": "stream_event", "event": {"type": "content_block_start", "content_block": {"type": "thinking"}}}),
        _l({"type": "stream_event", "event": {"type": "content_block_delta", "delta": {"type": "thinking_delta", "thinking": ""}}}),
        _l({"type": "assistant", "message": {"content": [
            {"type": "tool_use", "id": "t1", "name": "Read", "input": {"file_path": "/r/prueba.txt"}}]}}),
        _l({"type": "user", "message": {"content": [
            {"type": "tool_result", "tool_use_id": "t1", "content": "1\thola mundo"}]}}),
        _l({"type": "stream_event", "event": {"type": "message_start"}}),
        _l({"type": "stream_event", "event": {"type": "content_block_start", "content_block": {"type": "text"}}}),
        _l({"type": "stream_event", "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "Pone "}}}),
        _l({"type": "stream_event", "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "hola."}}}),
        "no es json",
        _l({"type": "result", "subtype": "success", "result": "Pone hola.", "session_id": "s-1",
            "total_cost_usd": 0.01, "num_turns": 2}),
        _l({"type": "system", "subtype": "task_summary"}),
    ]
    evs = list(logica.eventos_jefe(lineas))
    tipos = [e["tipo"] for e in evs]
    assert tipos == ["_sesion", "mensaje", "pensando", "herramienta", "herramienta_fin",
                     "mensaje", "texto", "texto", "fin"]
    assert evs[3]["detalle"] == "Lee prueba.txt"
    assert evs[4]["resumen"] == "1\thola mundo" and not evs[4]["error"]
    assert evs[-1]["respuesta"] == "Pone hola." and evs[-1]["sesion_claude"] == "s-1"


def test_eventos_jefe_error():
    evs = list(logica.eventos_jefe([_l({"type": "result", "subtype": "error_max_turns", "is_error": True})]))
    assert evs == [{"tipo": "error", "error": "error_max_turns"}]


def test_config_mcp():
    c = logica.config_mcp("/py", "/c.py")
    assert c["mcpServers"]["cuadrilla"]["command"] == "/py"
    assert os.path.basename(c["mcpServers"]["cuadrilla"]["args"][0]) == "c.py"
