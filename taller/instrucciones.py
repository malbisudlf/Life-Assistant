"""Mejorar las instrucciones de Jacobo contra su examen: Qwen reescribe la descripción de
una herramienta que falla, se mide, y solo se queda lo que puntúa más.

Dos defensas contra hacerse trampas:
- **Preguntas reservadas.** Un tercio del examen no se le enseña nunca a quien reescribe.
  Un lote de cambios solo vale si en ellas no empeora.
- **Sin copiar el examen.** Una descripción que repite cinco palabras seguidas de una
  petición se tira: acertaría esa y ninguna otra.

Aquí solo hay lógica pura; llamar a Qwen y pasar el examen es cosa de `taller.py`.
"""
from __future__ import annotations

import hashlib
import re
import unicodedata

PROPONER = (
    "Mejoras la descripción de una herramienta de un asistente para que un modelo la elija "
    "cuando toca y no cuando no toca. Te doy una petición en la que falló, la descripción de "
    "la herramienta correcta y, si eligió otra, la de esa. Reescribe SOLO la descripción de la "
    "herramienta correcta, en español, en 450 caracteres como mucho: qué hace, cuándo usarla "
    "(con la clase de frases que la piden, en general, SIN copiar la petición) y cuándo no. No "
    "inventes capacidades que la descripción actual no tenga ni quites advertencias suyas. "
    "Contesta con la descripción nueva y nada más.")


def reservada(id_: str) -> bool:
    """Siempre la misma respuesta para el mismo caso: un tercio, aproximadamente."""
    return int(hashlib.sha1(id_.encode()).hexdigest(), 16) % 3 == 0


def _palabras(texto: str) -> list[str]:
    plano = unicodedata.normalize("NFD", str(texto).lower())
    return re.findall(r"[a-z0-9]+", "".join(c for c in plano if not unicodedata.combining(c)))


def copia_el_examen(descripcion: str, peticiones: list[str], n: int = 5) -> bool:
    texto = " " + " ".join(_palabras(descripcion)) + " "
    for peticion in peticiones:
        p = _palabras(peticion)
        for i in range(len(p) - n + 1):
            if " " + " ".join(p[i:i + n]) + " " in texto:
                return True
    return False


def fallo_a_atacar(casos: list[dict], base: dict[str, dict], probados: dict[str, int],
                   intentos: int = 2) -> tuple[dict, str] | None:
    """(caso, herramienta a reescribir): el fallo no reservado menos intentado."""
    candidatos = []
    for c in casos:
        r = base.get(c["id"])
        esperadas = c.get("espera_todas") or c.get("espera") or []
        if not r or r.get("acierto") or reservada(c["id"]) or not esperadas:
            continue
        faltan = [h for h in esperadas if h not in r.get("pedidas", [])]
        herramienta = (faltan or esperadas)[0]
        clave = f"{c['id']}:{herramienta}"
        if probados.get(clave, 0) < intentos:
            candidatos.append((probados.get(clave, 0), c["id"], c, herramienta))
    if not candidatos:
        return None
    _, _, caso, herramienta = min(candidatos, key=lambda t: (t[0], t[1]))
    return caso, herramienta


def afectados(casos: list[dict], herramienta: str, base: dict[str, dict], maximo: int = 14) -> list[str]:
    """Los casos (no reservados) que un cambio en esa descripción puede mover: los que la
    esperan y los que la eligieron."""
    ids = []
    for c in casos:
        r = base.get(c["id"]) or {}
        suyas = (c.get("espera_todas") or []) + (c.get("espera") or []) + list(r.get("pedidas") or [])
        if herramienta in suyas and not reservada(c["id"]):
            ids.append(c["id"])
    return ids[:maximo]


def balance(base: dict[str, dict], nuevo: dict[str, dict]) -> tuple[int, int]:
    """(ganados, perdidos) entre los casos medidos en las dos tiradas."""
    ganados = perdidos = 0
    for id_, r in nuevo.items():
        antes = base.get(id_)
        if not antes or r.get("error") or antes.get("error"):
            continue
        ganados += bool(r.get("acierto")) and not antes.get("acierto")
        perdidos += bool(antes.get("acierto")) and not r.get("acierto")
    return ganados, perdidos


def aciertos(resultados: dict[str, dict], solo_reservadas: bool = False) -> int:
    return sum(1 for id_, r in resultados.items()
               if r.get("acierto") and (not solo_reservadas or reservada(id_)))


def vale_el_lote(base: dict[str, dict], nuevo: dict[str, dict]) -> bool:
    """El examen entero con los cambios: más aciertos en total y ni uno menos en lo reservado."""
    return (aciertos(nuevo) > aciertos(base)
            and aciertos(nuevo, True) >= aciertos(base, True))
