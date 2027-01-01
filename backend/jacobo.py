"""Cliente de Qwen en el servidor de casa (jacobo) para el bucle de herramientas.

Este módulo no importa nada del backend (ni `main`): solo stdlib y `openai`
(importado de forma perezosa dentro de las funciones).
"""

import json
import logging
import os
import re
import time
import unicodedata
from types import SimpleNamespace

log = logging.getLogger("jacobo")

# Configuración (se lee del módulo en cada llamada para poder parchearla en tests)
JACOBO_URL = os.getenv("JACOBO_URL", "").strip().rstrip("/")
JACOBO_CLAVE = os.getenv("JACOBO_CLAVE", "")
JACOBO_MODELO = os.getenv("JACOBO_MODELO", "qwen3.8-27b")
JACOBO_RANURA_CHAT = int(os.getenv("JACOBO_RANURA_CHAT", "0"))
JACOBO_RANURA_FONDO = int(os.getenv("JACOBO_RANURA_FONDO", "1"))
JACOBO_FONDO = os.getenv("JACOBO_FONDO", "1") == "1"
JACOBO_TIMEOUT = float(os.getenv("JACOBO_TIMEOUT", "300"))
JACOBO_TIMEOUT_FONDO = float(os.getenv("JACOBO_TIMEOUT_FONDO", "180"))
JACOBO_PAUSA_CAIDO = float(os.getenv("JACOBO_PAUSA_CAIDO", "600"))
_caido_hasta = 0.0

# Caché de clientes de OpenAI por (url, clave, timeout)
_clientes: dict = {}


def configurado() -> bool:
    """True si JACOBO_URL y JACOBO_CLAVE no están vacíos."""
    return bool(JACOBO_URL) and bool(JACOBO_CLAVE)


def es_qwen(modelo) -> bool:
    """True si el nombre del modelo empieza por 'qwen' (sin distinguir mayúsculas)."""
    return str(modelo or "").lower().startswith("qwen")


def parametros(techo: int, ranura: int | None = None) -> dict:
    """Parámetros de generación para Qwen (sin razonamiento, con caché de prompt)."""
    extra = {
        "chat_template_kwargs": {"enable_thinking": False},
        "cache_prompt": True,
    }
    if ranura is not None and ranura >= 0:
        extra["id_slot"] = ranura
    return {
        "max_tokens": techo,
        "temperature": 0.6,
        "top_p": 0.95,
        "extra_body": extra,
    }


def cliente(timeout: float | None = None):
    """Devuelve un cliente de OpenAI apuntando a jacobo (cacheado por url/clave/timeout)."""
    if not configurado():
        raise RuntimeError("jacobo no está configurado (JACOBO_URL y JACOBO_CLAVE)")
    import openai  # import perezoso
    import httpx  # import perezoso

    t = timeout or JACOBO_TIMEOUT
    clave = (JACOBO_URL, JACOBO_CLAVE, t)
    if clave not in _clientes:
        _clientes[clave] = openai.OpenAI(
            base_url=JACOBO_URL,
            api_key=JACOBO_CLAVE,
            timeout=httpx.Timeout(t, connect=5.0),
            max_retries=0,
        )
    return _clientes[clave]


# Qué herramientas ve Qwen. Por defecto TODAS (2027-01-01): Qwen4 lee a ~1.200 t/s y la ranura
# guarda lo leído, así que enseñarlas cuesta ~25 s la primera vez y nada después. En el examen,
# 99-101/125 con todas y 72/125 con el núcleo corto: en vez de buscar, tiraba de la primera que veía.
TODAS = "*"

# El núcleo corto (`JACOBO_NUCLEO=corto`), para modelos que leen despacio. Con Qwen3.8 (~200 t/s),
# 35 herramientas eran ~59 s por mensaje; con estas, el resto lo encuentra con buscar_herramientas.
NUCLEO = (
    "agenda", "clima", "buscar_en_internet", "casa_leer",
    "casa_ordenar", "guardar_idea", "whatsapp_chats", "estado_pc",
    # El catálogo (2026-12-02): «¿dónde está…?» es justo lo que Jacobo tiene que encontrar
    # a la primera, sin pasar por buscar_herramientas.
    "vida_buscar",
)


def nucleo_actual() -> tuple:
    """Núcleo efectivo según JACOBO_NUCLEO: vacío o «*» = todas, «corto» = NUCLEO, o una lista con comas."""
    crudo = os.getenv("JACOBO_NUCLEO", "").strip()
    if crudo == "corto":
        return NUCLEO
    return tuple(p.strip() for p in crudo.split(",") if p.strip()) or (TODAS,)

# Descripciones de herramientas reescritas por el taller contra el examen y revisadas por
# Mikel antes de entrar (docs/EVALS.md). Sin fichero, el esquema sale tal cual.
AJUSTES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "jacobo_ajustes.json")


