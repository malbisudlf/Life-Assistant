"""La lógica pura de las mejoras de la llamada del 2026-12-21 (`docs/LLAMADAS_PLUS.md`).

Sin red, sin reloj propio y sin estado: todo entra por argumentos. El enganche (rutas,
herramientas y ficheros) está en `main.py`, sección «LA LLAMADA, A MÁS».

- **El lote** («tome nota»): varios encargos dictados de un tirón, un resumen y UN sí.
- **El saludo**: qué decir al descolgar cuando se adivina a qué llama. Adivinar mal cuesta
  una frase; por eso cada motivo que falla varias veces seguidas se calla solo.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta
from typing import Optional

# ── El lote ───────────────────────────────────────────────────────────────────

LOTE_MAX = 12
# Lo que cabe en un lote. Lista cerrada: nada de abrir puertas, llamar a nadie, lanzar
# código ni tocar la casa. Lo que sale de casa (WhatsApp) va con su texto entero en la
# pregunta, igual que cuando va solo.
LOTE_HERRAMIENTAS = frozenset({
    "crear_evento", "editar_evento", "borrar_evento", "crear_tarea", "recordarme",
    "poner_alarma", "guardar_idea", "recordar", "whatsapp_enviar", "whatsapp_programar",
})
# (singular, plural, género femenino) de cada cosa, para contarlas al hablar.
_LOTE_NOMBRES = {
    "crear_evento":       ("evento", "eventos", False),
    "editar_evento":      ("cambio en la agenda", "cambios en la agenda", False),
    "borrar_evento":      ("evento borrado", "eventos borrados", False),
    "crear_tarea":        ("tarea", "tareas", True),
    "recordarme":         ("recordatorio", "recordatorios", False),
    "poner_alarma":       ("alarma", "alarmas", True),
    "guardar_idea":       ("nota", "notas", True),
    "recordar":           ("dato para mi memoria", "datos para mi memoria", False),
    "whatsapp_enviar":    ("WhatsApp", "WhatsApps", False),
    "whatsapp_programar": ("WhatsApp programado", "WhatsApps programados", False),
}
_LOTE_ORDEN = list(_LOTE_NOMBRES)
_NUMEROS = {2: "dos", 3: "tres", 4: "cuatro", 5: "cinco", 6: "seis", 7: "siete", 8: "ocho",
            9: "nueve", 10: "diez", 11: "once", 12: "doce"}


def contar(herramienta: str, n: int) -> str:
    """«un evento», «tres alarmas»."""
    uno, varios, femenino = _LOTE_NOMBRES[herramienta]
    if n == 1:
        return f"{'una' if femenino else 'un'} {uno}"
    return f"{_NUMEROS.get(n, str(n))} {varios}"


def unir(trozos: list) -> str:
    """«a, b y c»."""
    trozos = [t for t in trozos if t]
    if len(trozos) <= 1:
        return "".join(trozos)
    return ", ".join(trozos[:-1]) + " y " + trozos[-1]


def resumen_lote(piezas: list) -> str:
    """La frase del lote. `piezas` son (herramienta, detalle): «Tres eventos: dentista
    mañana a las 10; …. Un WhatsApp a Aimar: «…».». Agrupado por clase, en el orden de
    `_LOTE_NOMBRES`; dentro de cada una, el orden en que se dictó."""
    grupos: dict = {}
    for herramienta, detalle in piezas:
        grupos.setdefault(herramienta, []).append(" ".join(str(detalle or "").split()).rstrip("."))
    frases = []
    for h in _LOTE_ORDEN:
        if h not in grupos:
            continue
        cabeza = contar(h, len(grupos[h]))
        frases.append(f"{cabeza[0].upper()}{cabeza[1:]}: {'; '.join(grupos[h])}.")
    return " ".join(frases)


def balance_lote(resultados: list) -> str:
    """Lo que se dice después del sí. `resultados`: (herramienta, ok, motivo)."""
    bien = [r for r in resultados if r[1]]
    mal = [r for r in resultados if not r[1]]
    if not resultados:
        return "No había nada que hacer."
    if not mal:
        return "Todo apuntado." if len(bien) > 1 else "Apuntado."
    fallos = unir([f"{contar(h, 1)} ({str(motivo or 'sin motivo').rstrip('.')[:120]})"
                   for h, _, motivo in mal])
    if not bien:
        return f"No he podido con nada: {fallos}."
    return f"Hecho todo menos {fallos}."


# ── El saludo ─────────────────────────────────────────────────────────────────

SALUDO_LLAMADA_MIN = 30          # «¿qué querías?»: hasta media hora después de no cogerlo
SALUDO_PARKING_KM = 8.0
SALUDO_PARKING_HORAS = ((7, 30), (16, 0))
SALUDO_HABITO_MIN = 3            # veces que tiene que haber empezado igual
SALUDO_HABITO_PARTE = 0.6        # y qué parte de las llamadas parecidas
SALUDO_HABITO_DIAS = 45
SALUDO_FALLOS_CALLA = 3          # tantos fallos seguidos y ese motivo se calla…
SALUDO_CALLA_DIAS = 14           # …durante estos días
# De lo que se puede empezar hablando por costumbre: solo mirar, y cosas que caben en una
# frase. Lo demás (mandar, abrir, poner) no se adivina.
SALUDO_HABITOS = frozenset({"agenda", "parking_deusto"})


def franja(ahora: datetime) -> str:
    """El tipo de rato: laborable o fin de semana, en trozos de tres horas."""
    return f"{'finde' if ahora.weekday() >= 5 else 'labor'}-{ahora.hour // 3}"


def callado(motivo: str, historial: list, ahora: datetime) -> bool:
    """Si ese motivo lleva SALUDO_FALLOS_CALLA fallos seguidos y recientes."""
    suyos = [h for h in historial if h.get("motivo") == motivo and h.get("acierto") is not None]
    ultimos = suyos[-SALUDO_FALLOS_CALLA:]
    if len(ultimos) < SALUDO_FALLOS_CALLA or any(h["acierto"] for h in ultimos):
        return False
    try:
        visto = datetime.fromisoformat(str(ultimos[-1].get("ts")))
    except ValueError:
        return False
    return ahora - visto < timedelta(days=SALUDO_CALLA_DIAS)


def habito(historial: list, lugar: str, ahora: datetime) -> Optional[str]:
    """La herramienta con la que suele empezar las llamadas en este sitio y a esta hora."""
    desde = ahora - timedelta(days=SALUDO_HABITO_DIAS)
    parecidas = []
    for h in historial:
        if not h.get("primera") or h.get("lugar") != lugar or h.get("franja") != franja(ahora):
            continue
        try:
            if datetime.fromisoformat(str(h.get("ts"))) < desde:
                continue
        except ValueError:
            continue
        parecidas.append(h["primera"])
    if not parecidas:
        return None
    herramienta, veces = Counter(parecidas).most_common(1)[0]
    if (veces >= SALUDO_HABITO_MIN and veces / len(parecidas) >= SALUDO_HABITO_PARTE
            and herramienta in SALUDO_HABITOS):
        return herramienta
    return None


def candidatos(*, ahora: datetime, lugar: str, minutos_en_lugar: Optional[float],
               cerca_de_casa: bool, km_deusto: Optional[float],
               llamada_perdida_min: Optional[float], historial: list) -> list:
    """Los motivos posibles, del más seguro al menos, sin los que se han callado.

    - «perdida»: Jarvis le llamó hace nada y no lo cogió.
    - «garaje»: el móvil está a la puerta y no consta que lleve un rato en casa.
    - «parking»: laborable por la mañana, fuera de casa y de la uni, y cerca de Deusto.
    - «habito:<herramienta>»: suele empezar así.
    """
    fuera = []
    if llamada_perdida_min is not None and 0 <= llamada_perdida_min <= SALUDO_LLAMADA_MIN:
        fuera.append("perdida")
    recien = minutos_en_lugar is not None and minutos_en_lugar <= 5
    if cerca_de_casa and (lugar != "casa" or recien):
        fuera.append("garaje")
    hm = (ahora.hour, ahora.minute)
    if (ahora.weekday() < 5 and SALUDO_PARKING_HORAS[0] <= hm < SALUDO_PARKING_HORAS[1]
            and lugar not in ("casa", "uni") and not cerca_de_casa
            and km_deusto is not None and km_deusto <= SALUDO_PARKING_KM):
        fuera.append("parking")
    costumbre = habito(historial, lugar, ahora)
    if costumbre and not (costumbre == "parking_deusto" and "parking" in fuera):
        fuera.append(f"habito:{costumbre}")
    return [m for m in fuera if not callado(m, historial, ahora)]


def frase_perdida(texto: str, tope: int = 220) -> str:
    """«Le he llamado hace un momento: …», sin la presentación que ya llevaba el mensaje."""
    t = " ".join(str(texto or "").split())
    for inicio in ("Mikel, soy Jarvis.", "Hola, te llamo porque me lo pediste:", "Señor,"):
        if t.lower().startswith(inicio.lower()):
            t = t[len(inicio):].strip()
    if not t:
        return ""
    if len(t) > tope:
        corte = max(t.rfind(". ", 0, tope), t.rfind("; ", 0, tope))
        t = t[:corte + 1] if corte > 60 else t[:tope].rsplit(" ", 1)[0] + "…"
    return f"Le he llamado hace un momento, señor. {t[0].upper()}{t[1:]}"


def acierto(motivo: str, dicho: str, herramienta: Optional[str]) -> Optional[bool]:
    """Si el saludo dio en el clavo, por lo primero que hace él después. None: no se sabe.

    Vale cualquier respuesta corta de conformidad, o que tire del mismo hilo. Que pida otra
    cosa distinta es un fallo."""
    palabras = "".join(c if c.isalnum() or c.isspace() else " " for c in str(dicho or "").lower()).split()
    if palabras and len(palabras) <= 4 and set(palabras) & {
            "sí", "si", "vale", "gracias", "perfecto", "ok", "genial", "dale", "venga", "bien"}:
        return True
    propias = {"garaje": {"garaje"}, "parking": {"parking_deusto", "trafico"},
               "perdida": set()}.get(motivo) or ({motivo.split(":", 1)[1]} if ":" in motivo else set())
    if herramienta:
        return herramienta in propias if propias else None
    return None
