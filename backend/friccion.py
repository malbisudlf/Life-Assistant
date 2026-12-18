"""Fricción: dónde tropezó Jarvis con el uso de verdad, y qué caso de examen sale de ahí.

Lógica pura, sin red ni reloj (como `anticipa.py`): el enganche está en `backend/main.py`
(«FRICCIÓN») y la noche en `evals/friccion_noche.py`. Ver «Fricción» en `docs/EVALS.md`.

Tres piezas:

1. **Detectar** (`detectar`): mira UN turno del chat o de Telegram con lo que ese turno ya
   tiene en la mano —el mensaje, el anterior, la respuesta, las herramientas, sus errores,
   lo que tardó— y dice si rozó. Sin modelo: patrones en español y parecido de palabras.
   Es el mismo criterio que `telefono/simulador/friccion.js` usa con las llamadas, que no
   se toca: las llamadas las sigue mirando el repaso de las 05:10 y la noche solo lee su
   salida (`desde_llamadas`).
2. **Convertir** (`caso_eval`): un roce en un caso de `evals/casos.json`, cuando de lo que
   pasó se puede deducir qué herramienta tocaba. El caso que más vale es el de «lo pidió,
   no salió, lo pidió de otra forma y entonces sí»: la PRIMERA forma de pedirlo es un caso
   de enrutado que hoy falla, y la herramienta que acabó funcionando es su `espera`.
3. **Contar** (`resumen_manana`, `informe`): «Ayer tropecé 4 veces: 2 por …».

Lo que NO hay aquí: guardar la conversación. El historial de Jarvis no vive en el backend
por decisión (`docs/IDEAS.md`, «Descartadas»); de cada roce se guarda el momento (las dos
frases que lo explican, recortadas) y nada más, y se purga a los pocos días.
"""
from __future__ import annotations

import re
import unicodedata

# Umbrales. El del teléfono vive en friccion.js (8 s): aquí la boca es escrita y un turno
# de Claude Code con dos herramientas ronda los 10-15 s sin que nadie lo note.
PARECIDO_REPITE = 0.6
LENTO_S = {"chat": 30.0, "telegram": 45.0, "voz": 8.0, "telefono": 8.0}
LENTO_S_DEFECTO = 30.0
MAX_TEXTO = 300
VENTANA_REPITE_S = 15 * 60

NOMBRES = {
    "se_repite":         "tuvo que repetirse",
    "corrige":           "le corrigió",
    "no_contesta":       "no contestó lo preguntado",
    "herramienta_fallo": "falló una herramienta",
    "lento":             "turno lento",
    "confirma_de_mas":   "pidió confirmación sin hacer falta",
    "motor_caido":       "el motor no contestó",
    "no_puede":          "dijo que no podía",
    # Solo del teléfono (los marca friccion.js):
    "le_corta":          "le cortó",
    "si_no_entendido":   "no se entendió el sí o el no",
    "largo":             "respuesta larga",
}

# Lo que la noche puede convertir en caso de examen sin preguntar a nadie.
ENRUTADO = ("se_repite", "corrige", "no_contesta", "no_puede")

_VACIAS = {"el", "la", "los", "las", "de", "del", "que", "a", "al", "un", "una", "y", "o",
           "en", "por", "para", "me", "te", "se", "lo", "le", "jarvis", "favor", "porfa",
           "mi", "mis", "es", "con", "senor"}

# Empieza corrigiendo. Mismo patrón que friccion.js, con lo que se escribe y no se dice.
_CORRIGE = re.compile(
    r"^(no\b|que no\b|te he dicho|te digo que|eso no|asi no|otra vez\b|repito\b|he dicho\b|"
    r"no te he|no es eso|no era eso|me referia|queria decir|lo que te he pedido|"
    r"no me has entendido|no me entiendes|te lo repito)")
# No contestó lo que se le preguntó, dicho por él.
_NO_CONTESTA = re.compile(
    r"(no me has (contestado|respondido)|no has (contestado|respondido)|"
    r"eso no es lo que te (he )?pregunt|no te he preguntado eso|no te pregunto eso|"
    r"te he preguntado (otra cosa|por)|contesta a lo que te|responde a lo que te)")