def aplicar_ajustes(esquema: list, ruta: str | None = None) -> list:
    """El esquema con las descripciones del fichero de ajustes (`JACOBO_AJUSTES` o
    `jacobo_ajustes.json`). Solo cambia descripciones: ni nombres ni parámetros."""
    try:
        with open(ruta or os.getenv("JACOBO_AJUSTES") or AJUSTES, encoding="utf-8") as f:
            nuevas = json.load(f).get("descripciones") or {}
    except (OSError, ValueError, AttributeError):
        return esquema
    salida = []
    for h in esquema:
        texto = nuevas.get(h["function"]["name"])
        if isinstance(texto, str) and texto.strip():
            h = {**h, "function": {**h["function"], "description": texto.strip()}}
        salida.append(h)
    return salida


META_BUSCAR = "buscar_herramientas"
META_USAR = "usar_herramienta"


def meta_esquema() -> list:
    """Esquema OpenAI de las dos herramientas meta (buscar y usar)."""
    return [
        {
            "type": "function",
            "function": {
                "name": META_BUSCAR,
                "description": (
                    "Busca entre TODAS tus herramientas (hay más de 150: casa, cámaras, "
                    "PC, alarmas, WhatsApp, pelis, series, música, finanzas, Moodle, "
                    "GitHub, recados, llamadas…) las que sirven para algo que no puedes "
                    "hacer con las que ves. Devuelve sus nombres, para qué sirven y sus "
                    "parámetros. Úsala SIEMPRE antes de decir que no puedes hacer algo."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "consulta": {
                            "type": "string",
                            "description": "Qué quieres hacer, en pocas palabras",
                        },
                        "maximo": {"type": "integer"},
                    },
                    "required": ["consulta"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": META_USAR,
                "description": (
                    "Usa una herramienta encontrada con buscar_herramientas, por su "
                    "nombre exacto y con sus argumentos."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "nombre": {"type": "string"},
                        "argumentos": {"type": "object"},
                    },
                    "required": ["nombre", "argumentos"],
                },
            },
        },
    ]


def esquema_nucleo(esquema_completo: list, nucleo=None) -> list:
    """Herramientas del núcleo (en el orden de esquema_completo; todas si lleva TODAS) + las dos meta."""
    if nucleo is None:
        nucleo = nucleo_actual()
    nucleo = set(nucleo)
    resultado = []
    for h in esquema_completo:
        nombre = h.get("function", {}).get("name", "")
        if TODAS in nucleo or nombre in nucleo:
            resultado.append(h)
    return resultado + meta_esquema()


def _plano(texto) -> str:
    """Texto en minúsculas y sin acentos (NFKD, quitando caracteres combinantes)."""
    texto = str(texto or "").lower()
    texto = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in texto if not unicodedata.combining(c))


def buscar(esquema_completo: list, consulta: str, maximo: int = 8) -> dict:
    """Busca herramientas por similitud entre la consulta y nombre/descripción."""
    consulta_plano = _plano(consulta)
    vacias = {
        "que", "los", "las", "del", "con", "para", "por", "una", "uno",
        "unos", "unas", "mis", "sus", "como", "esta", "este", "eso",
        "esto", "quiero", "puedes", "hazme", "dime",
    }
    tokens = [
        w for w in re.findall(r"\w+", consulta_plano)
        if len(w) >= 3 and w not in vacias
    ]

    puntuaciones = []
    for idx, h in enumerate(esquema_completo):
        fn = h.get("function", {})
        nombre = fn.get("name", "")
        if nombre in (META_BUSCAR, META_USAR):
            continue
        descripcion = fn.get("description", "")
        parametros = fn.get("parameters", {})
        partes = nombre.split("_")
        texto = _plano(descripcion)

        puntos = 0
        if consulta_plano.strip() == nombre:
            puntos += 10
        for token in tokens:
            raiz_token = token[:5]
            if any(raiz_token == p[:5] for p in partes):
                puntos += 3
            elif raiz_token in texto:
                puntos += 1

        puntuaciones.append((puntos, idx, nombre, descripcion, parametros))

    # Orden por puntuación descendente; en empate, orden original
    puntuaciones.sort(key=lambda x: (-x[0], x[1]))

    try:
        maximo_int = int(maximo or 8)
    except (ValueError, TypeError):
        maximo_int = 8
    limite = max(1, min(maximo_int, 15))
    elegidas = [p for p in puntuaciones if p[0] > 0][:limite]

    if not elegidas:
        return {
            "ok": True,
            "herramientas": [],
            "nota": "No he encontrado ninguna; prueba con otras palabras (p. ej. el aparato, la app o la acción).",
        }

    return {
        "ok": True,
        "herramientas": [
            {
                "nombre": nombre,
                "descripcion": descripcion[:400],
                "parametros": parametros,
            }
            for (_, _, nombre, descripcion, parametros) in elegidas
        ],
        "nota": "Para usar una: usar_herramienta con su nombre y sus argumentos.",
    }


