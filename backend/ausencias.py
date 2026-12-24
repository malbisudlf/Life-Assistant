"""«No voy»: a qué clases o citas que se repiten no va a ir, y durante cuánto.

Lo que lo pidió, por teléfono: que unos días no contara con las clases, sin quitarlas del
calendario (2026-12-01), y que dejara la piscina en pausa una temporada (2026-11-18). Jarvis
lo apuntaba en su memoria, que solo lee el modelo: el backend seguía dándole por sentado en el
aula y le retenía los avisos y las llamadas hasta el final de cada clase.

Lógica pura, sin red ni reloj: el enganche está en «NO VOY» de `main.py`. Una fila es

    {"que": "clases" | "piscina", "desde": "2026-12-01", "hasta": "" | "2026-12-20",
     "clase": bool, "exacto": bool, "voy": bool}

`hasta` vacío = hasta que diga lo contrario. `voy` es la excepción («mañana sí voy a
Analítica») dentro de algo que tiene en pausa. `clase` = es del calendario de clases, para que
«vuelvo a ir a clase» se lleve también la asignatura suelta. `exacto` = el nombre que dijo es
el título entero de una cita, y entonces no arrastra a otra que lo contenga.

Dos reglas:

1. **Un examen o una entrega no se pierden** por no ir a clase, salvo que los nombre.
2. **El calendario no se toca.** Esto decide qué se tiene en cuenta, no qué hay apuntado.

Ver «No voy» en `docs/JARVIS.md`.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date, timedelta

CLASES = "clases"
SIN_FIN = "9999-12-31"
MAX_FILAS = 30

_GENERALES = {"", "clase", "clases", "uni", "universidad", "asignaturas", "facultad"}
_VACIAS = {"el", "la", "los", "las", "lo", "de", "del", "a", "al", "en", "y", "mi", "mis",
           "un", "una", "clase", "clases", "todas", "todos", "toda", "todo", "ninguna", "ningun"}
_EXAMEN = re.compile(r"\b(examen(es)?|parcial(es)?|entregas?|defensa|presentacion(es)?|"
                     r"exposicion|evaluacion|recuperacion|pruebas?|quiz)\b")
_SIN_CLASE = re.compile(r"\b(no lectiv[oa]s?|festiv[oa]s?|vacaciones|sin clases?)\b")
_DIAS = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")


def normal(texto) -> str:
    t = unicodedata.normalize("NFKD", str(texto or "").lower())
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t.encode("ascii", "ignore").decode()).split())


def _palabras(que) -> list:
    return [p for p in normal(que).split() if p not in _VACIAS]


def es_general(que) -> bool:
    """«clases», «la uni», «ninguna clase»: todas."""
    return not [p for p in _palabras(que) if p not in _GENERALES]


def dia_sin_clase(titulo) -> bool:
    """Lo que la universidad mete en el calendario de clases y NO es una clase: «Día no
    lectivo», «Día festivo». Va de 8:00 a 19:00, y contaba como once horas de aula."""
    t = normal(titulo)
    return bool(_SIN_CLASE.search(t)) and not _EXAMEN.search(t)


def coincide(que, titulo, exacto: bool = False) -> bool:
    if exacto:
        return normal(que) == normal(titulo)
    palabras, fichas = _palabras(que), normal(titulo).split()
    return bool(palabras) and all(
        any(f == p or (len(p) >= 4 and f.startswith(p)) for f in fichas) for p in palabras)


def mismo_nombre(que, titulo) -> bool:
    """«la piscina» es el título entero de «Piscina»."""
    return bool(_palabras(que)) and _palabras(que) == _palabras(titulo)


def _toca(fila: dict, titulo, de_clases: bool) -> bool:
    que = fila.get("que")
    examen = bool(_EXAMEN.search(normal(titulo)))
    if es_general(que):
        return de_clases and not examen
    if examen and not _EXAMEN.search(normal(que)):
        return False
    return coincide(que, titulo, bool(fila.get("exacto")))


def falta(filas: list, titulo, dia: date, de_clases: bool = False) -> bool:
    """¿Ha dicho que a esto no va ese día? La excepción («sí voy») manda."""
    d, no = dia.isoformat(), False
    for f in filas or []:
        if not f["desde"] <= d <= (f.get("hasta") or SIN_FIN) or not _toca(f, titulo, de_clases):
            continue
        if f.get("voy"):
            return False
        no = True
    return no


# ── Poner y quitar ────────────────────────────────────────────────────────────

def _mismo(fila: dict, que, exacto: bool) -> bool:
    if es_general(que) or es_general(fila["que"]):
        return es_general(que) and es_general(fila["que"])
    return normal(fila["que"]) == normal(que) and bool(fila.get("exacto")) == bool(exacto)


def _restar(fila: dict, desde: str, hasta: str) -> list:
    """La fila sin ese tramo: nada, un trozo o los dos de los lados."""
    f_desde, f_hasta = fila["desde"], fila.get("hasta") or SIN_FIN
    if hasta < f_desde or desde > f_hasta:
        return [fila]
    trozos = []
    if f_desde < desde:
        trozos.append({**fila, "hasta": (date.fromisoformat(desde) - timedelta(days=1)).isoformat()})
    if hasta < f_hasta:
        trozos.append({**fila, "desde": (date.fromisoformat(hasta) + timedelta(days=1)).isoformat()})
    return trozos


def _orden(filas: list) -> list:
    return sorted(filas, key=lambda f: (f["desde"], f["que"]))


def poner(filas: list, que, desde: str, hasta: str = "", clase: bool = False,
          exacto: bool = False) -> list:
    """No va a `que` en ese tramo. Lo mismo dicho dos veces es una fila, no dos."""
    fin, general, quedan = hasta or SIN_FIN, es_general(que), []
    for f in filas:
        # Lo que decía de ese tramo, incluidas las excepciones, lo sustituye lo de ahora.
        if _mismo(f, que, exacto) or (general and f.get("voy")):
            quedan += _restar(f, desde, fin)
        else:
            quedan.append(f)
    quedan.append({"que": CLASES if general else str(que).strip()[:60], "desde": desde, "hasta": hasta,
                   "clase": general or bool(clase), "exacto": bool(exacto) and not general, "voy": False})
    return _orden(quedan)


def quitar(filas: list, que, desde: str, hasta: str = "", clase: bool = False,
           exacto: bool = False) -> tuple:
    """(filas, si cambió algo): al final sí va, en ese tramo."""
    fin, general, quedan, cambio = hasta or SIN_FIN, es_general(que), [], False
    for f in filas:
        if general:
            suya = bool(f.get("clase"))
        else:
            suya = _mismo(f, que, exacto) or (not es_general(f["que"]) and coincide(que, f["que"]))
        trozos = _restar(f, desde, fin) if suya else [f]
        cambio = cambio or trozos != [f]
        quedan += trozos
    # Una asignatura suelta dentro de «no voy a clase»: la pausa sigue, con su excepción.
    if not general and clase and any(es_general(f["que"]) and f["desde"] <= fin
                                     and desde <= (f.get("hasta") or SIN_FIN) for f in quedan):
        quedan.append({"que": str(que).strip()[:60], "desde": desde, "hasta": hasta, "clase": True,
                       "exacto": bool(exacto), "voy": True})
        cambio = True
    return _orden(quedan), cambio


def vigentes(filas: list, hoy: date) -> list:
    return [f for f in filas or [] if (f.get("hasta") or SIN_FIN) >= hoy.isoformat()]


def valida(fila) -> bool:
    """Una fila leída del fichero que se puede usar."""
    try:
        date.fromisoformat(fila["desde"])
        if fila.get("hasta"):
            date.fromisoformat(fila["hasta"])
        return isinstance(fila["que"], str)
    except (KeyError, TypeError, ValueError):
        return False


# ── Cómo se dice ──────────────────────────────────────────────────────────────

def _dia(iso: str, hoy: date) -> str:
    d = date.fromisoformat(iso)
    if d == hoy:
        return "hoy"
    if d == hoy + timedelta(days=1):
        return "mañana"
    return f"el {_DIAS[d.weekday()]} {d.day}" + ("" if d.month == hoy.month else f"/{d.month}")


def tramo(desde: str, hasta: str, hoy: date) -> str:
    """«hoy», «el jueves 7», «hasta el viernes 9», «desde mañana y hasta nuevo aviso»."""
    ya = desde <= hoy.isoformat()
    if not hasta:
        return "hasta nuevo aviso" if ya else f"desde {_dia(desde, hoy)} y hasta nuevo aviso"
    if desde == hasta:
        return _dia(desde, hoy)
    return f"hasta {_dia(hasta, hoy)}" if ya else f"desde {_dia(desde, hoy)} hasta {_dia(hasta, hoy)}"


def frase(fila: dict, hoy: date) -> str:
    que = "clase" if es_general(fila["que"]) else fila["que"]
    return f"{'sí' if fila.get('voy') else 'no'} va a {que} {tramo(fila['desde'], fila.get('hasta') or '', hoy)}"
