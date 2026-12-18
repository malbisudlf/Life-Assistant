"""Los reflejos que se aprenden (2026-12-18). Lógica pura, sin red ni reloj.

Lo que Mikel pide siempre con las mismas palabras y que siempre acaba igual («enciende el
jardín» → `casa_ordenar` con los mismos argumentos) no necesita a Claude: la llamada lo
puede cumplir en medio segundo. El repaso de la noche encuentra los candidatos en sus
llamadas (`telefono/simulador/aprender.js`); aquí se validan, se guardan y se decide cuáles
preguntarle; la llamada los cumple (`voice-app/lib/aprendidos.js`). Ver docs/REFLEJOS.md.

Tres reglas:

1. **Ninguno se enciende sin su «sí».** Un candidato nuevo se le pregunta en el móvil una
   vez (y otra a las dos semanas si no contestó); hasta entonces no hace nada.
2. **Solo lo que se puede repetir a ciegas.** Acciones que con los mismos argumentos dejan
   la casa igual cada vez (`ACCIONES`) y las lecturas que la llamada ya lee sola
   (`LECTURAS`). Nada que mande mensajes, dependa de la hora o toque lo delicado de la casa
   (alarma, garaje, cámaras: lo decide quien llama, con `casa_delicado`).
3. **Lo olvidado no vuelve.** Si dice «olvida ese reflejo», la misma firma no se le vuelve a
   proponer aunque la siga pidiendo igual.

El estado es un dict serializable a JSON: `{"reflejos": {id: reflejo}}`.
"""

from __future__ import annotations

import hashlib
import json
import re

# La misma lista que `telefono/simulador/aprender.js`: si una cambia, la otra también.
ACCIONES = frozenset({
    "casa_ordenar", "tele", "musica_control", "musica_poner", "pc_abrir", "pc_multimedia",
    "pc_bloquear", "encender_pc", "apagar_pc", "suspender_pc", "casa_holograma", "estoy_despierto",
})
LECTURAS = frozenset({"briefing", "semana", "correo", "tareas", "whatsapp"})

MAX_FRASE = 70
MAX_FRASES = 8
MAX_ENTRADA = 600          # caracteres del JSON de argumentos
MAX_REFLEJOS = 60
MIN_VECES = 3
MIN_DIAS = 2
PREGUNTAS_POR_NOCHE = 3
REPREGUNTAR_DIAS = 14
MAX_PREGUNTAS = 2

_FRASE_RE = re.compile(r"^[a-z0-9+ ]{2,%d}$" % MAX_FRASE)

ESTADOS = ("propuesto", "activo", "olvidado")


def vacio() -> dict:
    return {"reflejos": {}}


def estable(v) -> str:
    """El mismo JSON que `aprender.estable`: claves ordenadas y sin espacios."""
    return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def firma(tipo: str, herramienta: str = "", entrada=None, que: str = "") -> str:
    if tipo == "lectura":
        return f"lectura:{que}"
    return f"accion:{herramienta}:{estable(entrada or {})}"


def id_de(f: str) -> str:
    return "r" + hashlib.sha1(f.encode("utf-8")).hexdigest()[:10]