def desenvolver(nombre: str, argumentos) -> tuple[str, dict]:
    """Si es usar_herramienta, extrae el nombre interno y sus argumentos."""
    if nombre == META_USAR:
        a = argumentos if isinstance(argumentos, dict) else {}
        interno = str(a.get("nombre", "")).strip()
        args = a.get("argumentos")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except Exception:
                args = {}
        if not isinstance(args, dict):
            args = {}
        return (interno, args)
    return (nombre, argumentos if isinstance(argumentos, dict) else {})


def _tiene_imagen(mensajes) -> bool:
    """True si algún mensaje tiene contenido multimodal con imagen."""
    for m in mensajes or []:
        if not isinstance(m, dict):
            continue
        contenido = m.get("content")
        if isinstance(contenido, list):
            for c in contenido:
                if isinstance(c, dict) and c.get("type") in ("image_url", "input_image"):
                    return True
    return False


class ClienteFondo:
    """Sustituto del cliente de OpenAI para tareas en segundo plano.

    Intenta jacobo (si está configurado, sin imagen y no está en pausa) y,
    si falla, cae a OpenAI con los kw originales.
    """

    def __init__(self, dar_openai):
        self._dar_openai = dar_openai
        self.ultimo_motor = None
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._crear))

    def _crear(self, **kw):
        global _caido_hasta

        # ¿Usamos jacobo?
        if (
            configurado()
            and JACOBO_FONDO
            and not _tiene_imagen(kw.get("messages"))
            and time.time() >= _caido_hasta
        ):
            kw2 = dict(kw)
            kw2["model"] = JACOBO_MODELO
            kw2.pop("reasoning_effort", None)
            if "max_completion_tokens" in kw2:
                kw2["max_tokens"] = kw2.pop("max_completion_tokens")
            if "max_tokens" not in kw2:
                kw2["max_tokens"] = 1500
            if "temperature" not in kw2:
                kw2["temperature"] = 0.6
            kw2["extra_body"] = {
                **(kw.get("extra_body") or {}),
                "chat_template_kwargs": {"enable_thinking": False},
                "cache_prompt": True,
                "id_slot": JACOBO_RANURA_FONDO,
            }
            try:
                respuesta = cliente(JACOBO_TIMEOUT_FONDO).chat.completions.create(**kw2)
                self.ultimo_motor = "jacobo"
                # Quien llama apunta el gasto con el nombre del modelo de OpenAI,
                # y lo de jacobo es gratis; sin esto se contaría como gasto de OpenAI.
                try:
                    respuesta.usage = None
                except Exception:
                    pass
                return respuesta
            except Exception as e:
                log.warning("jacobo no ha contestado (%s); sigue OpenAI", e)
                _caido_hasta = time.time() + JACOBO_PAUSA_CAIDO

        # OpenAI con los kw originales
        respuesta = self._dar_openai().chat.completions.create(**kw)
        self.ultimo_motor = "openai"
        return respuesta


# ── El esfuerzo: cuánto piensa Qwen ───────────────────────────────────────────
# «rápido» es lo de siempre (sin modo pensar). «pensar» y «a fondo» encienden su modo
# pensar; lo pensado cuenta como salida, así que el techo sube con él.
ESFUERZOS = {"rapido": 0, "pensar": 4096, "a_fondo": 16384}


def con_esfuerzo(parametros: dict, esfuerzo: str) -> dict:
    """Los parámetros de `parametros()` con el modo pensar encendido si el esfuerzo lo pide."""
    tope = ESFUERZOS.get(esfuerzo or "", 0)
    if not tope:
        return parametros
    extra = dict(parametros.get("extra_body") or {})
    extra["chat_template_kwargs"] = {"enable_thinking": True}
    # El tope se SUMA: si lo pensado saliera del mismo sitio, a fondo se comería el programa.
    return {**parametros, "max_tokens": int(parametros.get("max_tokens") or 0) + tope,
            "extra_body": extra}


def tokens_por_segundo(tiempos: list) -> float | None:
    """A cuántos tokens por segundo ha escrito en el turno: los de todas sus llamadas (lo
    pensado y las herramientas también) entre lo que tardó en escribirlos. None si el servidor
    no lo dice, como OpenAI: los `timings` son de llama.cpp."""
    con_datos = [t for t in tiempos if isinstance(t, dict) and t.get("predicted_n") and t.get("predicted_ms")]
    ms = sum(t["predicted_ms"] for t in con_datos)
    return round(sum(t["predicted_n"] for t in con_datos) * 1000 / ms, 1) if ms else None


# ── La hora, dentro del mensaje ───────────────────────────────────────────────
# Ver `_jarvis_turno_bruto`: con la hora en un mensaje aparte, cada turno se releía entero.
_HORA_RE = re.compile(r"\A\[Ahora son las [^\]\n]*\]\n")


def con_hora(mensaje: str, ahora: str) -> str:
    """El mensaje del usuario con la hora delante, tal como se envía y se guarda."""
    return f"[{ahora}]\n{mensaje}"


def sin_hora(texto: str) -> str:
    """Quita la hora que puso `con_hora` (para lo que no es el prompt: la memoria)."""
    return _HORA_RE.sub("", texto or "", count=1)
