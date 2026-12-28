"""La lógica pura de las mejoras de la llamada del 2026-12-21 (`docs/LLAMADAS_PLUS.md`).

Sin red, sin reloj propio y sin estado: todo entra por argumentos. El enganche (rutas,
herramientas y ficheros) está en `main.py`, sección «LA LLAMADA, A MÁS».

- **El lote** («tome nota»): varios encargos dictados de un tirón, un resumen y UN sí.
- **El saludo**: qué decir al descolgar cuando se adivina a qué llama. Adivinar mal cuesta
  una frase; por eso cada motivo que falla varias veces seguidas se calla solo.
- **El atajo** (parche 61): lo que se puede decir en cuanto acaba una herramienta, sin
  esperar a que el modelo dé otra vuelta para redactarlo.
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timedelta
from typing import Optional

from dueno import a_nombre as _dn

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
    for inicio in (_dn("Mikel, soy Jarvis."), "Hola, te llamo porque me lo pediste:", "Señor,"):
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


# ── El atajo ──────────────────────────────────────────────────────────────────
#
# Un turno con herramienta son dos vueltas del modelo: decidir y redactar. La segunda cuesta
# ~1,2-1,5 s (medido en 45 días de llamadas) y muchas veces lo que redacta ya se sabía: «De
# acuerdo.» al proponer algo, o el «Hecho, señor: alarma a las seis.» que el modelo podía
# haber escrito al pedir la herramienta. Aquí se decide cuándo vale decirlo ya; quien lo dice
# es el puente (`claude-api-server/atajo.js`). Ver «El parche 61» en `telefono/PARCHES.md`.
#
# Quien sabe si con ESA herramienta queda atendido todo lo pedido es el modelo, no una regla
# sobre la frase («abre el garaje y dime si llueve»), así que lo dice él en un argumento.
ATAJO_FRASE = "decir_al_acabar"
ATAJO_TODO  = "es_todo"
# Las que se hacen al momento y cuyo resultado es solo que ha salido bien: lo que se dirá ya
# se sabe al pedirlas. Fuera las que cuentan algo al volver (`dejame_dormir` dice qué alarmas
# ha saltado; la casa y la tele, si la orden ha llegado).
ATAJO_ACUSE = frozenset({
    "crear_evento", "editar_evento", "borrar_evento", "crear_tarea",
    "recordarme", "recordarme_en_un_lugar", "recordarme_con_alguien", "cancelar_recordatorio",
    "poner_alarma", "cancelar_alarma", "guardar_idea", "recordar",
    "anadir_sesion_entrenamiento",
})
# Las de mirar cuya respuesta es siempre la misma frase, que ya trae el resultado.
ATAJO_LECTURA = frozenset({"parking_deusto", "camaras_mirar", "clima"})
ATAJO_FRASE_MAX = 240
# Con cualquiera de estas en el resultado hay algo más que contar: que lo cuente el modelo.
_ATAJO_PEROS = ("error", "motivo", "aviso", "sin_confirmar", "ya_estaba", "texto_ajeno",
                # Otra alarma ese mismo día: hay que decírselo, por si la quiere quitar.
                "ese_dia_tambien_suenan")
_ATAJO_UUID = re.compile(r"^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
# Las marcas que la llamada obedece (📖 LEER, ✅ CONFIRMAR…): en una frase no pintan nada.
_ATAJO_MARCAS = re.compile(r"[🗣✅📖🎙🔊⏳🎭📞🎯⟦⟧]")
_ATAJO_CONDICION = ("Solo si con esta herramienta queda atendido TODO lo que ha pedido en esta "
                    "frase; si falta algo más por hacer, mirar o contar, no lo pongas.")


def atajo_parametro(nombre: str, se_confirma: bool) -> dict:
    """El argumento de más que ve el modelo en esta herramienta por teléfono, o {}."""
    # Primero la frase: `editar_evento` y `borrar_evento` solo se confirman a veces.
    if nombre in ATAJO_ACUSE:
        return {ATAJO_FRASE: {"type": "string", "description":
                              "Lo que se le dice en voz alta en cuanto salga bien, sin esperarte: "
                              "«Hecho, señor: …», en menos de 20 palabras. " + _ATAJO_CONDICION}}
    if se_confirma or nombre in ATAJO_LECTURA:
        return {ATAJO_TODO: {"type": "boolean", "description":
                             "true para que se le conteste al momento. " + _ATAJO_CONDICION}}
    return {}


def atajo_sacar(argumentos: dict) -> dict:
    """Quita de `argumentos` lo del atajo (la herramienta no lo conoce) y lo devuelve."""
    return {k: argumentos.pop(k) for k in (ATAJO_FRASE, ATAJO_TODO) if k in argumentos}


def _atajo_frase(texto) -> str:
    """La frase lista para decir, o "" si no vale (vacía, con marcas o demasiado larga)."""
    limpia = " ".join(str(texto or "").split()) if isinstance(texto, str) else ""
    if len(limpia) < 4 or len(limpia) > ATAJO_FRASE_MAX or _ATAJO_MARCAS.search(limpia):
        return ""
    return limpia


def atajo_poner(nombre: str, pedido: dict, resultado):
    """`resultado` con su `atajo` ({decir, confirmar?}) si se puede contestar ya; si no, igual.

    Solo cuando ha salido bien del todo: con un pero, un error o una duda, la segunda vuelta
    del modelo es la que lo cuenta. No toca el diccionario que le dan (puede ser el de una
    copia en memoria)."""
    if not isinstance(resultado, dict):
        return resultado
    # Nadie más puede ponerlo: lo que dice la llamada sale de aquí.
    limpio = {k: v for k, v in resultado.items() if k != "atajo"}
    if (not pedido or limpio.get("ok") is not True or limpio.get("hecho") is False
            or any(limpio.get(k) for k in _ATAJO_PEROS)
            # `recordarme_en_un_lugar` avisa así de lo que no va a cumplir, y `crear_tarea`,
            # de que lo que quiere vender puede tener su anuncio.
            or any(x in str(limpio.get("nota") or "") for x in ("Ojo", "Dile "))):
        return limpio
    frase = _atajo_frase(pedido.get(ATAJO_FRASE))
    todo = str(pedido.get(ATAJO_TODO, "")).strip().lower() == "true"
    if limpio.get("linea_para_la_llamada"):
        pid = str(limpio.get("id") or "")
        if (todo or frase) and _ATAJO_UUID.match(pid):
            limpio["atajo"] = {"decir": "De acuerdo.", "confirmar": pid}
    elif nombre in ATAJO_LECTURA:
        suya = _atajo_frase(limpio.get("frase"))
        if todo and suya:
            limpio["atajo"] = {"decir": f"Señor, {suya[0].lower()}{suya[1:]}"}
    elif nombre in ATAJO_ACUSE and frase:
        limpio["atajo"] = {"decir": frase}
    return limpio
