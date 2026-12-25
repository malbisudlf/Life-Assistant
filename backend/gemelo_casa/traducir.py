"""De una regla del gemelo al YAML de Home Assistant, y al revés. Ver docs/GEMELO.md.

- `a_automatizacion` + `yaml`: una regla ya probada, escrita como automatización. Es un
  TEXTO para que lo lea y lo pegue una persona: aquí no hay ni una llamada que instale nada.
- `de_automatizacion`: una automatización que ya existe, en el formato del reproductor. Solo
  si sale EXACTA: lo que no se puede expresar se dice, no se aproxima. Una cuenta hecha
  sobre media condición parecería tan buena como una de verdad.
"""
from __future__ import annotations

import json
import re

DIAS_HA = {"lun": "mon", "mar": "tue", "mie": "wed", "jue": "thu", "vie": "fri", "sab": "sat", "dom": "sun"}
DIAS_DE_HA = {v: k for k, v in DIAS_HA.items()}


class NoSeTraduce(ValueError):
    """Lo que pide la regla (o la automatización) no cabe en el otro lado. Lleva el porqué."""


# ── De la regla al YAML ───────────────────────────────────────────────────────

_ENCENDER = {"on": "turn_on", "off": "turn_off"}
_SERVICIOS = {
    "light": _ENCENDER, "switch": _ENCENDER, "fan": _ENCENDER, "input_boolean": _ENCENDER,
    "cover": {"open": "open_cover", "closed": "close_cover"},
    "lock": {"locked": "lock", "unlocked": "unlock"},
}


def servicio_de(entidad: str, estado: str) -> tuple:
    """(servicio, datos) que dejan `entidad` en `estado`."""
    dominio = entidad.split(".", 1)[0]
    if dominio == "climate":
        return "climate.set_hvac_mode", {"hvac_mode": estado}
    servicio = _SERVICIOS.get(dominio, {}).get(estado)
    if not servicio:
        raise NoSeTraduce(f"No sé qué orden deja {entidad} en «{estado}».")
    return f"{dominio}.{servicio}", {}


def _duracion(minutos) -> str:
    s = int(round(float(minutos) * 60))
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def _numero(v):
    n = float(v)
    return int(n) if n == int(n) else n


def _uno_o_lista(v):
    v = [str(x) for x in v] if isinstance(v, (list, tuple)) else [str(v)]
    return v[0] if len(v) == 1 else v


def _umbral(pieza: dict) -> dict:
    return {ha: _numero(pieza[k]) for k, ha in (("por_encima", "above"), ("por_debajo", "below")) if k in pieza}


def _condicion(s: dict) -> dict:
    if "entre" in s:
        desde, hasta = (f"{int(h):02d}:{int(m):02d}" for h, m in (str(x).split(":") for x in s["entre"]))
        c = {"condition": "time"}
        if desde != "00:00":
            c["after"] = f"{desde}:00"
        if hasta not in ("24:00", "00:00"):
            c["before"] = f"{hasta}:00"
        return c
    if "dias" in s:
        return {"condition": "time", "weekday": [DIAS_HA[d] for d in s["dias"]]}
    if "es" in s:
        return {"condition": "state", "entity_id": s["entidad"], "state": _uno_o_lista(s["es"])}
    if "no_es" in s:
        return {"condition": "not", "conditions": [
            {"condition": "state", "entity_id": s["entidad"], "state": _uno_o_lista(s["no_es"])}]}
    return {"condition": "numeric_state", "entity_id": s["entidad"], **_umbral(s)}


