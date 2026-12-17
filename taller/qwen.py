"""El Qwen de jacobo, visto desde el taller.

Dos reglas: el taller va SIEMPRE por su ranura (`TALLER_RANURA`, la 1; la 0 es del chat
de Jacobo) y cede el paso: antes de cada petición espera a que la ranura del chat y la suya
estén libres, para que Mikel no note que Qwen está trabajando de fondo. Si jacobo está
apagado (de 00:30 a la mañana), `Apagado` y el taller duerme.

Desde el 2026-12-17 piensa al máximo (`reasoning_effort: xhigh`): en el banco, 24/28 en código
frente a 19/28 sin pensar, a cambio de respuestas de hasta 48 minutos. La ranura 1 también la
usan la cartelera, la cuadrilla y las tareas de fondo del backend, que no pueden esperar tanto:
por eso, mientras piensa, mira si hay alguien en cola y, si lo hay, corta y vuelve a empezar
después. `TALLER_PENSAR=0` lo deja como antes.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request

URL = os.environ.get("JACOBO_URL", "").rstrip("/")
BASE = URL[:-3] if URL.endswith("/v1") else URL
CLAVE = os.environ.get("JACOBO_CLAVE", "")
MODELO = os.environ.get("JACOBO_MODELO", "qwen3.8-27b")
RANURA = int(os.environ.get("TALLER_RANURA", "1"))
RANURA_CHAT = int(os.environ.get("JACOBO_RANURA_CHAT", "0"))
PENSAR = os.environ.get("TALLER_PENSAR", "1") == "1"
# Tokens para pensar, aparte de los de la respuesta: con 4.000 se cortaba antes de escribir.
MARGEN = int(os.environ.get("TALLER_MARGEN", "28000"))
CORTES = 3            # veces que deja lo que estaba pensando; a la siguiente, contesta sin pensar
MIRAR_COLA_S = 5.0
CEDER = os.environ.get("TALLER_CEDER", "1") == "1"


class Apagado(Exception):
    """jacobo no contesta: apagado, sin red o reiniciando el modelo."""


class _HayCola(Exception):
    """Alguien espera ranura mientras el taller piensa."""


def _get(ruta: str, timeout: float = 5):
    peticion = urllib.request.Request(BASE + ruta, headers={"Authorization": f"Bearer {CLAVE}"})
    with urllib.request.urlopen(peticion, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def ranuras() -> dict[int, bool]:
    """{id: ocupada}. Lanza Apagado si jacobo no contesta."""
    try:
        return {int(s["id"]): bool(s.get("state")) for s in _get("/slots")}
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        raise Apagado(str(e)) from e


def en_cola() -> int:
    """Peticiones esperando ranura. 0 si el servidor no da métricas (`--metrics`) o no contesta."""
    peticion = urllib.request.Request(BASE + "/metrics", headers={"Authorization": f"Bearer {CLAVE}"})
    try:
        with urllib.request.urlopen(peticion, timeout=5) as r:
            m = re.search(r"^llamacpp:requests_deferred\s+(\d+)", r.read().decode("utf-8", "replace"), re.M)
    except OSError:
        return 0
    return int(m[1]) if m else 0


def esperar_turno(maximo: float = 3600, cada: float = 10) -> float:
    """Espera a que la ranura del chat y la del taller estén libres. Devuelve los segundos esperados."""
    inicio = time.time()
    while CEDER and time.time() - inicio < maximo:
        ocupadas = ranuras()
        if not ocupadas.get(RANURA_CHAT) and not ocupadas.get(RANURA):
            break
        time.sleep(cada)
    return time.time() - inicio


def _cuerpo(mensajes: list[dict], max_tokens: int, temperatura: float, pensar: bool) -> dict:
    cuerpo = {"model": MODELO, "messages": mensajes, "max_tokens": max_tokens,
              "temperature": temperatura, "id_slot": RANURA, "cache_prompt": True, "stream": True,
              "chat_template_kwargs": {"enable_thinking": pensar}}
    if pensar:      # los ajustes que recomienda Qwen; con temperatura baja se atasca pensando
        cuerpo.update(max_tokens=max_tokens + MARGEN, temperature=1.0, top_p=0.95, top_k=20,
                      reasoning_effort="xhigh")
        cuerpo["chat_template_kwargs"]["reasoning_effort"] = "xhigh"
    return cuerpo


def _generar(cuerpo: dict, timeout: float, vigilar: bool) -> tuple[str, str, dict]:
    """(texto, motivo de parada, tiempos). Con `vigilar`, `_HayCola` si alguien espera.
    Cerrar la conexión basta para que llama-server deje de generar."""
    peticion = urllib.request.Request(
        URL + "/chat/completions", data=json.dumps(cuerpo).encode("utf-8"),
        headers={"Authorization": f"Bearer {CLAVE}", "Content-Type": "application/json"})
    texto, motivo, tiempos, mirado = [], "", {}, time.time()
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as r:
            for linea in r:
                linea = linea.decode("utf-8", "replace").strip()
                if not linea.startswith("data: ") or linea == "data: [DONE]":
                    continue
                d = json.loads(linea[6:])
                if d.get("error"):
                    raise Apagado(str(d["error"])[:200])
                tiempos = d.get("timings") or tiempos
                for c in d.get("choices") or []:
                    texto.append((c.get("delta") or {}).get("content") or "")
                    motivo = c.get("finish_reason") or motivo
                if vigilar and not motivo and time.time() - mirado >= MIRAR_COLA_S:
                    if en_cola():
                        raise _HayCola
                    mirado = time.time()
    except (urllib.error.URLError, OSError) as e:
        raise Apagado(str(e)) from e
    if not motivo:      # la conexión se cerró a medias: no dar por buena media respuesta
        raise Apagado("respuesta cortada")
    return "".join(texto).strip(), motivo, tiempos


def pedir(mensajes: list[dict], max_tokens: int = 4096, temperatura: float = 0.3,
          pensar: bool | None = None, timeout: float = 900) -> tuple[str, dict]:
    """(texto, métricas). Una petición entera, cediendo el paso al chat y a quien haga cola.
    `max_tokens` es lo que ocupa la respuesta; lo de pensar va aparte. `timeout` es lo máximo
    sin recibir nada, no lo que dura la respuesta."""
    pensar = PENSAR if pensar is None else pensar
    inicio, metricas = time.time(), {"leidos": 0, "escritos": 0, "segundos": 0.0}
    cortes = 0
    while True:
        esperar_turno()
        try:
            texto, motivo, t = _generar(_cuerpo(mensajes, max_tokens, temperatura, pensar), timeout,
                                        vigilar=pensar and CEDER)
        except _HayCola:
            cortes += 1
            pensar = cortes < CORTES
            time.sleep(MIRAR_COLA_S)        # que entre quien esperaba
            continue
        metricas["leidos"] += t.get("prompt_n", 0)
        metricas["escritos"] += t.get("predicted_n", 0)
        metricas["segundos"] = round(
            metricas["segundos"] + (t.get("prompt_ms", 0) + t.get("predicted_ms", 0)) / 1000, 1)
        if pensar and (motivo == "length" or not texto):
            pensar = False                  # se fue todo en pensar: mejor sin pensar que vacío
            continue
        metricas.update(pensando=pensar, cortes=cortes, total=round(time.time() - inicio, 1))
        return texto, metricas