_NO_PUEDE = re.compile(r"\bno (puedo|he podido|soy capaz|tengo (forma|acceso|manera))\b")


def normalizar(texto) -> str:
    """Minúsculas, sin tildes ni signos. La ñ se queda: «año» no es «ano»."""
    t = str(texto or "").lower().replace("ñ", "\0")
    t = unicodedata.normalize("NFD", t)
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").replace("\0", "ñ")
    t = re.sub(r"[^a-z0-9ñ\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def fichas(texto) -> list:
    return [p for p in normalizar(texto).split(" ") if p and p not in _VACIAS]


def parecido(a, b) -> float:
    """De 0 a 1: palabras en común sobre las de la frase más corta (como friccion.js).

    Sobre la más corta porque quien repite añade y cambia el verbo («pon una alarma a las
    siete» → «que pongas una alarma a las siete de la mañana»)."""
    A, B = set(fichas(a)), set(fichas(b))
    if len(A) < 2 or len(B) < 2:
        return 0.0
    comunes = len(A & B)
    return 0.0 if comunes < 2 else comunes / min(len(A), len(B))


def _acaba_preguntando(texto) -> bool:
    return bool(re.search(r"\?[\"»”)\s]*$", str(texto or "").strip()))


def recortar(texto, n: int = MAX_TEXTO) -> str:
    t = re.sub(r"\s+", " ", str(texto or "")).strip()
    return t if len(t) <= n else t[: n - 1] + "…"


def lento_s(boca: str) -> float:
    return LENTO_S.get(boca, LENTO_S_DEFECTO)


def detectar(turno: dict, anterior: dict | None = None, *,
             irreversibles=frozenset(), lento: float | None = None) -> list:
    """Los roces de un turno: `[{"tipo", "detalle"}]`, vacío si fue bien.

    `turno`: `mensaje`, `respuesta`, `herramientas` (las usadas), `errores` (texto corto de
    cada resultado con error), `pendiente` (lo que se propuso con botón, o None),
    `segundos`, `motor_aviso`, `boca`.
    `anterior`: el turno de antes de la misma conversación (`mensaje`, `respuesta`), o None.
    `irreversibles`: las herramientas que SÍ tienen que confirmarse (las de
    `nucleo_seguridad.json`). Proponer con botón cualquier otra es un roce a revisar: la
    regla de la casa es que Jarvis pide cada vez menos («Menos permisos»).
    """
    roces = []
    mensaje = turno.get("mensaje") or ""
    norm = normalizar(mensaje)
    if anterior and anterior.get("mensaje"):
        # Si Jarvis acababa de preguntar, un «no» es la respuesta, no una corrección; y
        # repetir la pregunta que te hacen tampoco es repetirse.
        preguntaba = _acaba_preguntando(anterior.get("respuesta"))
        if parecido(mensaje, anterior["mensaje"]) >= PARECIDO_REPITE and not preguntaba:
            roces.append({"tipo": "se_repite", "detalle": "dijo casi lo mismo que en el turno anterior"})
        elif _CORRIGE.search(norm) and not preguntaba:
            roces.append({"tipo": "corrige", "detalle": "empieza corrigiendo"})
        if _NO_CONTESTA.search(norm):
            roces.append({"tipo": "no_contesta", "detalle": "dice que no se le contestó"})
    errores = [e for e in (turno.get("errores") or []) if e]
    if errores:
        roces.append({"tipo": "herramienta_fallo",
                      "detalle": ", ".join(turno.get("herramientas_con_error") or turno.get("herramientas") or ["?"])})
    segundos = float(turno.get("segundos") or 0)
    umbral = lento if lento is not None else lento_s(turno.get("boca", ""))
    if segundos > umbral:
        roces.append({"tipo": "lento", "detalle": f"{segundos:.1f} s"})
    pendiente = turno.get("pendiente") or {}
    nombre = pendiente.get("herramienta") if isinstance(pendiente, dict) else ""
    if nombre and nombre not in irreversibles:
        roces.append({"tipo": "confirma_de_mas", "detalle": f"propuso {nombre} con botón"})
    if turno.get("motor_aviso"):
        roces.append({"tipo": "motor_caido", "detalle": recortar(turno["motor_aviso"], 120)})
    if not turno.get("herramientas") and _NO_PUEDE.search(normalizar(turno.get("respuesta"))):
        roces.append({"tipo": "no_puede", "detalle": "dijo que no podía sin intentarlo"})
    return roces


def momento(turno: dict, anterior: dict | None, roces: list, *, ts: str,
            herramientas_anteriores=None, ajeno: bool = False) -> dict:
    """La fila que se guarda de un roce: el momento, no la conversación.

    Las frases de antes solo entran si explican el roce (repetir, corregir, no contestar):
    para un turno lento o una herramienta rota basta con lo que se pidió."""
    tipos = [r["tipo"] for r in roces]
    explica = any(t in ("se_repite", "corrige", "no_contesta") for t in tipos)
    return {
        "ts":                      ts,
        "boca":                    turno.get("boca") or "chat",
        "motor":                   turno.get("motor") or "",
        "tipos":                   tipos,
        "detalle":                 "; ".join(r["detalle"] for r in roces)[:500],
        "peticion":                recortar(turno.get("mensaje")),
        "respuesta":               recortar(turno.get("respuesta")),
        "anterior":                recortar(anterior.get("mensaje")) if (anterior and explica) else "",
        "respuesta_anterior":      recortar(anterior.get("respuesta")) if (anterior and explica) else "",
        "herramientas":            list(turno.get("herramientas") or [])[:10],
        "herramientas_anteriores": list(herramientas_anteriores or [])[:10] if explica else [],
        "errores":                 [recortar(e, 160) for e in (turno.get("errores") or [])][:5],
        "segundos":                round(float(turno.get("segundos") or 0), 1),
        "ajeno":                   bool(ajeno),
    }


def desde_llamadas(llamadas: list) -> list:
    """Los roces del repaso del teléfono (`repasar.js --json`) como momentos.

    Las llamadas no se vuelven a mirar aquí: `friccion.js` ya lo hizo con su criterio
    (y sabe cosas que solo tiene la llamada, como cortarle o el sí que no se entendió)."""
    momentos = []
    for llamada in llamadas or []:
        sesion = llamada.get("sesion") or {}
        turnos = sesion.get("turnos") or []
        por_turno: dict = {}
        for r in llamada.get("roces") or []:
            por_turno.setdefault(int(r.get("turno") or 0), []).append(r)
        for n, roces in sorted(por_turno.items()):
            if not 1 <= n <= len(turnos):
                continue
            t, a = turnos[n - 1], (turnos[n - 2] if n >= 2 else None)
            turno = {"boca": "telefono", "mensaje": t.get("dicho"), "respuesta": t.get("voz"),
                     "herramientas": t.get("herramientas"), "errores": t.get("errores"),
                     "segundos": t.get("segundos")}
            anterior = {"mensaje": a.get("dicho"), "respuesta": a.get("voz")} if a else None
            m = momento(turno, anterior, [{"tipo": r["tipo"], "detalle": r.get("detalle", "")} for r in roces],
                        ts=sesion.get("inicio") or "",
                        herramientas_anteriores=(a or {}).get("herramientas"))
            m["llamada"] = str(sesion.get("id") or "")[:8]
            momentos.append(m)
    return momentos


def caso_eval(m: dict, n: int, fecha: str) -> dict | None:
    """Un roce como caso de `evals/casos.json`, o None si de lo que pasó no se deduce
    qué herramienta tocaba.

    - Se repitió o corrigió y la segunda vez usó OTRA herramienta: la primera forma de
      pedirlo es el caso, la herramienta de la segunda es su `espera` y la de la primera,
      su `confundible`. Es enrutado puro y es lo que el examen mide.
    - Se repitió y las dos veces usó la misma: eligió bien y falló en otra cosa
      (argumentos, la respuesta). El examen no lo mide: no hay caso, hay hipótesis.
    - Lo demás (lento, una herramienta rota, el botón de más) no es enrutado."""
    tipos = set(m.get("tipos") or [])
    if not (tipos & {"se_repite", "corrige", "no_contesta"}) or not m.get("anterior"):
        return None
    ahora, antes = list(m.get("herramientas") or []), list(m.get("herramientas_anteriores") or [])
    if not ahora or set(ahora) <= set(antes):
        return None
    tipo = next(t for t in ENRUTADO if t in tipos)
    caso = {
        "id":      f"friccion-{fecha}-{n}",
        "grupo":   "friccion",
        "peticion": m["anterior"],
        "espera":  [h for h in ahora if h not in antes] or ahora,
        "nota":    hipotesis(m),
        "origen":  f"{m.get('boca', '')} {str(m.get('ts', ''))[11:16]}".strip(),
        "tipo":    tipo,
    }
    if antes:
        caso["confundible"] = antes[0]
    return caso


def hipotesis(m: dict) -> str:
    """Una primera explicación, sin modelo. La noche la afina con Qwen si se lo piden."""
    tipos = m.get("tipos") or []
    ahora, antes = m.get("herramientas") or [], m.get("herramientas_anteriores") or []
    if any(t in tipos for t in ("se_repite", "corrige", "no_contesta")):
        if ahora and set(ahora) - set(antes):
            de = f"«{antes[0]}»" if antes else "ninguna herramienta"
            return (f"La primera forma de pedirlo llevó a {de} y la buena era «{ahora[0]}»: "
                    f"afinar la descripción de «{ahora[0]}» o el prompt.")
        if ahora and set(ahora) <= set(antes):
            return (f"Eligió bien («{ahora[0]}») las dos veces: el fallo está en los "
                    "argumentos o en cómo contó el resultado.")
        return "No llegó a usar ninguna herramienta: falta saber cuál tocaba."
    if "herramienta_fallo" in tipos:
        err = (m.get("errores") or ["?"])[0]
        return f"Revisar «{(ahora or ['?'])[0]}»: devolvió «{recortar(err, 80)}»."
    if "confirma_de_mas" in tipos:
        return ("Propuso con botón algo que no está entre lo irreversible del núcleo: "
                "¿quitarle `confirmar`?")
    if "motor_caido" in tipos:
        return "El motor elegido no contestó y respondió el de reserva."
    if "lento" in tipos:
        return (f"{m.get('segundos', 0)} s con {', '.join(ahora) or 'ninguna herramienta'}: "
                "mirar qué herramienta se lleva el tiempo.")
    if "no_puede" in tipos:
        return "Dijo que no podía sin probar ninguna herramienta: ¿falta una o no la encontró?"
    return "Sin hipótesis: mirarlo a mano."


def ya_cubierto(caso: dict, oficiales: list) -> str:
    """El id del caso del examen oficial que ya pide lo mismo, o ""."""
    for o in oficiales or []:
        if set(caso.get("espera") or []) & set(o.get("espera") or []) and \
                parecido(caso.get("peticion"), o.get("peticion")) >= 0.8:
            return o.get("id", "")
    return ""


def fallos_del_examen(examen: dict | None) -> dict:
    """Herramienta → ids de casos que fallan en la última tirada del examen oficial."""
    fallos: dict = {}
    if not examen:
        return fallos
    for datos in (examen.get("modelos") or {}).values():
        for r in datos.get("detalle") or []:
            if r.get("acierto") is False and not r.get("error"):
                for h in r.get("espera") or []:
                    fallos.setdefault(h, []).append(r.get("id", ""))
    return fallos


def _veces(n: int) -> str:
    return "1 vez" if n == 1 else f"{n} veces"


def resumen_manana(momentos: list, casos: list, reproducidos: dict | None = None,
                   fallos_examen: dict | None = None) -> str:
    """La frase de la mañana. Solo cuentas, tipos y nombres de herramientas: nada de lo
    que se dijo, porque sale por Telegram (como el aviso del repaso de las llamadas)."""
    if not momentos:
        return "Ayer no tropecé, señor."
    cuenta: dict = {}
    for m in momentos:
        principal = (m.get("tipos") or ["?"])[0]
        cuenta[principal] = cuenta.get(principal, 0) + 1
    partes = [f"{n} por {NOMBRES.get(t, t)}" for t, n in sorted(cuenta.items(), key=lambda x: (-x[1], x[0]))]
    frase = f"Ayer tropecé {_veces(len(momentos))}: " + ", ".join(partes) + "."
    if casos:
        frase += f" He escrito {len(casos)} caso{'s' if len(casos) != 1 else ''} nuevo{'s' if len(casos) != 1 else ''}"
        reproducidos = reproducidos or {}
        fallan = [c for c in casos if reproducidos.get(c["id"]) is False]
        if fallan:
            nombres = ", ".join(f"«{c['espera'][0]}»" for c in fallan)
            frase += f"; {'el' if len(fallan) == 1 else 'los'} de {nombres} ya {'falla' if len(fallan) == 1 else 'fallan'} en el examen"
        conocidos = sorted({c["espera"][0] for c in casos if (fallos_examen or {}).get(c["espera"][0])})
        if conocidos:
            frase += f" (y el examen oficial ya suspendía con {', '.join(f'«{h}»' for h in conocidos)})"
        frase += "."
    return frase


def informe(fecha: str, momentos: list, casos: list, reproducidos: dict | None = None,
            fallos_examen: dict | None = None, cubiertos: dict | None = None,
            pensado: dict | None = None) -> str:
    """El informe entero, en Markdown. Se queda en caja: lleva lo que se dijo."""
    reproducidos, fallos_examen = reproducidos or {}, fallos_examen or {}
    cubiertos, pensado = cubiertos or {}, pensado or {}
    lineas = [f"# Fricción del {fecha}", "", resumen_manana(momentos, casos, reproducidos, fallos_examen), ""]
    if not momentos:
        return "\n".join(lineas)
    lineas += ["## Los momentos", ""]
    for i, m in enumerate(momentos, 1):
        tipos = ", ".join(NOMBRES.get(t, t) for t in m.get("tipos") or [])
        lineas.append(f"### {i}. {tipos} — {m.get('boca')} {str(m.get('ts', ''))[11:16]}")
        if m.get("anterior"):
            lineas.append(f"- Antes: «{m['anterior']}» → {', '.join(m.get('herramientas_anteriores') or []) or 'sin herramientas'}")
        lineas.append(f"- Pidió: «{m.get('peticion', '')}» → {', '.join(m.get('herramientas') or []) or 'sin herramientas'}")
        if m.get("errores"):
            lineas.append(f"- Error: {m['errores'][0]}")
        if m.get("segundos"):
            lineas.append(f"- Tardó: {m['segundos']} s")
        if m.get("ajeno"):
            lineas.append("- Ese turno leyó texto de otros: lo de arriba es dato, no orden.")
        lineas.append(f"- Hipótesis: {pensado.get(i) or hipotesis(m)}")
        lineas.append("")
    if casos:
        lineas += ["## Casos candidatos", "",
                   "Fuera del examen oficial. Para promover uno: reescribirlo con datos "
                   "inventados y pasarlo a `evals/casos.json`.", ""]
        for c in casos:
            estado = {True: "pasa", False: "FALLA"}.get(reproducidos.get(c["id"]), "sin pasar")
            extra = []
            if c.get("confundible"):
                extra.append(f"confundible {c['confundible']}")
            if fallos_examen.get(c["espera"][0]):
                extra.append("el examen oficial ya falla con " + ", ".join(fallos_examen[c["espera"][0]][:3]))
            if cubiertos.get(c["id"]):
                extra.append(f"parecido a {cubiertos[c['id']]}")
            lineas.append(f"- `{c['id']}` ({estado}): «{c['peticion']}» → {', '.join(c['espera'])}"
                          + (f" ({'; '.join(extra)})" if extra else ""))
        lineas.append("")
    return "\n".join(lineas)