def validar(c, casa_delicado=None) -> tuple:
    """Un candidato del repaso, limpio y comprobado: `(candidato, "")` o `(None, motivo)`.

    No se fía de que el repaso haya filtrado: la lista de herramientas, la frontera de la
    casa y las frases se miran aquí otra vez, que es quien guarda lo que luego se ejecuta.
    """
    if not isinstance(c, dict):
        return None, "no es un candidato"
    tipo = c.get("tipo")
    frases = []
    for f in c.get("frases") or []:
        f = str(f or "").strip()
        if _FRASE_RE.match(f) and f not in frases:
            frases.append(f)
    if not frases:
        return None, "sin frases válidas"
    try:
        veces, dias = int(c.get("veces") or 0), int(c.get("dias") or 0)
    except (TypeError, ValueError):
        return None, "cuentas raras"
    if veces < MIN_VECES or dias < MIN_DIAS:
        return None, "pocas veces"
    limpio = {"tipo": tipo, "frases": frases[:MAX_FRASES], "veces": veces, "dias": dias,
              "voz": str(c.get("voz") or "")[:160], "ultima": str(c.get("ultima") or "")[:40]}
    if tipo == "lectura":
        que = str(c.get("que") or "")
        if que not in LECTURAS:
            return None, f"lectura no permitida ({que[:20]})"
        limpio["que"] = que
    elif tipo == "accion":
        herramienta = str(c.get("herramienta") or "")
        entrada = c.get("entrada")
        if herramienta not in ACCIONES:
            return None, f"herramienta no permitida ({herramienta[:30]})"
        if not isinstance(entrada, dict) or len(estable(entrada)) > MAX_ENTRADA:
            return None, "argumentos raros"
        if casa_delicado and casa_delicado(herramienta, entrada):
            return None, "toca algo delicado de la casa"
        limpio["herramienta"], limpio["entrada"] = herramienta, entrada
    else:
        return None, "tipo desconocido"
    limpio["firma"] = firma(tipo, limpio.get("herramienta", ""), limpio.get("entrada"),
                            limpio.get("que", ""))
    return limpio, ""


