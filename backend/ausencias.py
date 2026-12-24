"""Qué cosas del calendario de clases NO son clases: «Día no lectivo», «Día festivo».

Sin red ni reloj; el enganche está en `_clases_entre` de `main.py`.
"""
from __future__ import annotations

import re
import unicodedata

_EXAMEN = re.compile(r"\b(examen(es)?|parcial(es)?|entregas?|defensa|presentacion(es)?|"
                     r"exposicion|evaluacion|recuperacion|pruebas?|quiz)\b")
_SIN_CLASE = re.compile(r"\b(no lectiv[oa]s?|festiv[oa]s?|vacaciones|sin clases?)\b")


def normal(texto) -> str:
    t = unicodedata.normalize("NFKD", str(texto or "").lower())
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t.encode("ascii", "ignore").decode()).split())


def dia_sin_clase(titulo) -> bool:
    """Lo que la universidad mete en el calendario de clases y NO es una clase: «Día no
    lectivo», «Día festivo». Va de 8:00 a 19:00, y contaba como once horas de aula."""
    t = normal(titulo)
    return bool(_SIN_CLASE.search(t)) and not _EXAMEN.search(t)
