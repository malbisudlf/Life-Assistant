"""El pre-mortem del día: dónde se rompe hoy y qué lo evita. Lógica pura.

Un pre-mortem da el día por fracasado y pregunta POR QUÉ, antes de que pase. Cada fuente
del backend ya avisa de lo suyo por separado («Sal ya», «no llegas», la firma de
malestar); lo que ninguna ve es el CRUCE: el pádel de las 19:00 tras dormir cinco horas,
la entrega de las 23:59 en un día sin un solo hueco de hora y media, la lluvia justo en
el rato en que vas andando de la uni al gimnasio, el retraso de la primera cita que se
come las tres siguientes porque no tienen colchón.

Tres reglas que no se negocian:

1. **Reglas deterministas, no un modelo.** Cada riesgo sale de una condición cerrada con
   sus números, y la probabilidad y el impacto llevan su razón escrita. El modelo, si
   acaso, redacta lo que esto ya ha decidido.
2. **Cada riesgo trae UNA acción** que se hace con un «sí»: una herramienta de Jarvis que
   ya existe y sus argumentos exactos (mover un evento, reservar un bloque, un
   recordatorio a la hora justa). Aquí no se ejecuta nada: se propone.
3. **Lo que no se ha podido mirar se dice.** Sin tráfico no se afirma que no llegas, y
   un calendario caído no es un día tranquilo.

Sin red ni reloj: `ahora` llega de fuera, y los tests montan días sintéticos enteros.
El enganche (de dónde sale cada dato) está en `backend/main.py`, «PRE-MORTEM DEL DÍA».
Ver `docs/PREMORTEM.md`.
"""

from __future__ import annotations

import math
import re
import unicodedata
from datetime import date, datetime, timedelta

# ── Umbrales (constantes con su porqué; el enganche puede pasar otros en `config`) ────
CONFIG_DEFECTO = {
    # Minutos de holgura por debajo de los cuales llegar «justo» ya es un riesgo: aparcar,
    # subir, encontrar el aula.
    "holgura_min":        5,
    # Por debajo de esto, la noche no sostiene un entreno intenso.
    "sueno_min_h":        6.0,
    # La entrega pide un bloque seguido de al menos esto antes de la hora límite.
    "entrega_bloque_min": 90,
    # Lo que se reserva como mucho para una entrega (no se bloquea la tarde entera).
    "entrega_reserva_max": 120,
    # Hueco mínimo para hacer una tarea de To Do que vence hoy.
    "tarea_bloque_min":   30,
    # Probabilidad de lluvia (%) a partir de la cual se cuenta, y la de «seguro».
    "lluvia_media":       50,
    "lluvia_alta":        70,
    # Ventana de la comida y el hueco que hace falta dentro de ella.
    "comida_desde":       "13:00",
    "comida_hasta":       "16:00",
    "comida_min":         30,
    # Batería (%) por debajo de la cual un aparato que importa es un riesgo.
    "bateria_min":        20,
    # Dónde empieza y acaba el día útil cuando se buscan huecos.
    "dia_desde":          "08:00",
    "dia_hasta":          "22:00",
    # Cuántos riesgos como mucho: un pre-mortem con diez puntos no se lee.
    "max_riesgos":        5,
}

# Lo que cuenta como entreno PROPIO intenso, por palabras del título. Las sesiones que
# Mikel da como entrenador (las del preparador) no: son trabajo, y su riesgo es otro.
_PALABRAS_ENTRENO = ("gym", "gimnasio", "pesas", "padel", "crossfit", "hiit", "piscina",
                     "natacion", "nadar", "correr", "carrera", "rodaje", "series",
                     "futbol", "partido", "spinning", "bici", "entreno", "entrenamiento",
                     "fuerza", "boxeo")
# Lo que se hace a la intemperie: con lluvia no es incómodo, es que no se hace.
_PALABRAS_FUERA = ("padel", "correr", "carrera", "rodaje", "futbol", "partido", "bici",
                   "senderismo", "monte", "excursion", "terraza", "barbacoa")
# Lo que no se mueve con un «sí»: las clases no son tuyas, y una entrega es una hora
# límite, no una cita.
_NO_MOVIBLES = ("clase", "entrega", "trabajo")

NIVELES = {1: "baja", 2: "media", 3: "alta"}
NIVELES_IMPACTO = {1: "bajo", 2: "medio", 3: "alto"}
_HHMM = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


# ── Utilidades ────────────────────────────────────────────────────────────────

def _plano(texto: str) -> str:
    """Minúsculas y sin tildes, para buscar palabras sin que «Pádel» y «padel» difieran."""
    t = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    return t.lower()


def _tiene(titulo: str, palabras) -> bool:
    plano = _plano(titulo)
    return any(re.search(rf"\b{re.escape(p)}\b", plano) for p in palabras)


def _hm(dt: datetime) -> str:
    return dt.strftime("%H:%M")