def a_automatizacion(regla: dict, rechazo=lambda servicio, entidad: "") -> dict:
    """La regla como automatización. `rechazo(servicio, entidad)` dice por qué algo no se
    puede dejar puesto solo (abrir el garaje, quitar la alarma), o ""."""
    c = regla["cuando"]
    if "a_las" in c:
        h, m = str(c["a_las"]).split(":")
        disparador = {"trigger": "time", "at": f"{int(h):02d}:{int(m):02d}:00"}
    elif "pasa_a" in c:
        disparador = {"trigger": "state", "entity_id": c["entidad"]}
        if "de" in c:
            disparador["from"] = _uno_o_lista(c["de"])
        disparador["to"] = _uno_o_lista(c["pasa_a"])
    else:
        disparador = {"trigger": "numeric_state", "entity_id": c["entidad"], **_umbral(c)}
    if float(c.get("durante_min") or 0):
        disparador["for"] = _duracion(c["durante_min"])
    # «De 00:00 a 24:00» es siempre: no hay condición que escribir.
    condiciones = [c for c in map(_condicion, regla.get("si") or []) if c != {"condition": "time"}]
    espera = int(round(float(regla.get("espera_min") or 0) * 60))
    if espera:
        # Home Assistant no tiene «espera entre disparos»: se mira cuándo saltó la última vez.
        condiciones.append({"condition": "template", "value_template":
                            "{{ this.attributes.last_triggered is none or "
                            f"(now() - this.attributes.last_triggered).total_seconds() >= {espera} }}}}"})
    entonces = regla.get("entonces") or {}
    if entonces.get("entidad"):
        servicio, datos = servicio_de(entonces["entidad"], str(entonces.get("estado")))
        motivo = rechazo(servicio, entonces["entidad"])
        if motivo:
            raise NoSeTraduce(motivo)
        accion = {"action": servicio, "target": {"entity_id": entonces["entidad"]}}
        if datos:
            accion["data"] = datos
    else:
        accion = {"action": "persistent_notification.create",
                  "data": {"message": str(entonces.get("avisar") or regla.get("descripcion") or "Ha saltado la regla")}}
    nombre = str(regla.get("descripcion") or regla.get("id") or "Propuesta del gemelo")
    return {"alias": nombre[:100], "triggers": [disparador], "conditions": condiciones,
            "actions": [accion], "mode": "single"}


