"""El Qwen de jacobo, visto desde el taller.

Dos reglas: el taller va SIEMPRE por su ranura (`TALLER_RANURA`, la 1; la 0 es del chat
de Jacobo) y cede el paso: antes de cada petición espera a que la ranura del chat esté
libre, para que Mikel no note que Qwen está trabajando de fondo. Si jacobo está apagado
(de 00:30 a la mañana), `Apagado` y el taller duerme.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request

URL = os.environ.get("JACOBO_URL", "").rstrip("/")
BASE = URL[:-3] if URL.endswith("/v1") else URL
CLAVE = os.environ.get("JACOBO_CLAVE", "")
MODELO = os.environ.get("JACOBO_MODELO", "qwen3.8-27b")
RANURA = int(os.environ.get("TALLER_RANURA", "1"))
RANURA_CHAT = int(os.environ.get("JACOBO_RANURA_CHAT", "0"))
CEDER = os.environ.get("TALLER_CEDER", "1") == "1"


class Apagado(Exception):
    """jacobo no contesta: apagado, sin red o reiniciando el modelo."""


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


def esperar_turno(maximo: float = 3600, cada: float = 10) -> float:
    """Espera a que la ranura del chat esté libre. Devuelve los segundos esperados."""
    inicio = time.time()
    while CEDER and ranuras().get(RANURA_CHAT) and time.time() - inicio < maximo:
        time.sleep(cada)
    return time.time() - inicio


def pedir(mensajes: list[dict], max_tokens: int = 4096, temperatura: float = 0.3,
          pensar: bool = False, timeout: float = 900) -> tuple[str, dict]:
    """(texto, métricas). Una petición entera, cediendo antes el paso al chat."""
    esperar_turno()
    cuerpo = {"model": MODELO, "messages": mensajes, "max_tokens": max_tokens,
              "temperature": temperatura, "id_slot": RANURA, "cache_prompt": True,
              "chat_template_kwargs": {"enable_thinking": pensar}}
    peticion = urllib.request.Request(
        URL + "/chat/completions", data=json.dumps(cuerpo).encode("utf-8"),
        headers={"Authorization": f"Bearer {CLAVE}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(peticion, timeout=timeout) as r:
            datos = json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, OSError) as e:
        raise Apagado(str(e)) from e
    t = datos.get("timings") or {}
    metricas = {"leidos": t.get("prompt_n", 0), "escritos": t.get("predicted_n", 0),
                "segundos": round((t.get("prompt_ms", 0) + t.get("predicted_ms", 0)) / 1000, 1)}
    return (datos["choices"][0]["message"].get("content") or "").strip(), metricas
