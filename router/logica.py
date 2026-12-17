"""La lógica pura del router (`router.py`): sin red, sin procesos, para poder probarla.

El router decide quién hace cada petición de la sección Router de Life Assistant:

- **qwen**: el Qwen de jacobo contesta directamente (gratis, sin cupo de Claude). Solo
  preguntas y respuestas: explicar, traducir, resumir, un fragmento de código.
- **opus**: Opus pensando hace de jefe. Mira el proyecto, decide qué hace él y qué le
  encarga a la cuadrilla de Qwen (uno o varios, pensando o no), revisa y aplica.

Decide Haiku con una sola pregunta, «¿hace falta jefe?», porque es la que se acierta: los
detalles (cuántas piezas, si Qwen debe pensar) los decide mejor Opus con el código delante.
Ver docs/ROUTER.md.
"""
import json
import os
import re

RUTAS = ("qwen", "opus")
MODOS = ("auto",) + RUTAS

_ID = re.compile(r"^[0-9a-f]{12}$")
_PROYECTO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

SISTEMA_DECIDIR = """Eres el router de trabajo de Mikel. Lees su petición y decides quién la hace.
No la resuelves: solo eliges ruta.

- qwen: Qwen3.8-27B en un servidor de casa. Gratis, rápido, sin herramientas: no ve ficheros,
  no ejecuta nada, no tiene internet ni sabe nada de los sistemas de Mikel. Vale para
  preguntas y respuestas autocontenidas: explicar un concepto o un fragmento que viene en el
  mensaje, traducir, resumir un texto pegado, un regex, una función suelta con contrato
  claro, un JSON, una consulta SQL, ideas rápidas.
- opus: Opus 5.5 pensando, como jefe, con acceso al proyecto y a una cuadrilla de Qwen a la
  que encarga lo mecánico. Todo lo demás: lo que haya que hacer en ficheros del proyecto
  (crear, cambiar, revisar, depurar), diseño o arquitectura, requisitos ambiguos, un fallo de
  causa desconocida, seguridad, lo que dependa de contexto que Qwen no tiene, y donde un
  error se notaría y costaría arreglarlo.

Ante la duda, opus."""

ESQUEMA_DECIDIR = {
    "type": "object",
    "properties": {
        "ruta":   {"type": "string", "enum": list(RUTAS)},
        "motivo": {"type": "string", "description": "Una frase corta en español, sin tratamiento."},
    },
    "required": ["ruta", "motivo"],
    "additionalProperties": False,
}

SISTEMA_QWEN = ("Eres Jacobo, el Qwen de casa de Mikel. Responde en español de España, directo y "
                "conciso, con Markdown cuando ayude. Si te piden código, dalo completo y correcto. "
                "No tienes herramientas: si algo exige ver ficheros o datos que no están en la "
                "conversación, dilo en una línea.")

SISTEMA_JEFE = """Trabajas desde la sección Router de Life Assistant: Mikel te escribe desde el
navegador y ve en vivo lo que haces. Eres el jefe de obra: piensas, decides y respondes de lo
que se entrega. Tienes la cuadrilla (MCP `cuadrilla`): programadores Qwen3.8-27B en jacobo,
gratis, ~29 t/s.

Cuándo delegar y cuándo no:
- Lo mecánico y bien delimitado (tests, funciones con contrato claro, documentación, la misma
  transformación en muchos sitios, refactors locales) se encarga a Qwen con `encargar`: cuesta
  cero y te ahorra cupo. Varias piezas independientes, con archivos distintos, van en encargos
  separados y se hacen en paralelo.
- Diseño, depuración de causa desconocida, cambios pequeños y todo lo que exija criterio lo
  haces tú: encargar algo de diez líneas cuesta más que escribirlo.
- Los Qwen de la cuadrilla piensan al máximo por defecto: aciertan más (24/28 en código frente
  a 19/28), pero una pieza puede tardar de 10 a 50 minutos. Vuelve a llamar a `esperar` si se
  acaba el tiempo. `pensar=False` solo si Mikel tiene prisa.
- La cuadrilla trabaja en una copia del ÚLTIMO COMMIT: no ve lo que hay sin commitear (ni
  tus ediciones de esta sesión). Encarga primero lo que no dependa de tus cambios; si una pieza
  depende de algo que acabas de escribir, descríbele la interfaz en las instrucciones o hazla tú.
- Revisa siempre con `resultado` antes de `aplicar`; pide `corregir` si hace falta. Si la
  cuadrilla falla después de sus rondas, hazlo tú y dilo en una línea.

Reglas de esta sesión: no hay terminal (solo git: leer, ramas, add y commit), ni internet, ni
push. Lo que hagas queda en el repositorio local de caja, sin publicar: dilo al terminar. Commit
solo si Mikel lo pide, en minúscula y con el estilo del repositorio, sin trailers. Si no hay
proyecto elegido y la tarea lo necesita, pide que elija uno en el selector.

Al acabar: qué has hecho tú, qué ha hecho cada Qwen, y qué queda (en pocas líneas, de usted,
llamándole «señor»)."""

