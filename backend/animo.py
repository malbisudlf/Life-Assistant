"""Le nota el día en la voz (2026-12-18). Lógica pura, sin red ni reloj.

La llamada mide cómo suena cada frase que Mikel le dice a Jarvis (`voice-app/lib/
prosodia.js`: tono, cuánto varía, ritmo, pausas) y la manda aquí sin el audio ni el texto.
Comparado con SU propia voz de las semanas anteriores y cruzado con lo que dice el cuerpo
esa mañana (HRV, pulso en reposo, sueño), sale cómo viene hoy: «cargado» (cansado o tenso),
«normal» o «en forma». Con «cargado», el teléfono contesta más corto, dice solo lo
importante y ofrece mover lo que se pueda (`linea_contexto`). Ver docs/REFLEJOS.md, «Le
nota el día».

Reglas:

1. **Contra sí mismo, nunca contra una norma.** La base es la mediana de sus días con
   datos de las últimas BASE_DIAS, y cuánto se aparta hoy se mide en desviaciones robustas
   (MAD), con un suelo para que un día de base muy quieta no convierta en alarma una
   décima.
2. **La voz sola no basta para decir «cargado»** salvo que se salga mucho: necesita una
   señal del cuerpo que lo confirme. Y sin bastantes frases hoy (MIN_TURNOS, MIN_HABLA_S)
   o sin base (MIN_DIAS_BASE), la voz no opina: se dice.
3. **El volumen se guarda y no se juzga**: depende de si llama del coche o del altavoz.
4. **Lo que no se puede mirar se dice**, como en el pre-mortem.

Cansado y tenso suenan distinto: cansado es más lento, más plano y con más pausas
(«apagado»); tenso, más rápido, más agudo y sin pausas («acelerado»).
"""

from __future__ import annotations

import math
from datetime import date, timedelta

RASGOS = ("tono", "tono_var", "ritmo", "pausas", "volumen", "habla")
_RANGOS = {"tono": (50.0, 400.0), "tono_var": (0.0, 24.0), "ritmo": (0.5, 15.0),
           "pausas": (0.0, 1.0), "volumen": (-90.0, 0.0), "habla": (0.0, 30.0)}

CONFIG_DEFECTO = {
    "min_turnos":     5,      # frases de hoy para que la voz opine
    "min_habla_s":    15.0,   # segundos de habla de hoy
    "min_dias_base":  7,      # días con datos en la base
    "base_dias":      28,     # cuántos días atrás mira la base
    "max_dias":       120,    # cuánto se guarda
    "max_turnos_dia": 300,
    # Suelos de la desviación (por debajo, una base muy quieta exageraría todo)
    "suelo": {"tono_st": 0.6, "tono_var": 0.4, "ritmo": 0.25, "pausas": 0.04},
    # A partir de cuánto la voz cuenta como señal (en desviaciones)
    "voz_umbral":     1.0,
    "voz_sola":       1.8,    # a partir de aquí, la voz sola basta
    # El cuerpo
    "hrv_bajo":       0.85,   # HRV de hoy por debajo del 85 % de su mes
    "fc_alta":        1.05,   # pulso en reposo por encima del 105 %
    "sueno_corto_h":  6.0,
    "hrv_bien":       1.05,
    "sueno_bien_h":   7.0,
}


def _cfg(config):
    c = dict(CONFIG_DEFECTO)
    c.update(config or {})
    return c


def limpiar_rasgos(d) -> dict | None:
    """Los rasgos de una frase, comprobados. None si no sirven."""
    if not isinstance(d, dict):
        return None
    fuera = {}
    for k in RASGOS:
        v = d.get(k)
        if v is None:
            continue
        try:
            v = float(v)
        except (TypeError, ValueError):
            return None
        lo, hi = _RANGOS[k]
        if not math.isfinite(v) or not lo <= v <= hi:
            return None
        fuera[k] = round(v, 3)
    if "tono" not in fuera or "habla" not in fuera or fuera["habla"] < 1:
        return None
    return fuera


def anotar(estado: dict, dia: str, llamada: str, rasgos: dict, config=None) -> dict:
    """Mete una frase en su día. `estado` = `{"dias": {AAAA-MM-DD: {"turnos": [...], "llamadas": [...]}}}`."""
    c = _cfg(config)
    estado = estado if isinstance(estado, dict) and isinstance(estado.get("dias"), dict) else {"dias": {}}
    d = estado["dias"].setdefault(dia, {"turnos": [], "llamadas": []})
    d["turnos"] = (d.get("turnos") or [])[-(c["max_turnos_dia"] - 1):] + [rasgos]
    if llamada and llamada not in (d.get("llamadas") or []):
        d["llamadas"] = ((d.get("llamadas") or []) + [llamada])[-50:]
    for viejo in sorted(estado["dias"])[:-c["max_dias"]]:
        del estado["dias"][viejo]
    return estado