def _a_las(dia: date, hhmm: str, tz) -> datetime:
    h, m = (int(x) for x in hhmm.split(":"))
    return datetime(dia.year, dia.month, dia.day, h, m, tzinfo=tz)


def _redondear_arriba(minutos: float, paso: int = 5) -> int:
    return int(math.ceil(max(0.0, minutos) / paso) * paso)


def huecos(ocupados, inicio: datetime, fin: datetime, minimo_min: int = 0) -> list:
    """Los tramos libres de [inicio, fin] de al menos `minimo_min`, en orden.

    `ocupados` son pares (ini, fin) en cualquier orden y solapados. Dos tramos que se
    tocan no dejan hueco entre medias.
    """
    if inicio >= fin:
        return []
    tramos = sorted((max(a, inicio), min(b, fin)) for a, b in ocupados
                    if min(b, fin) > max(a, inicio))
    libres, cursor = [], inicio
    for a, b in tramos:
        if a > cursor:
            libres.append((cursor, a))
        cursor = max(cursor, b)
    if cursor < fin:
        libres.append((cursor, fin))
    minimo = timedelta(minutes=max(0, int(minimo_min or 0)))
    return [(a, b) for a, b in libres if b - a >= minimo]


def _minutos(a: datetime, b: datetime) -> int:
    return int((b - a).total_seconds() // 60)


# ── Normalizar lo que llega ───────────────────────────────────────────────────

def clasificar(ev: dict, titulo_trabajo: str = "") -> str:
    """Qué tipo de compromiso es un evento: entrega, clase, trabajo, entreno u otro.

    El tipo decide dos cosas: cuánto duele llegar tarde (impacto) y si se puede mover
    con un «sí». Una entrega lleva el marcador de Moodle; una clase viene del calendario
    de clases; el trabajo es la sesión que da él como entrenador (`titulo_trabajo`, el
    mismo título que usa la alarma del entreno temprano).
    """
    if ev.get("tipo"):
        return ev["tipo"]
    titulo = ev.get("titulo") or ""
    if ev.get("entrega"):
        return "entrega"
    if ev.get("fuente") == "clases":
        return "clase"
    if titulo_trabajo and titulo_trabajo in titulo.lower():
        return "trabajo"
    # `deporte` es lo que ya dice el backend del evento (su calendario o su asunto).
    if ev.get("deporte") or _tiene(titulo, _PALABRAS_ENTRENO):
        return "entreno"
    return "otro"


def _impacto_de(ev: dict) -> tuple[int, str]:
    """Cuánto duele que ese compromiso salga mal, con la razón."""
    tipo = ev["tipo"]
    if tipo == "entrega":
        return 3, "una entrega fuera de plazo no tiene arreglo"
    if tipo == "trabajo":
        return 3, "es una sesión que da él: hay alguien esperándole"
    if ev.get("con_gente"):
        return 3, "hay más gente convocada"
    if tipo == "clase":
        return 2, "es una clase: llegar tarde se nota, pero se recupera"
    if tipo == "entreno":
        return 2, "es su entreno"
    return 2, "es un compromiso suyo"


def _movible(ev: dict) -> bool:
    return ev["tipo"] not in _NO_MOVIBLES and not ev.get("con_gente")


# ── Las reglas ────────────────────────────────────────────────────────────────
# Cada una recibe el día ya normalizado y devuelve una lista de riesgos. Un riesgo es:
#   {tipo, titulo, porque, probabilidad (1-3), razon_probabilidad, impacto (1-3),
#    razon_impacto, cuando (datetime), accion {herramienta, argumentos, frase}}

def _accion(herramienta: str, argumentos: dict, frase: str) -> dict:
    return {"herramienta": herramienta, "argumentos": argumentos, "frase": frase}


def _recordar(dia: date, cuando: datetime, texto: str, frase: str) -> dict:
    return _accion("recordarme", {"texto": texto, "fecha": cuando.date().isoformat(),
                                  "hora": _hm(cuando)}, frase)


def _ocupados(d: dict, ignorar=None) -> list:
    """Lo que ocupa el día: cada evento MÁS el trayecto medido para llegar a él.

    Sin esto, el rato de ir de la gestoría al laboratorio salía como «libre para comer».
    """
    salida, previo = [], None
    for e in d["eventos"]:
        if e is ignorar:
            continue
        ida = 0
        if previo is not None and e["lugar"] and previo["lugar"] != e["lugar"]:
            ida = d["trayectos"].get((previo["id"], e["id"]), 0)
        salida.append((e["ini"] - timedelta(minutes=ida), e["fin"]))
        previo = e
    return salida


def _hueco_para(d: dict, minutos: int, desde: datetime, hasta: datetime,
                ignorar=None) -> tuple | None:
    """El primer hueco de `minutos` entre `desde` y `hasta`, sin pisar nada del día."""
    ocupados = _ocupados(d, ignorar)
    for a, b in huecos(ocupados, desde, hasta, minutos):
        return a, a + timedelta(minutes=minutos)
    return None


def _cascada(d: dict, desde_idx: int, retraso: float) -> list:
    """Qué citas de detrás arrastran el retraso, y cuánto.

    El retraso se va comiendo con la holgura de cada tramo (el hueco menos el trayecto,
    si se conoce). Lo que queda se pasa a la siguiente. Es lo que convierte «llego diez
    minutos tarde a la primera» en «llego tarde a tres».
    """
    arrastra, evs = [], d["eventos"]
    for i in range(desde_idx, len(evs) - 1):
        a, b = evs[i], evs[i + 1]
        trayecto = d["trayectos"].get((a["id"], b["id"]), 0) if a["lugar"] != b["lugar"] else 0
        holgura = _minutos(a["fin"], b["ini"]) - trayecto
        retraso = retraso - max(0, holgura)
        if retraso <= 0:
            break
        arrastra.append({"titulo": b["titulo"], "minutos": _redondear_arriba(retraso)})
    return arrastra


def regla_no_cabe(d: dict) -> list:
    """Dos citas seguidas en sitios distintos entre las que el trayecto no cabe.

    Solo con el trayecto MEDIDO (Maps): sin él no se afirma nada, y el enganche lo dice
    en `sin_mirar`. Lo nuevo respecto al aviso de la noche (`_regla_no_llegas`) es la
    cascada: cuántas de las siguientes se lleva por delante.
    """
    salida, evs, cfg = [], d["eventos"], d["config"]
    for i in range(len(evs) - 1):
        a, b = evs[i], evs[i + 1]
        if not a["lugar"] or not b["lugar"] or a["lugar"] == b["lugar"]:
            continue
        if b["ini"] < a["fin"]:
            continue        # eso es un solape: otra regla
        trayecto = d["trayectos"].get((a["id"], b["id"]))
        if trayecto is None:
            continue
        hueco = _minutos(a["fin"], b["ini"])
        holgura = hueco - trayecto
        if holgura >= cfg["holgura_min"]:
            continue
        deficit = max(0, -holgura)
        if deficit >= 10:
            prob, razon_p = 3, f"faltan {deficit} min: el trayecto ({trayecto} min) no cabe en el hueco ({hueco} min)"
        elif deficit > 0:
            prob, razon_p = 2, f"faltan {deficit} min: el trayecto ({trayecto} min) apenas no cabe en el hueco ({hueco} min)"
        else:
            prob, razon_p = 2, f"llegas con {holgura} min de margen ({trayecto} min de trayecto en {hueco} de hueco)"
        imp, razon_i = _impacto_de(b)
        arrastra = _cascada(d, i + 1, deficit) if deficit else []
        if arrastra:
            imp = min(3, imp + 1)
            razon_i += "; y arrastra " + ", ".join(
                f"«{x['titulo']}» (+{x['minutos']} min)" for x in arrastra)
        porque = (f"«{a['titulo']}» acaba a las {_hm(a['fin'])} en {a['lugar']} y «{b['titulo']}» "
                  f"empieza a las {_hm(b['ini'])} en {b['lugar']}; el trayecto es de {trayecto} min.")
        accion = None
        mover = _redondear_arriba(deficit + cfg["holgura_min"])
        if deficit and _movible(b):
            nuevo_ini = b["ini"] + timedelta(minutes=mover)
            nuevo_fin = b["fin"] + timedelta(minutes=mover)
            siguiente = evs[i + 2] if i + 2 < len(evs) else None
            if not siguiente or nuevo_fin <= siguiente["ini"]:
                accion = _accion("editar_evento", {
                    "evento_id": b["id"], "fecha": nuevo_ini.date().isoformat(),
                    "hora_inicio": _hm(nuevo_ini), "hora_fin": _hm(nuevo_fin)},
                    f"¿Retraso «{b['titulo']}» {mover} minutos, a las {_hm(nuevo_ini)}?")
        if not accion:
            aviso = a["fin"] - timedelta(minutes=15)
            if b.get("con_gente") or b["tipo"] == "trabajo":
                accion = _recordar(d["fecha"], aviso,
                                   f"Avisa en «{b['titulo']}» de que llegas unos {max(deficit, 5)} min tarde",
                                   f"¿Le recuerdo a las {_hm(aviso)} que avise de que llega tarde a «{b['titulo']}»?")
            else:
                accion = _recordar(d["fecha"], aviso,
                                   f"Sal de «{a['titulo']}» en cuanto acabe: «{b['titulo']}» está a {trayecto} min",
                                   f"¿Le aviso a las {_hm(aviso)} para salir de «{a['titulo']}» sin entretenerse?")
        salida.append({"tipo": "no_cabe", "titulo": f"No llega a «{b['titulo']}»",
                       "porque": porque, "probabilidad": prob, "razon_probabilidad": razon_p,
                       "impacto": imp, "razon_impacto": razon_i, "cuando": b["ini"],
                       "accion": accion})
    return salida


def regla_solape(d: dict) -> list:
    """Dos compromisos a la vez. Outlook los deja convivir; el día no."""
    salida, evs = [], d["eventos"]
    for i, a in enumerate(evs):
        for b in evs[i + 1:]:
            if b["ini"] >= a["fin"]:
                break
            minutos = _minutos(b["ini"], min(a["fin"], b["fin"]))
            imp_a, _ = _impacto_de(a)
            imp_b, razon_b = _impacto_de(b)
            # Se mueve el que se pueda mover y duela menos; si ninguno, recordatorio.
            candidatos = [e for e in (b, a) if _movible(e)]
            accion = None
            for e in candidatos:
                otro = a if e is b else b
                dur = _minutos(e["ini"], e["fin"])
                hasta = _a_las(d["fecha"], d["config"]["dia_hasta"], e["ini"].tzinfo)
                hueco = _hueco_para(d, dur, otro["fin"], hasta, ignorar=e)
                if hueco:
                    accion = _accion("editar_evento", {
                        "evento_id": e["id"], "fecha": hueco[0].date().isoformat(),
                        "hora_inicio": _hm(hueco[0]), "hora_fin": _hm(hueco[1])},
                        f"¿Muevo «{e['titulo']}» a las {_hm(hueco[0])}, cuando acaba «{otro['titulo']}»?")
                    break
            if not accion:
                cuando = max(d["ahora"], a["ini"] - timedelta(hours=2))
                accion = _recordar(d["fecha"], cuando,
                                   f"Decide entre «{a['titulo']}» y «{b['titulo']}»: se pisan",
                                   f"¿Le recuerdo a las {_hm(cuando)} que decida entre las dos?")
            salida.append({
                "tipo": "solape", "titulo": f"«{a['titulo']}» y «{b['titulo']}» se pisan",
                "porque": f"«{a['titulo']}» ({_hm(a['ini'])}-{_hm(a['fin'])}) y «{b['titulo']}» "
                          f"({_hm(b['ini'])}-{_hm(b['fin'])}) coinciden {minutos} min.",
                "probabilidad": 3, "razon_probabilidad": "están las dos en el calendario a la misma hora",
                "impacto": max(imp_a, imp_b), "razon_impacto": razon_b if imp_b >= imp_a else _impacto_de(a)[1],
                "cuando": b["ini"], "accion": accion})
    return salida


def _senales_a_la_baja(recup: dict) -> list:
    """Cuáles de las tres señales del Watch están peor esta semana que en el mes.

    Mismos factores que la firma de malestar (`_regla_malestar`), y la misma exigencia de
    suelo: sin 3 días en la semana y 7 en el mes, esa señal no opina.
    """
    factores = {"fc_reposo": (1.03, "FC en reposo arriba"), "hrv": (0.95, "HRV abajo"),
                "respiracion": (1.02, "respiración arriba")}
    malas = []
    for clave, (factor, texto) in factores.items():
        m = (recup or {}).get(clave) or {}
        m7, m30 = m.get("media_7d"), m.get("media_30d")
        if not m7 or not m30 or (m.get("n_7d") or 0) < 3 or (m.get("n_30d") or 0) < 7:
            continue
        if (m7 > m30 * factor) if factor > 1 else (m7 < m30 * factor):
            malas.append(texto)
    return malas


def regla_recuperacion(d: dict) -> list:
    """Un entreno propio intenso un día en que el cuerpo no ha recuperado.

    Cruza la noche (horas de sueño) y las tres señales del Watch con la agenda: cada
    fuente sola ya existe; lo que no existía es decir «hoy, a las 19:00, ESE entreno».
    """
    sueno = (d.get("sueno") or {}).get("horas_anoche")
    malas = _senales_a_la_baja(d.get("recuperacion") or {})
    poco = sueno is not None and sueno < d["config"]["sueno_min_h"]
    if not poco and len(malas) < 2:
        return []
    salida = []
    for ev in d["eventos"]:
        if ev["tipo"] != "entreno" or ev["fin"] <= d["ahora"]:
            continue
        motivos = []
        if poco:
            motivos.append(f"ha dormido {sueno:.1f} h (por debajo de {d['config']['sueno_min_h']:g})")
        if malas:
            motivos.append(", ".join(malas) + " respecto a su mes")
        prob = 3 if (poco and len(malas) >= 2) else 2
        razon_p = " y ".join(motivos)
        accion = None
        manana = d.get("eventos_manana")
        if manana is not None and _movible(ev):
            ini_m, fin_m = ev["ini"] + timedelta(days=1), ev["fin"] + timedelta(days=1)
            if not any(e["ini"] < fin_m and ini_m < e["fin"] for e in manana):
                accion = _accion("editar_evento", {
                    "evento_id": ev["id"], "fecha": ini_m.date().isoformat(),
                    "hora_inicio": _hm(ini_m), "hora_fin": _hm(fin_m)},
                    f"¿Paso «{ev['titulo']}» a mañana a la misma hora? Mañana la tiene libre.")
        if not accion:
            aviso = max(d["ahora"], ev["ini"] - timedelta(hours=1))
            accion = _recordar(d["fecha"], aviso,
                               f"«{ev['titulo']}» en versión suave: hoy no ha recuperado",
                               f"¿Le recuerdo a las {_hm(aviso)} que hoy toca versión suave?")
        salida.append({
            "tipo": "recuperacion", "titulo": f"«{ev['titulo']}» sin haber recuperado",
            "porque": f"A las {_hm(ev['ini'])} tiene «{ev['titulo']}» y {razon_p}.",
            "probabilidad": prob, "razon_probabilidad": razon_p,
            "impacto": 2, "razon_impacto": "forzar sin recuperar es como llegan las lesiones y los días perdidos",
            "cuando": ev["ini"], "accion": accion})
    return salida


def _libre_hasta(d: dict, limite: datetime, minimo: int, ignorar=None) -> list:
    tz = limite.tzinfo
    inicio = max(d["ahora"], _a_las(d["fecha"], d["config"]["dia_desde"], tz))
    return huecos(_ocupados(d, ignorar), inicio, limite, minimo)


def regla_entrega(d: dict) -> list:
    """Una entrega que vence hoy y un día sin un bloque seguido para hacerla."""
    salida, cfg = [], d["config"]
    for ev in d["eventos"]:
        if ev["tipo"] != "entrega" or ev["ini"] <= d["ahora"]:
            continue
        if ev.get("hecha"):
            continue
        tz = ev["ini"].tzinfo
        # La hora límite manda, pero de madrugada no se trabaja: el día útil acaba antes.
        limite = min(ev["ini"], _a_las(d["fecha"], cfg["dia_hasta"], tz)) \
            if ev["ini"].date() == d["fecha"] else ev["ini"]
        libres = _libre_hasta(d, limite, 15, ignorar=ev)
        mayor = max(((b - a) for a, b in libres), default=timedelta(0))
        mayor_min = int(mayor.total_seconds() // 60)
        if mayor_min >= cfg["entrega_bloque_min"]:
            continue
        total = sum(_minutos(a, b) for a, b in libres)
        if total < 60:
            prob, razon_p = 3, f"entre ahora y la hora límite solo quedan {total} min libres, troceados"
        else:
            prob, razon_p = 2, (f"quedan {total} min libres, pero el bloque seguido más largo es de "
                                f"{mayor_min} (hacen falta {cfg['entrega_bloque_min']})")
        if libres and mayor_min >= 45:
            a, b = max(libres, key=lambda t: t[1] - t[0])
            fin = min(b, a + timedelta(minutes=cfg["entrega_reserva_max"]))
            accion = _accion("reservar_bloques", {"bloques": [{
                "titulo": f"Entrega: {ev['titulo']}", "fecha": a.date().isoformat(),
                "hora_inicio": _hm(a), "hora_fin": _hm(fin)}]},
                f"¿Le reservo de {_hm(a)} a {_hm(fin)} para la entrega, antes de que se llene?")
        else:
            cuando = d["ahora"] + timedelta(minutes=5)
            accion = _recordar(d["fecha"], cuando,
                               f"Hoy no hay hueco para «{ev['titulo']}»: decide qué quitas",
                               "No hay hueco para la entrega. ¿Le aviso en cinco minutos para decidir qué quita?")
        salida.append({
            "tipo": "entrega", "titulo": f"Entrega «{ev['titulo']}» sin hueco",
            "porque": f"«{ev['titulo']}» vence a las {_hm(ev['ini'])} y {razon_p}.",
            "probabilidad": prob, "razon_probabilidad": razon_p,
            "impacto": 3, "razon_impacto": "una entrega fuera de plazo no tiene arreglo",
            "cuando": ev["ini"], "accion": accion})
    return salida


def regla_tareas(d: dict) -> list:
    """Tareas de To Do que vencen hoy en un día sin un hueco para ninguna."""
    cfg = d["config"]
    hoy = [t for t in d.get("tareas") or [] if t.get("vence") == d["fecha"].isoformat()]
    if not hoy:
        return []
    tz = d["ahora"].tzinfo
    fin = _a_las(d["fecha"], cfg["dia_hasta"], tz)
    libres = _libre_hasta(d, fin, cfg["tarea_bloque_min"])
    if libres:
        return []
    nombres = ", ".join(f"«{t['titulo']}»" for t in hoy[:3])
    cuando = d["ahora"] + timedelta(minutes=5)
    return [{
        "tipo": "tareas", "titulo": f"{len(hoy)} tarea(s) que vencen hoy sin hueco",
        "porque": f"Vencen hoy {nombres} y no queda ningún hueco de {cfg['tarea_bloque_min']} min hasta las {cfg['dia_hasta']}.",
        "probabilidad": 2, "razon_probabilidad": "sin hueco, lo que vence hoy se queda para mañana",
        "impacto": 1, "razon_impacto": "una tarea suya: se mueve sin que le cueste a nadie",
        "cuando": fin,
        "accion": _recordar(d["fecha"], cuando, f"Mueve a mañana: {nombres}",
                            "¿Le recuerdo en cinco minutos que pase esas tareas a mañana?")}]


def _tramos_fuera(d: dict) -> list:
    """Cuándo está a la intemperie: el rato de ir a cada cita con sitio.

    Sin trayecto medido se cuentan 30 minutos antes. Lo de DENTRO de la cita solo cuenta
    si es algo que se hace fuera (pádel, correr).
    """
    tramos = []
    previo = None
    for ev in d["eventos"]:
        if not ev["lugar"]:
            continue
        trayecto = d["trayectos"].get((previo["id"], ev["id"])) if previo else None
        ida = trayecto if trayecto is not None else 30
        tramos.append((ev["ini"] - timedelta(minutes=ida), ev["ini"], ev))
        if _tiene(ev["titulo"], _PALABRAS_FUERA):
            tramos.append((ev["ini"], ev["fin"], ev))
        previo = ev
    return tramos


def regla_lluvia(d: dict) -> list:
    """Lluvia justo cuando va de un sitio a otro, o en lo que se hace al aire libre."""
    cfg, clima = d["config"], d.get("clima") or {}
    por_hora = clima.get("lluvia_por_hora") or {}
    tramos = [t for t in _tramos_fuera(d) if t[1] > d["ahora"]]
    if not tramos:
        return []
    peor, cuando_peor, ev_peor = 0, None, None
    for a, b, ev in tramos:
        h = a.replace(minute=0)
        while h < b:
            p = por_hora.get(h.hour)
            if p is not None and p > peor:
                peor, cuando_peor, ev_peor = p, max(h, a), ev
            h += timedelta(hours=1)
    fuente = "por horas"
    if not por_hora and clima.get("lluvia_prob_max") is not None:
        # Sin el dato por horas, el máximo del día cuenta con un escalón menos: no se
        # sabe si cae en tu rato fuera.
        peor, fuente = clima["lluvia_prob_max"], "máximo del día"
        cuando_peor, ev_peor = tramos[0][0], tramos[0][2]
    if peor < cfg["lluvia_media"]:
        return []
    prob = 3 if peor >= cfg["lluvia_alta"] else 2
    if fuente != "por horas":
        prob = max(1, prob - 1)
    al_aire = _tiene(ev_peor["titulo"], _PALABRAS_FUERA)
    imp, razon_i = (2, f"«{ev_peor['titulo']}» se hace fuera: con lluvia no se hace") if al_aire \
        else (1, "mojarse, o llegar tarde buscando dónde meterse")
    salida_casa = max(d["ahora"], tramos[0][0] - timedelta(minutes=10))
    if al_aire:
        accion = _recordar(d["fecha"], max(d["ahora"], ev_peor["ini"] - timedelta(hours=2)),
                           f"Mira el cielo antes de «{ev_peor['titulo']}»: {peor} % de lluvia",
                           f"¿Le aviso dos horas antes de «{ev_peor['titulo']}» para confirmarlo o cambiarlo?")
    else:
        accion = _recordar(d["fecha"], salida_casa, "Coge el paraguas",
                           f"¿Le recuerdo el paraguas a las {_hm(salida_casa)}, antes de salir?")
    return [{
        "tipo": "lluvia", "titulo": "Lluvia en su rato fuera",
        "porque": f"Un {peor} % de lluvia ({fuente}) hacia las {_hm(cuando_peor)}, cuando va a «{ev_peor['titulo']}».",
        "probabilidad": prob, "razon_probabilidad": f"{peor} % de probabilidad de lluvia ({fuente})",
        "impacto": imp, "razon_impacto": razon_i, "cuando": cuando_peor, "accion": accion}]


def regla_comida(d: dict) -> list:
    """Un día sin hueco para comer: la ventana de la comida llena de punta a punta."""
    cfg = d["config"]
    tz = d["ahora"].tzinfo
    desde = _a_las(d["fecha"], cfg["comida_desde"], tz)
    hasta = _a_las(d["fecha"], cfg["comida_hasta"], tz)
    if d["ahora"] >= hasta:
        return []
    dentro = [e for e in d["eventos"] if e["ini"] < hasta and desde < e["fin"]]
    if not dentro:
        return []
    ocupados = _ocupados(d)
    if huecos(ocupados, desde, hasta, cfg["comida_min"]):
        return []
    # Más amplio para encontrar sitio: hora y media antes (comer pronto, a las 11:30, es
    # comer) y media hora después.
    casi = huecos(ocupados, max(d["ahora"], desde - timedelta(minutes=90)),
                  hasta + timedelta(minutes=30), 20)
    if casi:
        a, b = max(casi, key=lambda t: t[1] - t[0])
        fin = min(b, a + timedelta(minutes=cfg["comida_min"]))
        accion = _accion("reservar_bloques", {"bloques": [{
            "titulo": "Comer", "fecha": a.date().isoformat(),
            "hora_inicio": _hm(a), "hora_fin": _hm(fin)}]},
            f"¿Le guardo de {_hm(a)} a {_hm(fin)} para comer?")
    else:
        cuando = max(d["ahora"], desde - timedelta(hours=2))
        accion = _recordar(d["fecha"], cuando, "Hoy no hay hueco para comer: llévate algo",
                           f"¿Le recuerdo a las {_hm(cuando)} que se lleve comida?")
    nombres = ", ".join(f"«{e['titulo']}»" for e in dentro[:3])
    return [{
        "tipo": "comida", "titulo": "Sin hueco para comer",
        "porque": f"Entre las {cfg['comida_desde']} y las {cfg['comida_hasta']} no hay {cfg['comida_min']} min "
                  f"seguidos libres ({nombres}).",
        "probabilidad": 2, "razon_probabilidad": "la ventana de la comida está llena en el calendario",
        "impacto": 2, "razon_impacto": "un día largo sin comer se paga a la tarde",
        "cuando": desde, "accion": accion}]


def regla_bateria(d: dict) -> list:
    """Un aparato que importa con la batería baja un día en que se sale de casa."""
    cfg = d["config"]
    fuera = [e for e in d["eventos"] if e["lugar"] and e["fin"] > d["ahora"]]
    salida = []
    for b in (d.get("casa") or {}).get("baterias") or []:
        nivel = b.get("nivel")
        if nivel is None or nivel > b.get("umbral", cfg["bateria_min"]):
            continue
        cuando = max(d["ahora"], (fuera[0]["ini"] - timedelta(minutes=60)) if fuera
                     else d["ahora"] + timedelta(minutes=5))
        salida.append({
            "tipo": "bateria", "titulo": f"{b['nombre']} con poca batería",
            "porque": f"{b['nombre']} está al {nivel} %" +
                      (f" y hoy sale a «{fuera[0]['titulo']}» a las {_hm(fuera[0]['ini'])}." if fuera else "."),
            "probabilidad": 3 if nivel <= 10 else 2,
            "razon_probabilidad": f"{nivel} % de batería (avisa por debajo de {b.get('umbral', cfg['bateria_min'])})",
            "impacto": 2 if fuera else 1,
            "razon_impacto": "se queda sin él fuera de casa" if fuera else "se nota en casa, se arregla en casa",
            "cuando": cuando,
            "accion": _recordar(d["fecha"], cuando, f"Carga {b['nombre']} ({nivel} %)",
                                f"¿Le recuerdo a las {_hm(cuando)} que cargue {b['nombre']}?")})
    return salida


def regla_compromisos(d: dict) -> list:
    """Lo que prometió por WhatsApp para hoy, contra un día sin sitio para hacerlo.

    Solo usa el plazo y con quién, nunca el texto del mensaje: lo escribió otra persona
    y lo resumió un modelo, y aquí no entra nada ajeno (`_ajeno_bloquea`). El qué, si
    hace falta, lo trae `whatsapp_pendientes`.
    """
    salida = []
    tz = d["ahora"].tzinfo
    fin_dia = _a_las(d["fecha"], d["config"]["dia_hasta"], tz)
    for c in d.get("compromisos") or []:
        if c.get("plazo") != d["fecha"].isoformat():
            continue
        limite = fin_dia
        if c.get("hora") and _HHMM.match(c["hora"]):
            limite = min(fin_dia, _a_las(d["fecha"], c["hora"], tz))
        if limite <= d["ahora"]:
            continue
        libres = _libre_hasta(d, limite, 15)
        con = c.get("con") or "alguien"
        if libres:
            prob, razon_p = 2, "con el día lleno, lo que no tiene hora en el calendario se olvida"
            cuando = libres[0][0]
        else:
            prob, razon_p = 3, f"no queda ni un hueco de 15 min antes de las {_hm(limite)}"
            cuando = max(d["ahora"], limite - timedelta(minutes=30))
        salida.append({
            "tipo": "compromiso", "titulo": f"Lo que le prometió a {con} para hoy",
            "porque": f"Tiene algo pendiente con {con} con plazo hoy" +
                      (f" a las {c['hora']}" if c.get("hora") else "") + ".",
            "probabilidad": prob, "razon_probabilidad": razon_p,
            "impacto": 2, "razon_impacto": f"{con} cuenta con ello",
            "cuando": limite,
            "accion": _recordar(d["fecha"], cuando, f"Lo pendiente con {con} (vence hoy)",
                                f"¿Le recuerdo lo de {con} a las {_hm(cuando)}, que tiene un hueco?")})
    return salida


REGLAS = (regla_no_cabe, regla_solape, regla_recuperacion, regla_entrega, regla_tareas,
          regla_lluvia, regla_comida, regla_bateria, regla_compromisos)


# ── El análisis ───────────────────────────────────────────────────────────────

def normalizar(dia: dict) -> dict:
    """Ordena los eventos, les pone tipo y descarta lo que no se puede medir."""
    cfg = {**CONFIG_DEFECTO, **(dia.get("config") or {})}
    trabajo = str(cfg.get("titulo_trabajo") or "").lower()

    def _ev(e):
        ini, fin = e["ini"], e["fin"]
        salida = {"id": str(e.get("id") or ""), "titulo": (e.get("titulo") or "(sin título)").strip(),
                  "ini": ini, "fin": fin if fin > ini else ini + timedelta(minutes=1),
                  "lugar": (e.get("lugar") or "").strip(), "con_gente": bool(e.get("con_gente")),
                  "hecha": bool(e.get("hecha")), "fuente": e.get("fuente") or "outlook",
                  "entrega": bool(e.get("entrega")), "deporte": bool(e.get("deporte")),
                  "tipo": e.get("tipo")}
        salida["tipo"] = clasificar(salida, trabajo)
        return salida

    eventos = sorted((_ev(e) for e in dia.get("eventos") or [] if not e.get("todo_el_dia")),
                     key=lambda e: (e["ini"], e["fin"]))
    manana = dia.get("eventos_manana")
    return {
        "fecha":       dia["fecha"],
        "ahora":       dia["ahora"],
        "config":      cfg,
        "eventos":     eventos,
        "eventos_manana": None if manana is None else
                          [_ev(e) for e in manana if not e.get("todo_el_dia")],
        "trayectos":   dict(dia.get("trayectos") or {}),
        "clima":       dia.get("clima") or {},
        "sueno":       dia.get("sueno") or {},
        "recuperacion": dia.get("recuperacion") or {},
        "casa":        dia.get("casa") or {},
        "compromisos": dia.get("compromisos") or [],
        "tareas":      dia.get("tareas") or [],
    }


def analizar(dia: dict) -> dict:
    """El pre-mortem de un día: los riesgos ordenados, cada uno con su acción.

    `dia` lleva `fecha`, `ahora` y lo que haya de cada fuente; lo que falte no se
    inventa: esa regla simplemente no tiene con qué. `fuentes` ({nombre: "ok"|motivo})
    pasa tal cual a `sin_mirar` para que la respuesta diga qué no se ha podido cruzar.
    """
    d = normalizar(dia)
    riesgos = []
    for regla in REGLAS:
        riesgos.extend(regla(d))
    for r in riesgos:
        r["puntuacion"] = r["probabilidad"] * r["impacto"]
    # Lo peor primero; a igualdad, lo que antes pasa.
    riesgos.sort(key=lambda r: (-r["puntuacion"], r["cuando"]))
    tope = d["config"]["max_riesgos"]
    fuera = len(riesgos) - tope
    riesgos = riesgos[:tope]
    sin_mirar = [f"{k}: {v}" for k, v in (dia.get("fuentes") or {}).items() if v != "ok"]
    return {
        "fecha":    d["fecha"].isoformat(),
        "riesgos":  [_publico(r, i + 1) for i, r in enumerate(riesgos)],
        "mas":      max(0, fuera),
        "sin_mirar": sin_mirar,
        "resumen":  resumen(riesgos, sin_mirar),
    }


def _publico(r: dict, n: int) -> dict:
    """Un riesgo tal como sale: con niveles en palabras y la hora en texto."""
    return {
        "n":            n,
        "tipo":         r["tipo"],
        "titulo":       r["titulo"],
        "porque":       r["porque"],
        "probabilidad": {"nivel": NIVELES[r["probabilidad"]], "razon": r["razon_probabilidad"]},
        "impacto":      {"nivel": NIVELES_IMPACTO[r["impacto"]], "razon": r["razon_impacto"]},
        "puntuacion":   r["puntuacion"],
        "cuando":       _hm(r["cuando"]),
        "accion":       r["accion"],
    }


def resumen(riesgos: list, sin_mirar: list) -> str:
    """Una frase, sin modelo: cuántos puntos débiles y cuál es el peor."""
    nota = f" Sin mirar: {'; '.join(sin_mirar)}." if sin_mirar else ""
    if not riesgos:
        return "No veo dónde se rompe el día con lo que he podido cruzar." + nota
    peor = riesgos[0]
    n = len(riesgos)
    cabeza = "Un punto débil" if n == 1 else f"{n} puntos débiles"
    return f"{cabeza}; el peor, {peor['titulo'][0].lower()}{peor['titulo'][1:]} ({_hm(peor['cuando'])})." + nota


def texto(analisis: dict) -> list:
    """Las líneas para el correo de la mañana: datos etiquetados, sin redactar."""
    L = [f"  {analisis['resumen']}"]
    for r in analisis["riesgos"]:
        L.append(f"  {r['n']}. [{r['cuando']}] {r['titulo']} — prob. {r['probabilidad']['nivel']}, "
                 f"impacto {r['impacto']['nivel']}")
        L.append(f"     Por qué: {r['porque']}")
        L.append(f"     Probabilidad: {r['probabilidad']['razon']}. Impacto: {r['impacto']['razon']}.")
        a = r["accion"]
        L.append(f"     Contraataque ({a['herramienta']}): {a['frase']}")
    if analisis.get("mas"):
        L.append(f"  (+{analisis['mas']} riesgo(s) menores que no caben aquí)")
    return L