def _escalar(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    v = str(v)
    # Un id o un verbo van a pelo; lo demás, entre comillas. `on` y `off` sin ellas serían
    # un sí y un no, y «22:00:00», un número: es el error clásico al escribir esto a mano.
    if re.fullmatch(r"[a-z_]+\.[a-z0-9_]+", v) or (
            re.fullmatch(r"[a-z_]{3,}", v) and v not in ("yes", "off", "true", "false", "null")):
        return v
    # En YAML, una cadena de JSON es una cadena entre comillas dobles.
    return json.dumps(v, ensure_ascii=False)


def yaml(valor, sangria: int = 0) -> str:
    """YAML de lo que sale de `a_automatizacion` (diccionarios, listas, texto y números). A
    mano, que el backend no lleva ninguna librería de YAML y esto cabe en veinte líneas."""
    margen = "  " * sangria
    lineas = []
    if isinstance(valor, dict):
        for k, v in valor.items():
            if isinstance(v, (dict, list)) and v:
                lineas += [f"{margen}{k}:", yaml(v, sangria + 1)]
            else:
                lineas.append(f"{margen}{k}: " + ("[]" if v == [] else "{}" if v == {} else _escalar(v)))
    else:
        for v in valor:
            if isinstance(v, dict) and v:
                dentro = yaml(v, sangria + 1)
                lineas.append(f"{margen}- {dentro[len(margen) + 2:]}")
            else:
                lineas.append(f"{margen}- {_escalar(v)}")
    return "\n".join(lineas)


# ── De una automatización a la regla ─────────────────────────────────────────

def _lista(v) -> list:
    return [] if v is None else list(v) if isinstance(v, (list, tuple)) else [v]


def _apagada(pieza) -> bool:
    return isinstance(pieza, dict) and pieza.get("enabled") is False


def _solo(pieza: dict, claves: set, que: str) -> None:
    sobran = set(pieza) - claves - {"enabled", "id", "alias", "variables"}
    if sobran:
        raise NoSeTraduce(f"{que} usa {', '.join(sorted(sobran))}")


def _estados(v, que: str) -> list:
    estados = _lista(v)
    if not estados or any(x is None or isinstance(x, dict) for x in estados):
        raise NoSeTraduce(f"{que} salta con cualquier cambio, no con uno concreto")
    # Un `on` sin comillas llega como un sí de verdad.
    return [("on" if x else "off") if isinstance(x, bool) else str(x) for x in estados]


def _minutos(v) -> float:
    """`for`: «00:10:00», segundos, o {minutes: 10}."""
    try:
        if isinstance(v, dict):
            if set(v) - {"days", "hours", "minutes", "seconds"}:
                raise ValueError
            return (float(v.get("days") or 0) * 1440 + float(v.get("hours") or 0) * 60
                    + float(v.get("minutes") or 0) + float(v.get("seconds") or 0) / 60)
        if isinstance(v, str) and ":" in v:
            h, m, *s = v.split(":")
            return int(h) * 60 + int(m) + (float(s[0]) / 60 if s else 0)
        return float(v) / 60
    except (TypeError, ValueError):
        raise NoSeTraduce("la espera sale de una plantilla") from None


def _hora(v) -> str:
    """«HH:MM[:SS]» → «HH:MM». «23:59:59» es el final del día, no un minuto antes."""
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", str(v))
    if not m:
        raise NoSeTraduce("la hora sale de un ayudante o de un sensor")
    total = int(m[1]) * 60 + int(m[2]) + (1 if m[3] == "59" else 0)
    if m[3] not in (None, "00", "59"):
        raise NoSeTraduce("la hora lleva segundos")
    return f"{total // 60:02d}:{total % 60:02d}"


def _dias(v) -> list:
    dias = [DIAS_DE_HA.get(str(d)) for d in _lista(v)]
    if not dias or None in dias:
        raise NoSeTraduce("los días salen de otro sitio")
    return dias


def _umbrales(pieza: dict) -> list:
    """[{"por_encima": n}, {"por_debajo": n}], los que haya. Con otra entidad, no se puede."""
    salida = []
    for ha, k in (("above", "por_encima"), ("below", "por_debajo")):
        if pieza.get(ha) is not None:
            try:
                salida.append({k: float(pieza[ha])})
            except (TypeError, ValueError):
                raise NoSeTraduce("compara un número con otro sensor") from None
    if not salida:
        raise NoSeTraduce("compara un número sin decir con cuál")
    return salida


def _disparadores(t: dict, zona_casa: str = "zone.home") -> list:
    """Un disparador de Home Assistant → [(cuando, condiciones de más)]."""
    tipo = t.get("trigger") or t.get("platform")
    base = {"trigger", "platform"}
    if tipo == "state":
        _solo(t, base | {"entity_id", "to", "from", "for"}, "un disparador de estado")
        pasa_a = _estados(t.get("to"), "un disparador de estado")
        c = {"pasa_a": pasa_a}
        if t.get("from") is not None:
            c["de"] = _estados(t["from"], "un disparador de estado")
        if t.get("for") is not None:
            c["durante_min"] = _minutos(t["for"])
        return [({"entidad": str(e), **c}, []) for e in _lista(t.get("entity_id"))]
    if tipo == "numeric_state":
        _solo(t, base | {"entity_id", "above", "below", "for"}, "un disparador de número")
        umbral = _umbrales(t)
        if len(umbral) != 1:
            raise NoSeTraduce("salta dentro de una franja de números")
        c = dict(umbral[0], **({"durante_min": _minutos(t["for"])} if t.get("for") is not None else {}))
        return [({"entidad": str(e), **c}, []) for e in _lista(t.get("entity_id"))]
    if tipo == "time":
        _solo(t, base | {"at", "weekday"}, "un disparador de hora")
        dias = [{"dias": _dias(t["weekday"])}] if t.get("weekday") else []
        if any(isinstance(h, dict) for h in _lista(t.get("at"))):
            raise NoSeTraduce("la hora sale de un ayudante o de un sensor")
        return [({"a_las": _hora(h)}, dias) for h in _lista(t.get("at"))]
    if tipo == "sun":
        _solo(t, base | {"event", "offset"}, "un disparador del sol")
        try:
            desfase = _minutos(t["offset"]) if t.get("offset") else 0
        except NoSeTraduce:
            desfase = -1
        if desfase < 0 or str(t.get("offset") or "").startswith("-"):
            raise NoSeTraduce("salta un rato ANTES de que salga o se ponga el sol")
        c = {"entidad": "sun.sun", "pasa_a": "below_horizon" if t.get("event") == "sunset" else "above_horizon"}
        return [(dict(c, **({"durante_min": desfase} if desfase else {})), [])]
    if tipo == "zone":
        _solo(t, base | {"entity_id", "zone", "event"}, "un disparador de zona")
        if t.get("zone") != zona_casa or t.get("event") != "enter":
            raise NoSeTraduce("depende de una zona que no es llegar a casa")
        return [({"entidad": str(e), "pasa_a": "home"}, []) for e in _lista(t.get("entity_id"))]
    raise NoSeTraduce({
        "device": "usa un disparador de dispositivo, que no dice qué entidad mira",
        "webhook": "la lanza algo de fuera (un webhook), no la casa",
        "event": "salta con un evento, que no queda en el histórico",
        "homeassistant": "salta al arrancar Home Assistant",
        "time_pattern": "se repite cada cierto tiempo, pase lo que pase",
        "template": "decide con una plantilla",
        "mqtt": "salta con un mensaje de MQTT",
        "calendar": "salta con una cita de un calendario",
        "tag": "salta al leer una etiqueta",
        "conversation": "salta con una frase",
    }.get(tipo, f"usa un disparador que no conozco ({str(tipo)[:30]})"))


def _condiciones(c) -> list:
    """Una condición de Home Assistant → las del gemelo (todas se tienen que cumplir)."""
    if _apagada(c):
        return []
    if not isinstance(c, dict):
        raise NoSeTraduce("decide con una plantilla")
    tipo = c.get("condition")
    if tipo is None and set(c) == {"and"}:
        tipo, c = "and", {"condition": "and", "conditions": c["and"]}
    if tipo is None and set(c) == {"not"}:
        tipo, c = "not", {"condition": "not", "conditions": c["not"]}
    base = {"condition"}
    if tipo == "and":
        return [x for d in _lista(c.get("conditions")) for x in _condiciones(d)]
    if tipo == "state":
        _solo(c, base | {"entity_id", "state"}, "una condición de estado")
        es = _estados(c.get("state"), "una condición de estado")
        return [{"entidad": str(e), "es": es} for e in _lista(c.get("entity_id"))]
    if tipo == "numeric_state":
        _solo(c, base | {"entity_id", "above", "below"}, "una condición de número")
        return [{"entidad": str(e), **u} for e in _lista(c.get("entity_id")) for u in _umbrales(c)]
    if tipo == "time":
        _solo(c, base | {"after", "before", "weekday"}, "una condición de hora")
        salida = []
        if c.get("after") is not None or c.get("before") is not None:
            salida.append({"entre": [_hora(c.get("after") or "00:00"), _hora(c.get("before") or "24:00")]})
        if c.get("weekday"):
            salida.append({"dias": _dias(c["weekday"])})
        return salida
    if tipo == "sun":
        _solo(c, base | {"after", "before"}, "una condición del sol")
        # En Home Assistant «after: sunset» solo vale hasta medianoche; la noche entera son
        # las dos cosas a la vez, y es el único caso en que se unen con un «o».
        noche = {"entidad": "sun.sun", "es": ["below_horizon"]}
        cual = (c.get("after"), c.get("before"))
        if cual == ("sunset", "sunrise"):
            return [noche]
        if cual == ("sunrise", "sunset"):
            return [{"entidad": "sun.sun", "es": ["above_horizon"]}]
        if cual == ("sunset", None):
            return [noche, {"entre": ["12:00", "24:00"]}]
        if cual == (None, "sunrise"):
            return [noche, {"entre": ["00:00", "12:00"]}]
        raise NoSeTraduce("usa el sol de una forma que no sé reproducir")
    if tipo == "not":
        dentro = [x for x in _lista(c.get("conditions")) if not _apagada(x)]
        if len(dentro) == 1 and isinstance(dentro[0], dict) and dentro[0].get("condition") == "state":
            una = _condiciones(dentro[0])
            if len(una) == 1:
                return [{"entidad": una[0]["entidad"], "no_es": una[0]["es"]}]
        raise NoSeTraduce("tiene un «no» de varias cosas a la vez")
    raise NoSeTraduce({"template": "decide con una plantilla", "or": "tiene un «o» entre condiciones",
                       "trigger": "mira cuál de sus disparadores ha saltado",
                       "device": "usa una condición de dispositivo",
                       "zone": "mira dónde está alguien"}.get(tipo, f"usa una condición que no conozco ({str(tipo)[:30]})"))


def _decide_dentro(acciones) -> bool:
    """Si la automatización sigue decidiendo cosas después de saltar."""
    return any(isinstance(a, dict) and not _apagada(a)
               and set(a) & {"choose", "if", "condition", "wait_for_trigger", "wait_template", "repeat"}
               for a in _lista(acciones))


def de_automatizacion(conf: dict) -> tuple:
    """(reglas, matiz) de una automatización tal como la da Home Assistant. Son varias
    reglas si tiene varios disparadores (`reglas.reproducir_varias` las junta). Lanza
    `NoSeTraduce` con el motivo si algo no cabe en el formato."""
    disparadores = [t for t in _lista(conf.get("triggers", conf.get("trigger"))) if not _apagada(t)]
    if not disparadores:
        raise NoSeTraduce("no tiene ningún disparador")
    si = [x for c in _lista(conf.get("conditions", conf.get("condition"))) for x in _condiciones(c)]
    nombre = str(conf.get("alias") or "")[:100]
    reglas = []
    for t in disparadores:
        if not isinstance(t, dict):
            raise NoSeTraduce("usa un disparador que no conozco")
        for cuando, de_mas in _disparadores(t):
            reglas.append({"id": nombre, "cuando": cuando, "si": de_mas + si})
    if not reglas:
        raise NoSeTraduce("no dice qué aparato mira")
    return reglas, ("después de saltar aún decide más cosas"
                    if _decide_dentro(conf.get("actions", conf.get("action"))) else "")