def _dias_entre(a: str, b: str) -> float:
    from datetime import datetime
    try:
        return (datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() / 86400
    except (TypeError, ValueError):
        return 1e9


def proponer(estado: dict, candidatos, ahora: str, casa_delicado=None) -> tuple:
    """Mete los candidatos de una noche. Devuelve `(estado, a_preguntar, cuentas)`.

    `a_preguntar` son los ids que hay que preguntarle ahora (como mucho
    PREGUNTAS_POR_NOCHE). Quien llama apunta con `preguntado` los que de verdad salieron.
    """
    estado = estado if isinstance(estado, dict) and isinstance(estado.get("reflejos"), dict) else vacio()
    reflejos = estado["reflejos"]
    cuentas = {"propuestos": 0, "ya": 0, "rechazados": 0, "motivos": []}
    a_preguntar = []
    for c in (candidatos or [])[:50]:
        limpio, motivo = validar(c, casa_delicado)
        if not limpio:
            cuentas["rechazados"] += 1
            cuentas["motivos"].append(motivo)
            continue
        rid = id_de(limpio["firma"])
        r = reflejos.get(rid)
        if r is None:
            if len(reflejos) >= MAX_REFLEJOS:
                cuentas["rechazados"] += 1
                cuentas["motivos"].append("demasiados reflejos guardados")
                continue
            r = {**limpio, "id": rid, "estado": "propuesto", "creado": ahora, "preguntas": 0,
                 "preguntado": "", "usos": 0, "ultimo_uso": ""}
            reflejos[rid] = r
        else:
            cuentas["ya"] += 1
            if r.get("estado") == "olvidado":
                continue
            # Sus maneras de pedirlo crecen: es la misma acción, dicha con otras palabras suyas.
            r["frases"] = (r.get("frases") or []) + [f for f in limpio["frases"] if f not in (r.get("frases") or [])]
            r["frases"] = r["frases"][:MAX_FRASES]
            r["veces"], r["dias"] = max(r.get("veces", 0), limpio["veces"]), max(r.get("dias", 0), limpio["dias"])
            r["voz"], r["ultima"] = limpio["voz"] or r.get("voz", ""), limpio["ultima"] or r.get("ultima", "")
        if r["estado"] != "propuesto" or r.get("preguntas", 0) >= MAX_PREGUNTAS:
            continue
        if r.get("preguntado") and _dias_entre(r["preguntado"], ahora) < REPREGUNTAR_DIAS:
            continue
        if len(a_preguntar) < PREGUNTAS_POR_NOCHE:
            a_preguntar.append(rid)
    cuentas["propuestos"] = len(a_preguntar)
    return estado, a_preguntar, cuentas


def preguntado(estado: dict, rid: str, ahora: str) -> None:
    r = (estado.get("reflejos") or {}).get(rid)
    if r:
        r["preguntado"] = ahora
        r["preguntas"] = int(r.get("preguntas") or 0) + 1


def activar(estado: dict, rid: str, ahora: str) -> tuple:
    """Su «sí». `(reflejo, "")` o `(None, motivo)`."""
    r = (estado.get("reflejos") or {}).get(str(rid or ""))
    if not r:
        return None, "Ese reflejo ya no existe."
    if r.get("estado") == "olvidado":
        return None, "Ese reflejo lo olvidó usted; no lo vuelvo a encender sin que me lo pida."
    r["estado"] = "activo"
    r["activado"] = ahora
    return r, ""


def olvidar(estado: dict, rid: str, ahora: str) -> tuple:
    r = (estado.get("reflejos") or {}).get(str(rid or ""))
    if not r or r.get("estado") == "olvidado":
        return None, "No encuentro ese reflejo."
    r["estado"] = "olvidado"
    r["olvidado"] = ahora
    return r, ""


def usar(estado: dict, rid: str, ahora: str) -> tuple:
    """Un uso en una llamada. `(reflejo, "")` si está activo; si no, `(None, motivo)`."""
    r = (estado.get("reflejos") or {}).get(str(rid or ""))
    if not r or r.get("estado") != "activo":
        return None, "Ese reflejo ya no está activo"
    r["usos"] = int(r.get("usos") or 0) + 1
    r["ultimo_uso"] = ahora
    return r, ""


def resumen(r: dict) -> str:
    """Qué hace, en corto: «leer semana» o «casa_ordenar switch.turn_on switch.jardin»."""
    if r.get("tipo") == "lectura":
        return f"leer {r.get('que')}"
    valores = [str(v) for v in (r.get("entrada") or {}).values() if isinstance(v, (str, int, float))]
    return " ".join([str(r.get("herramienta") or "")] + valores)[:120]


def pregunta(r: dict) -> str:
    """El texto del móvil: qué frase, qué hará y por qué se lo propone."""
    frases = r.get("frases") or []
    dichas = "«" + frases[0] + "»" + (f" (o {', '.join('«' + f + '»' for f in frases[1:3])})" if len(frases) > 1 else "")
    voz = f" La última vez contesté «{r['voz']}»." if r.get("voz") else ""
    return (f"Cuando diga {dichas}, hacerlo al momento sin pensarlo: {resumen(r)}. "
            f"Lo ha pedido así {r.get('veces')} veces en {r.get('dias')} días, siempre igual.{voz}")


def activos(estado: dict) -> list:
    """Lo que necesita la llamada: solo los activos, sin argumentos (los ejecuta el backend)."""
    fuera = []
    for r in (estado.get("reflejos") or {}).values():
        if r.get("estado") != "activo":
            continue
        d = {"id": r["id"], "tipo": r["tipo"], "frases": r.get("frases") or [], "resumen": resumen(r)}
        if r["tipo"] == "lectura":
            d["que"] = r.get("que")
        else:
            d["herramienta"] = r.get("herramienta")
        fuera.append(d)
    return sorted(fuera, key=lambda d: d["id"])


def listar(estado: dict) -> list:
    """Para «¿qué reflejos tienes?»: activos y pendientes, numerados, lo más usado arriba."""
    vivos = [r for r in (estado.get("reflejos") or {}).values() if r.get("estado") in ("activo", "propuesto")]
    vivos.sort(key=lambda r: (r.get("estado") != "activo", -int(r.get("usos") or 0), r.get("creado") or ""))
    return [{"numero": i, "id": r["id"], "estado": r["estado"], "frases": r.get("frases") or [],
             "hace": resumen(r), "usos": int(r.get("usos") or 0), "aprendido_de": f"{r.get('veces')} veces en {r.get('dias')} días"}
            for i, r in enumerate(vivos, 1)]


def buscar(estado: dict, numero=None, frase: str = "") -> str:
    """El id de un reflejo por su número en `listar` o por una de sus frases; "" si no."""
    vivos = listar(estado)
    if numero is not None:
        try:
            n = int(numero)
        except (TypeError, ValueError):
            n = 0
        for r in vivos:
            if r["numero"] == n:
                return r["id"]
    f = " ".join(str(frase or "").lower().split())
    if f:
        for r in vivos:
            if any(f == x or f in x for x in r["frases"]):
                return r["id"]
    return ""