# Lo que el jefe puede tocar. Sin terminal salvo git de lectura y sin web: lo que lee el jefe
# acaba en encargos a la cuadrilla, y la cuadrilla ejecuta las comprobaciones en caja. Una
# página web con texto preparado no debe poder llegar a un comando en la máquina que lo
# aloja todo.
HERRAMIENTAS_JEFE = ("mcp__cuadrilla", "Read", "Grep", "Glob", "Edit", "Write", "TodoWrite",
                     "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)",
                     "Bash(git show:*)", "Bash(git branch:*)", "Bash(git add:*)",
                     "Bash(git commit:*)", "Bash(git switch:*)", "Bash(git checkout -b:*)")

# Los commits van en nombre de Mikel, sin rastro de la herramienta (CLAUDE.md, «Autoría»).
AJUSTES_JEFE = {"includeCoAuthoredBy": False, "attribution": {"commit": "", "pr": ""}}


def id_valido(tid: str) -> bool:
    return bool(_ID.match(str(tid or "")))


def proyecto_valido(nombre: str) -> bool:
    return bool(_PROYECTO.match(str(nombre or ""))) and nombre not in (".", "..")


def listar_proyectos(raiz: str) -> list:
    """Las carpetas de `raiz` que son repositorios git, por nombre."""
    try:
        nombres = sorted(os.listdir(raiz), key=str.lower)
    except OSError:
        return []
    return [n for n in nombres if proyecto_valido(n)
            and os.path.isdir(os.path.join(raiz, n, ".git"))]


def validar_pedido(cuerpo: dict, proyectos: list) -> tuple:
    """(pedido limpio, None) o (None, error)."""
    if not isinstance(cuerpo, dict):
        return None, "cuerpo no válido"
    texto = str(cuerpo.get("texto") or "").strip()
    if not texto:
        return None, "falta el texto"
    if len(texto) > 60000:
        return None, "el texto es demasiado largo"
    modo = str(cuerpo.get("modo") or "auto")
    if modo not in MODOS:
        return None, "modo no válido"
    proyecto = str(cuerpo.get("proyecto") or "")
    if proyecto and proyecto not in proyectos:
        return None, f"no conozco el proyecto «{proyecto[:40]}»"
    sesion = str(cuerpo.get("sesion_claude") or "")
    if sesion and not re.match(r"^[0-9a-f-]{36}$", sesion):
        return None, "sesión no válida"
    historial = []
    for t in (cuerpo.get("historial") or [])[-12:]:
        if isinstance(t, dict) and t.get("rol") in ("user", "assistant") and str(t.get("texto") or "").strip():
            historial.append({"rol": t["rol"], "texto": str(t["texto"])[:20000]})
    return {"texto": texto, "modo": modo, "proyecto": proyecto,
            "sesion_claude": sesion, "historial": historial}, None


def prompt_decidir(texto: str, proyecto: str) -> str:
    donde = f"Proyecto abierto: {proyecto}." if proyecto else "Sin proyecto abierto."
    return f"{donde}\n\nPetición:\n{texto[:8000]}"


def comando_decidir(claude: str, modelo: str, texto: str, proyecto: str) -> list:
    return [claude, "-p", "--model", modelo, "--effort", "low", "--tools", "",
            "--strict-mcp-config", "--no-session-persistence",
            "--system-prompt", SISTEMA_DECIDIR, "--json-schema", json.dumps(ESQUEMA_DECIDIR),
            "--output-format", "json", prompt_decidir(texto, proyecto)]