def _mediana(xs):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def resumen_dia(dia: dict | None) -> dict:
    """Las medianas de un día. Ponderar por frase y no por segundo: una parrafada no pesa diez."""
    turnos = (dia or {}).get("turnos") or []
    fuera = {"n": len(turnos), "habla_s": round(sum(t.get("habla") or 0 for t in turnos), 1),
             "llamadas": len((dia or {}).get("llamadas") or [])}
    for k in ("tono", "tono_var", "ritmo", "pausas", "volumen"):
        m = _mediana([t.get(k) for t in turnos])
        fuera[k] = None if m is None else round(m, 3)
    return fuera


def _suficiente(r: dict, c: dict) -> bool:
    return r["n"] >= c["min_turnos"] and r["habla_s"] >= c["min_habla_s"] and r.get("tono")


def _desvio(valores, suelo):
    """Mediana y desviación robusta (MAD × 1,4826), con su suelo."""
    med = _mediana(valores)
    if med is None:
        return None, None
    mad = _mediana([abs(v - med) for v in valores])
    return med, max(suelo, (mad or 0) * 1.4826)


def voz_del_dia(estado: dict, dia: str, config=None) -> dict:
    """Cómo suena `dia` frente a su base. `{"opina": bool, "motivo", "hoy", "base", "z",
    "apagado", "acelerado"}`."""
    c = _cfg(config)
    dias = (estado or {}).get("dias") or {}
    hoy = resumen_dia(dias.get(dia))
    try:
        d0 = date.fromisoformat(dia)
    except ValueError:
        return {"opina": False, "motivo": "fecha rara", "hoy": hoy}
    base = []
    for i in range(1, c["base_dias"] + 1):
        r = resumen_dia(dias.get((d0 - timedelta(days=i)).isoformat()))
        if _suficiente(r, c):
            base.append(r)
    salida = {"opina": False, "hoy": hoy, "dias_base": len(base)}
    if not _suficiente(hoy, c):
        salida["motivo"] = (f"hoy solo {hoy['n']} frases ({hoy['habla_s']:.0f} s de habla); "
                            f"hacen falta {c['min_turnos']} y {c['min_habla_s']:.0f} s")
        return salida
    if len(base) < c["min_dias_base"]:
        salida["motivo"] = f"solo {len(base)} días de base; hacen falta {c['min_dias_base']}"
        return salida
    s = c["suelo"]
    z, b = {}, {}
    # El tono, en semitonos sobre la mediana: 10 Hz no son lo mismo a 100 que a 200.
    med_tono, _ = _desvio([r["tono"] for r in base], 0)
    tonos_st = [12 * math.log2(r["tono"] / med_tono) for r in base]
    _, sd_st = _desvio(tonos_st, s["tono_st"])
    z["tono"] = 12 * math.log2(hoy["tono"] / med_tono) / sd_st
    b["tono"] = round(med_tono, 1)
    for k, suelo in (("tono_var", s["tono_var"]), ("ritmo", s["ritmo"]), ("pausas", s["pausas"])):
        valores = [r[k] for r in base if r.get(k) is not None]
        if hoy.get(k) is None or len(valores) < c["min_dias_base"]:
            continue
        med, sd = _desvio(valores, suelo)
        z[k], b[k] = (hoy[k] - med) / sd, round(med, 3)
    z = {k: round(v, 2) for k, v in z.items()}

    def media(partes):
        vals = [signo * z[k] * peso for k, signo, peso in partes if k in z]
        pesos = [peso for k, _, peso in partes if k in z]
        return round(sum(vals) / sum(pesos), 2) if pesos else 0.0

    salida.update({
        "opina": True, "base": b, "z": z,
        # Cansado: más lento, más plano, más pausas (y algo más grave).
        "apagado": media((("ritmo", -1, 1.0), ("tono_var", -1, 1.0), ("pausas", 1, 1.0), ("tono", -1, 0.5))),
        # Tenso: más rápido, más agudo, menos pausas.
        "acelerado": media((("ritmo", 1, 1.0), ("tono", 1, 1.0), ("pausas", -1, 0.7))),
    })
    return salida


def cuerpo(salud: dict | None, sueno_h, config=None) -> dict:
    """Lo que dice el cuerpo hoy, de `_brief_salud()` (hrv, fc_reposo con `ultimo`,
    `media_30d`, `n_30d`, `dias_atras`) y las horas de sueño de anoche."""
    c = _cfg(config)
    senales, bien, mirado = [], [], []
    for clave, nombre in (("hrv", "HRV"), ("fc_reposo", "pulso en reposo")):
        m = (salud or {}).get(clave) or {}
        if m.get("dias_atras") != 0 or not m.get("ultimo") or not m.get("media_30d") or (m.get("n_30d") or 0) < 7:
            continue
        mirado.append(clave)
        ratio = m["ultimo"] / m["media_30d"]
        pct = round((ratio - 1) * 100)
        if clave == "hrv" and ratio < c["hrv_bajo"]:
            senales.append(f"HRV {pct} % frente a su mes")
        elif clave == "fc_reposo" and ratio > c["fc_alta"]:
            senales.append(f"pulso en reposo +{pct} % frente a su mes")
        elif clave == "hrv" and ratio >= c["hrv_bien"]:
            bien.append(f"HRV +{pct} %")
    if isinstance(sueno_h, (int, float)) and sueno_h > 0:
        mirado.append("sueno")
        h, mn = int(sueno_h), int(round((sueno_h - int(sueno_h)) * 60))
        if sueno_h < c["sueno_corto_h"]:
            senales.append(f"ha dormido {h} h {mn:02d}")
        elif sueno_h >= c["sueno_bien_h"]:
            bien.append(f"ha dormido {h} h {mn:02d}")
    return {"senales": senales, "bien": bien, "mirado": mirado}


_NOMBRES_Z = {"ritmo": ("habla más lento", "habla más rápido"),
              "tono_var": ("la voz más plana", "la voz más viva"),
              "pausas": ("menos pausas", "más pausas"),
              "tono": ("la voz más grave", "la voz más aguda")}


def _senales_voz(v: dict, umbral: float, maximo: int = 2) -> list:
    """Las `maximo` más fuertes: con dos basta para entenderlo, y deja sitio al cuerpo."""
    fuera = []
    for k, (abajo, arriba) in _NOMBRES_Z.items():
        x = (v.get("z") or {}).get(k)
        if x is not None and abs(x) >= umbral:
            fuera.append((-abs(x), f"{abajo if x < 0 else arriba} de lo normal"))
    return [t for _a, t in sorted(fuera)[:maximo]]


def estado_del_dia(voz: dict, cuerpo_hoy: dict, config=None) -> dict:
    """El veredicto: `nivel` («cargado», «normal», «en_forma» o «sin_datos»), `como`
    («cansado» o «tenso» si está cargado) y las señales que lo sostienen, en palabras."""
    c = _cfg(config)
    cuerpo_hoy = cuerpo_hoy or {"senales": [], "bien": [], "mirado": []}
    opina = bool(voz.get("opina"))
    apagado, acelerado = voz.get("apagado", 0.0), voz.get("acelerado", 0.0)
    pico = max(apagado, acelerado) if opina else 0.0
    como = ("cansado" if apagado >= acelerado else "tenso") if opina and pico >= c["voz_umbral"] else None
    senales = (_senales_voz(voz, c["voz_umbral"]) if como else []) + list(cuerpo_hoy["senales"])
    n_cuerpo = len(cuerpo_hoy["senales"])
    if not opina and not cuerpo_hoy["mirado"]:
        nivel = "sin_datos"
    elif (como and (n_cuerpo or pico >= c["voz_sola"])) or n_cuerpo >= 2:
        nivel = "cargado"
        como = como or "cansado"
    elif not n_cuerpo and not como and cuerpo_hoy["bien"] and (not opina or apagado <= 0):
        nivel = "en_forma"
    else:
        nivel = "normal"
    return {"nivel": nivel, "como": como if nivel == "cargado" else None, "senales": senales,
            "bien": list(cuerpo_hoy["bien"]) if nivel == "en_forma" else [],
            "voz": {k: voz.get(k) for k in ("opina", "motivo", "z", "apagado", "acelerado", "dias_base")
                    if voz.get(k) is not None},
            "frases_hoy": (voz.get("hoy") or {}).get("n", 0)}


def linea_contexto(est: dict) -> str:
    """La línea para el teléfono al descolgar. Vacía salvo que hoy esté cargado."""
    if est.get("nivel") != "cargado":
        return ""
    return (f"HOY LE NOTO {est['como'].upper()} ({'; '.join(est['senales'][:4])}). Contesta más corto "
            "de lo normal, dile solo lo importante y, si encaja, ofrécele mover lo que se pueda "
            "mover. Puedes decírselo una vez y con tacto si viene a cuento; no insistas.")


def termometro(estado: dict, hasta: str, dias: int = 7, config=None) -> list:
    """La semana de la voz, día a día: `[(fecha, "cansado"|"tenso"|"normal"|"—", frases)]`.
    Solo la voz: el cuerpo de días pasados ya sale en el resto del informe."""
    c = _cfg(config)
    d0 = date.fromisoformat(hasta)
    fuera = []
    for i in range(dias - 1, -1, -1):
        dia = (d0 - timedelta(days=i)).isoformat()
        v = voz_del_dia(estado, dia, c)
        if not v.get("opina"):
            fuera.append((dia, "—", (v.get("hoy") or {}).get("n", 0)))
            continue
        pico = max(v["apagado"], v["acelerado"])
        etiqueta = ("cansado" if v["apagado"] >= v["acelerado"] else "tenso") if pico >= c["voz_umbral"] else "normal"
        fuera.append((dia, etiqueta, v["hoy"]["n"]))
    return fuera