def leer_decision(salida: str) -> dict:
    """La decisión de Haiku. Si no se entiende, Opus: es la opción segura."""
    try:
        d = json.loads(salida or "{}")
        out = d.get("structured_output") or {}
        if out.get("ruta") in RUTAS:
            return {"ruta": out["ruta"], "motivo": str(out.get("motivo") or "")[:200]}
    except (json.JSONDecodeError, AttributeError, TypeError):
        pass
    return {"ruta": "opus", "motivo": "el router no ha contestado bien; por si acaso, Opus"}


def cuerpo_qwen(modelo: str, ranura: int, historial: list, texto: str) -> dict:
    mensajes = [{"role": "system", "content": SISTEMA_QWEN}]
    mensajes += [{"role": t["rol"], "content": t["texto"]} for t in historial]
    mensajes.append({"role": "user", "content": texto})
    return {"model": modelo, "messages": mensajes, "stream": True, "temperature": 0.3,
            "max_tokens": 8192, "id_slot": ranura, "cache_prompt": True,
            "chat_template_kwargs": {"enable_thinking": False}}


def eventos_qwen(lineas):
    """De las líneas SSE de llama-server a nuestros eventos. Pura."""
    for linea in lineas:
        if isinstance(linea, bytes):
            linea = linea.decode("utf-8", "replace")
        linea = linea.strip()
        if not linea.startswith("data: ") or linea == "data: [DONE]":
            continue
        try:
            d = json.loads(linea[6:])
        except json.JSONDecodeError:
            continue
        for c in d.get("choices") or []:
            delta = c.get("delta") or {}
            if delta.get("reasoning_content"):
                yield {"tipo": "pensando", "texto": delta["reasoning_content"]}
            if delta.get("content"):
                yield {"tipo": "texto", "texto": delta["content"]}
        if d.get("timings"):
            tm = d["timings"]
            yield {"tipo": "_tiempos", "tokens": tm.get("predicted_n"),
                   "tps": round(float(tm.get("predicted_per_second") or 0), 1)}


def prompt_jefe(texto: str, historial: list, reanuda: bool) -> str:
    """Lo que recibe Opus. Si no reanuda su sesión (la conversación empezó con Qwen), lleva
    lo hablado delante para que no empiece a ciegas."""
    if reanuda or not historial:
        return texto
    previo = "\n\n".join(f"{'Mikel' if t['rol'] == 'user' else 'Asistente'}: {t['texto'][:4000]}"
                         for t in historial[-8:])
    return f"Conversación hasta ahora (para contexto):\n\n{previo}\n\n---\n\nAhora pide:\n{texto}"


def comando_jefe(claude: str, modelo: str, esfuerzo: str, mcp: str, sesion: str) -> list:
    args = [claude, "-p", "--model", modelo, "--effort", esfuerzo,
            "--settings", json.dumps(AJUSTES_JEFE),
            "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--strict-mcp-config", "--mcp-config", mcp,
            "--allowedTools", ",".join(HERRAMIENTAS_JEFE),
            "--permission-mode", "dontAsk",
            "--append-system-prompt", SISTEMA_JEFE]
    if sesion:
        args += ["--resume", sesion]
    return args


def config_mcp(python: str, script: str) -> dict:
    return {"mcpServers": {"cuadrilla": {"type": "stdio", "command": python, "args": [script]}}}


def _base(nombre: str) -> str:
    return os.path.basename(str(nombre or "").replace("\\", "/")) or str(nombre or "")


def describir_herramienta(nombre: str, entrada: dict) -> str:
    """Lo que ve Mikel en la línea de actividad: qué hace, en castellano."""
    e = entrada if isinstance(entrada, dict) else {}
    corto = nombre.removeprefix("mcp__cuadrilla__")
    if nombre.startswith("mcp__cuadrilla__"):
        titulo = str(e.get("titulo") or e.get("instrucciones") or "")[:90]
        pensar = " (pensando)" if e.get("pensar") else ""
        return {
            "encargar":   f"Encarga a Qwen{pensar}: {titulo}" if titulo else f"Encarga a Qwen{pensar}",
            "esperar":    "Espera a la cuadrilla",
            "estado":     "Mira cómo va la cuadrilla",
            "resultado":  "Revisa lo que ha hecho Qwen",
            "corregir":   "Pide a Qwen que corrija",
            "aplicar":    "Aplica el trabajo de Qwen",
            "descartar":  "Descarta un trabajo de Qwen",
            "cancelar":   "Cancela un encargo",
            "qwen_estado": "Mira si Qwen está libre",
        }.get(corto, f"Cuadrilla: {corto}")
    if nombre == "Read":
        return f"Lee {_base(e.get('file_path'))}"
    if nombre in ("Edit", "MultiEdit"):
        return f"Edita {_base(e.get('file_path'))}"
    if nombre == "Write":
        return f"Escribe {_base(e.get('file_path'))}"
    if nombre == "Grep":
        return f"Busca «{str(e.get('pattern') or '')[:50]}»"
    if nombre == "Glob":
        return f"Lista {str(e.get('pattern') or '')[:60]}"
    if nombre == "Bash":
        return f"$ {str(e.get('command') or '')[:80]}"
    if nombre == "TodoWrite":
        return "Organiza el plan"
    return nombre


def _texto_resultado(contenido) -> str:
    if isinstance(contenido, str):
        return contenido
    if isinstance(contenido, list):
        return " ".join(str(b.get("text") or "") for b in contenido if isinstance(b, dict))
    return ""


def eventos_jefe(lineas):
    """De `claude -p --output-format stream-json --include-partial-messages` a nuestros
    eventos. Pura. Los deltas de texto salen según llegan; las herramientas, con su entrada
    completa (el mensaje `assistant` entero), para poder decir qué fichero o qué encargo."""
    pensando = False
    for linea in lineas:
        try:
            d = json.loads(linea)
        except (json.JSONDecodeError, TypeError):
            continue
        if not isinstance(d, dict):
            continue
        tipo = d.get("type")
        if tipo == "system" and d.get("subtype") == "init":
            yield {"tipo": "_sesion", "sesion_claude": d.get("session_id") or ""}
        elif tipo == "stream_event":
            e = d.get("event") or {}
            et = e.get("type")
            if et == "message_start":
                yield {"tipo": "mensaje"}
            elif et == "content_block_start":
                bloque = (e.get("content_block") or {}).get("type")
                if bloque == "thinking" and not pensando:
                    pensando = True
                    yield {"tipo": "pensando", "texto": ""}
                elif bloque != "thinking":
                    pensando = False
            elif et == "content_block_delta":
                delta = e.get("delta") or {}
                if delta.get("type") == "text_delta" and delta.get("text"):
                    yield {"tipo": "texto", "texto": delta["text"]}
                elif delta.get("type") == "thinking_delta" and delta.get("thinking"):
                    yield {"tipo": "pensando", "texto": delta["thinking"]}
        elif tipo == "assistant":
            for b in (d.get("message") or {}).get("content") or []:
                if isinstance(b, dict) and b.get("type") == "tool_use":
                    nombre = str(b.get("name") or "")
                    yield {"tipo": "herramienta", "id": str(b.get("id") or ""), "nombre": nombre,
                           "detalle": describir_herramienta(nombre, b.get("input") or {})}
        elif tipo == "user":
            for b in (d.get("message") or {}).get("content") or []:
                if isinstance(b, dict) and b.get("type") == "tool_result":
                    yield {"tipo": "herramienta_fin", "id": str(b.get("tool_use_id") or ""),
                           "error": bool(b.get("is_error")),
                           "resumen": _texto_resultado(b.get("content")).strip()[:400]}
        elif tipo == "result":
            if d.get("is_error") or d.get("subtype") != "success":
                yield {"tipo": "error", "error": str(d.get("result") or d.get("subtype") or "error")[:400]}
            else:
                yield {"tipo": "fin", "respuesta": str(d.get("result") or "").strip(),
                       "sesion_claude": d.get("session_id") or "",
                       "coste_usd": d.get("total_cost_usd"), "turnos": d.get("num_turns")}
            return
