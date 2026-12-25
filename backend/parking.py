"""El pronóstico del parking de Deusto: cuántas plazas quedarán cuando él llegue.

`parking_deusto` dice las plazas de AHORA, y la pregunta de verdad es otra: «¿podré aparcar
cuando llegue?». Esto lo saca de lo que el propio marcador ha ido diciendo estas semanas.

Es una cuenta que se puede hacer a mano, a propósito:

    plazas a las 08:50 = lo normal un martes a las 08:50
                       + lo que hoy se aparta de lo normal, que pesa la mitad cada 90 min

Tres reglas que no se negocian:

1. **«No lo sé» no es «no hay».** Con menos de `DIAS_MIN` días comparables no hay
   pronóstico, y se dice. Un hueco sin muestras es un hueco: no se rellena de lejos, y un
   cero suelto entre dos lecturas con sitio es un fallo del marcador, no un parking lleno.
2. **Un día sin clase no cuenta como día normal.** Los festivos se saben; un puente o las
   vacaciones se ven, porque ese día el parking casi no se mueve.
3. **La hora a la que se llena y el «salga antes de…» solo salen de datos**, y si ni
   llegando antes hay sitio, se dice eso.

Sin red ni reloj: la serie y `ahora` llegan de fuera. El enganche (de dónde sale cada
muestra, a dónde va él y a qué hora) está en `backend/main.py`, «EL PARKING, ADIVINADO».
Ver «El parking de Deusto» en `docs/JARVIS.md`.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from statistics import median
from typing import Optional

# ── Umbrales, con su porqué ───────────────────────────────────────────────────
DESDE, HASTA     = 6 * 60 + 30, 20 * 60   # a qué horas se mira el marcador (minutos del día)
CADA_MIN         = 10      # una muestra cada diez minutos: la web es de la universidad
VENTANA_DIAS     = 56      # ocho semanas: el cuatrimestre cambia el horario y el parking
DIAS_MIN         = 5       # días comparables para decir algo
MISMO_DIA_MIN    = 3       # con tres martes, el martes se mira solo contra los martes
HUECO_MAX_MIN    = 30      # entre dos muestras más separadas que esto no se interpola
FRESCA_MIN       = 20      # hasta cuándo la última muestra vale como «ahora»
MEDIA_VIDA_MIN   = 90      # en cuánto se olvida la mitad de lo que hoy va distinto
LLENO            = 5       # con esto o menos, lleno a efectos prácticos
JUSTO            = 10      # por debajo, se dice cuándo salir para encontrar sitio
COMODO           = 15      # las plazas con las que se aparca sin dar vueltas
ADELANTAR_MAX    = 75      # nadie llega hora y media antes por aparcar
LLENA_PARTE      = 0.6     # «se suele llenar» = al menos el 60 % de los días
# El tramo en que se nota si un día hubo clase, y las muestras que hacen falta para juzgarlo.
JUICIO           = (7 * 60, 14 * 60)
JUICIO_MUESTRAS  = 18
FLOJO_PARTE      = 0.5     # menos de la mitad del movimiento de un día normal: sin clase

_HHMM  = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_TRAMO = re.compile(r"^(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?$")
_DIAS  = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos")


# ── El calendario ─────────────────────────────────────────────────────────────

def _pascua(anio: int) -> date:
    """El domingo de Pascua (algoritmo gregoriano anónimo)."""
    a, b, c = anio % 19, anio // 100, anio % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    mes, dia = divmod(h + m - 7 * n + 114, 31)
    return date(anio, mes, dia + 1)


# Los que caen siempre igual. Lo que cambia cada curso (un puente, la Semana Blanca) no se
# escribe aquí: se ve en los datos, o se pone en `PARKING_SIN_CLASE`.
_FIJOS = {(1, 1), (1, 6), (5, 1), (8, 15), (10, 12), (11, 1), (12, 6), (12, 8), (12, 25)}


def tramos_sin_clase(texto: str) -> list:
    """«2027-01-07..2027-01-12,2027-03-19» → [(desde, hasta)]. Lo que no se entiende, fuera."""
    tramos = []
    for trozo in str(texto or "").split(","):
        m = _TRAMO.match(trozo.strip())
        if not m:
            continue
        try:
            a = date.fromisoformat(m.group(1))
            b = date.fromisoformat(m.group(2) or m.group(1))
        except ValueError:
            continue
        if a <= b:
            tramos.append((a, b))
    return tramos


def festivo(dia: date) -> bool:
    """Si es fiesta y está todo cerrado. Los que dependen del municipio no se saben."""
    pascua = _pascua(dia.year)
    return (dia.month, dia.day) in _FIJOS or dia in (pascua - timedelta(days=3), pascua - timedelta(days=2),
                                                     pascua + timedelta(days=1))


def sin_clase(dia: date, tramos=()) -> bool:
    """Si ese día se sabe de antemano que no es lectivo: fin de semana, festivo, Navidad,
    los días grandes de Semana Santa, agosto o lo que diga la configuración."""
    if dia.weekday() >= 5 or (dia.month, dia.day) in _FIJOS or dia.month == 8:
        return True
    if (dia.month, dia.day) >= (12, 24) or (dia.month, dia.day) <= (1, 6):
        return True
    pascua = _pascua(dia.year)
    if pascua - timedelta(days=3) <= dia <= pascua + timedelta(days=1):
        return True
    return any(a <= dia <= b for a, b in tramos)


def toca_muestra(ahora: datetime, tramos=()) -> bool:
    """Si a esta hora merece la pena mirar el marcador. Un festivo no se le molesta."""
    return not sin_clase(ahora.date(), tramos) and DESDE <= ahora.hour * 60 + ahora.minute <= HASTA


# ── La serie ──────────────────────────────────────────────────────────────────

def hhmm(minuto: float) -> str:
    m = int(minuto)
    return f"{m // 60:02d}:{m % 60:02d}"


def _minuto(cuando: datetime) -> int:
    return cuando.hour * 60 + cuando.minute


def puntos(dia: dict) -> list:
    """Las muestras de un día, `[(minuto, plazas)]`, sin lo que no es un número y sin los
    ceros sueltos: de 80 a 0 y a 78 en veinte minutos no se llena un parking."""
    crudos = []
    for hora, valores in (dia or {}).items():
        m = _HHMM.match(str(hora))
        n = valores[0] if isinstance(valores, (list, tuple)) and valores else None
        if m and isinstance(n, int) and not isinstance(n, bool) and n >= 0:
            crudos.append((int(m.group(1)) * 60 + int(m.group(2)), n))
    crudos.sort()
    limpios = []
    for i, (minuto, n) in enumerate(crudos):
        if n == 0 and 0 < i < len(crudos) - 1:
            antes, despues = crudos[i - 1], crudos[i + 1]
            if (min(antes[1], despues[1]) > 2 * JUSTO
                    and despues[0] - antes[0] <= 2 * HUECO_MAX_MIN):
                continue
        limpios.append((minuto, n))
    return limpios


def valor(pts: list, minuto: float) -> Optional[float]:
    """Las plazas a esa hora, entre las dos muestras de alrededor. None si no las hay cerca:
    un hueco no se inventa."""
    antes = despues = None
    for m, n in pts:
        if m <= minuto:
            antes = (m, n)
        if m >= minuto:
            despues = (m, n)
            break
    if not antes or not despues or despues[0] - antes[0] > HUECO_MAX_MIN:
        return None
    if antes[0] == despues[0]:
        return float(antes[1])
    return antes[1] + (despues[1] - antes[1]) * (minuto - antes[0]) / (despues[0] - antes[0])


def _movimiento(pts: list) -> Optional[int]:
    """Cuánto se movió el parking esa mañana; None si no se midió lo bastante para saberlo.

    El recorrido del propio día, y no «cuánto se llenó»: un marcador clavado (en 0, o en la
    cifra de anoche) también se queda sin recorrido, y tampoco es un día normal."""
    tramo = [n for m, n in pts if JUICIO[0] <= m <= JUICIO[1]]
    return max(tramo) - min(tramo) if len(tramo) >= JUICIO_MUESTRAS else None


def dias_comparables(dias: dict, hoy: date, tramos=()) -> tuple:
    """([(fecha, puntos)] de los días de clase normales, si la racha actual es floja).

    La vara es el movimiento de los días que más se movieron (el percentil 75), y no la
    mediana: tras dos semanas de vacaciones, la mediana serían las vacaciones."""
    candidatos = []
    for texto, muestras in (dias or {}).items():
        try:
            dia = date.fromisoformat(str(texto))
        except ValueError:
            continue
        if not hoy - timedelta(days=VENTANA_DIAS) <= dia < hoy or sin_clase(dia, tramos):
            continue
        pts = puntos(muestras)
        mov = _movimiento(pts)
        if mov is not None:
            candidatos.append((dia, pts, mov))
    if not candidatos:
        return [], False
    candidatos.sort(key=lambda c: c[0])
    vara = _percentil([c[2] for c in candidatos], 0.75) * FLOJO_PARTE
    normales = [(d, p) for d, p, mov in candidatos if mov > 0 and mov >= vara]
    # Dos laborables seguidos sin movimiento, y recientes: hoy seguramente tampoco hay clase.
    ultimos = [c for c in candidatos if c[0] >= hoy - timedelta(days=7)][-2:]
    floja = len(ultimos) == 2 and all(c[2] == 0 or c[2] < vara for c in ultimos)
    return normales, floja


def _percentil(valores: list, p: float) -> float:
    v = sorted(valores)
    x = (len(v) - 1) * p
    i = int(x)
    return v[i] if i + 1 >= len(v) else v[i] + (v[i + 1] - v[i]) * (x - i)


def ultima(dias: dict, ahora: datetime) -> Optional[tuple]:
    """(plazas, «HH:MM») de la última muestra de hoy, si sigue valiendo como «ahora»."""
    pts = [p for p in puntos((dias or {}).get(ahora.date().isoformat()) or {})
           if p[0] <= _minuto(ahora)]
    if not pts or _minuto(ahora) - pts[-1][0] > FRESCA_MIN:
        return None
    return pts[-1][1], hhmm(pts[-1][0])


# ── El pronóstico ─────────────────────────────────────────────────────────────

def _de_su_dia(comparables: list, dia: date, minuto: float) -> tuple:
    """(las series contra las que se compara, cómo se dice). Los de su día de la semana si
    hay bastantes con dato a esa hora; si no, todos los laborables."""
    con_dato = [(d, p) for d, p in comparables if valor(p, minuto) is not None]
    suyos = [c for c in con_dato if c[0].weekday() == dia.weekday()]
    if len(suyos) >= MISMO_DIA_MIN:
        return suyos, f"los {_DIAS[dia.weekday()]}"
    return con_dato, "entre semana"


def _normal(series: list, minuto: float) -> Optional[float]:
    v = [x for x in (valor(p, minuto) for _, p in series) if x is not None]
    return median(v) if v else None


def _peso(minutos: float) -> float:
    return 0.5 ** (max(0.0, minutos) / MEDIA_VIDA_MIN)


def _curva(series: list, desvio: float, ahora_min: Optional[float], minuto: float) -> Optional[float]:
    normal = _normal(series, minuto)
    if normal is None:
        return None
    extra = desvio * _peso(minuto - ahora_min) if ahora_min is not None else 0.0
    return max(0.0, normal + extra)


def _margen(series: list, ahora_min: Optional[float], minuto: float) -> Optional[tuple]:
    """Entre qué dos números falla: se pronostica cada día guardado con los demás y se mira
    por cuánto. Es lo que decide decir «unas 10» o «entre 5 y 40»."""
    fallos = []
    for i, (_, pts) in enumerate(series):
        otros, real = series[:i] + series[i + 1:], valor(pts, minuto)
        desvio, desde = 0.0, None
        if ahora_min is not None:
            suyo, normal = valor(pts, ahora_min), _normal(otros, ahora_min)
            if suyo is not None and normal is not None:
                desvio, desde = suyo - normal, ahora_min
        previsto = _curva(otros, desvio, desde, minuto)
        if real is not None and previsto is not None:
            fallos.append(real - previsto)
    return (_percentil(fallos, 0.2), _percentil(fallos, 0.8)) if len(fallos) >= 3 else None


def _llenado(series: list, desde: int) -> Optional[int]:
    """A qué hora se suele llenar (la mediana de los días que se llenan), o None."""
    horas = []
    for _, pts in series:
        for (m, n), (_, n2) in zip(pts, pts[1:]):
            # Dos muestras seguidas: un minuto a 4 plazas no es estar lleno.
            if m >= JUICIO[0] and n <= LLENO and n2 <= LLENO:
                horas.append(m)
                break
    if not series or len(horas) < LLENA_PARTE * len(series):
        return None
    hora = int(5 * round(median(horas) / 5))
    return hora if hora >= desde else None


def sabe(dias: dict, dia: date, hoy: date, tramos=()) -> dict:
    """Si hay con qué pronosticar `dia`: {sabe, dias, faltan, motivo}."""
    normales, floja = dias_comparables(dias, hoy, tramos)
    base = {"sabe": False, "dias": len(normales), "faltan": max(0, DIAS_MIN - len(normales))}
    if sin_clase(dia, tramos):
        return {**base, "motivo": "ese día no es lectivo y no tengo con qué compararlo"}
    if base["faltan"]:
        return {**base, "motivo": f"llevo {len(normales)} días de clase medidos y necesito {DIAS_MIN}"}
    if floja:
        return {**base, "motivo": "los últimos días no ha habido clase normal"}
    return {**base, "sabe": True, "motivo": ""}


def pronostico(dias: dict, ahora: datetime, llegada: datetime,
               plazas_ahora: Optional[int] = None, tramos=()) -> dict:
    """Las plazas que se esperan a `llegada`, con lo que hace falta para explicarlo.

    {sabe, motivo, dias, faltan} y, si se sabe: `plazas`, `habitual` (lo normal a esa hora),
    `entre` (de cuánto a cuánto suele salir), `hoy_va` (lo que hoy se aparta ahora mismo),
    `comparado_con`, `se_llena` («HH:MM» o "") y `llegar_antes` («HH:MM» o "")."""
    salida = sabe(dias, llegada.date(), ahora.date(), tramos)
    if not salida["sabe"]:
        return salida
    normales, _ = dias_comparables(dias, ahora.date(), tramos)
    minuto = _minuto(llegada)
    series, contra = _de_su_dia(normales, llegada.date(), minuto)
    if len(series) < (MISMO_DIA_MIN if contra != "entre semana" else DIAS_MIN):
        return {**salida, "sabe": False, "motivo": "a esa hora no tengo medidas bastantes"}

    # Lo de hoy solo cuenta para hoy: cómo esté el parking esta tarde no dice nada de mañana.
    es_hoy, desvio, ahora_min = llegada.date() == ahora.date(), 0.0, None
    if es_hoy:
        if plazas_ahora is None:
            vista = ultima(dias, ahora)
            plazas_ahora = vista[0] if vista else None
        normal_ahora = _normal(series, _minuto(ahora))
        if plazas_ahora is not None and normal_ahora is not None:
            desvio, ahora_min = plazas_ahora - normal_ahora, _minuto(ahora)

    previsto = _curva(series, desvio, ahora_min, minuto)
    margen = _margen(series, ahora_min, minuto)
    plazas = round(previsto)
    entre = ([max(0, round(previsto + margen[0])), max(0, round(previsto + margen[1]))]
             if margen else [plazas, plazas])
    entre = [min(entre[0], plazas), max(entre[1], plazas)]

    llegar_antes = ""
    if plazas <= JUSTO:
        primero = max(minuto - ADELANTAR_MAX, _minuto(ahora) if es_hoy else JUICIO[0])
        for m in range(5 * (minuto // 5), int(primero) - 1, -5):
            antes = _curva(series, desvio, ahora_min, m)
            if antes is not None and antes >= COMODO:
                llegar_antes = hhmm(m)
                break
    llena = _llenado(series, _minuto(ahora) if es_hoy else 0)
    return {**salida, "plazas": plazas, "habitual": round(_normal(series, minuto)),
            "entre": entre, "hoy_va": round(desvio), "comparado_con": contra,
            "se_llena": hhmm(llena) if llena is not None else "", "llegar_antes": llegar_antes}


# ── Cómo se dice ──────────────────────────────────────────────────────────────

def _redondo(n: int) -> int:
    return n if n <= 20 else int(5 * round(n / 5))


def frase_llegada(p: dict, llegada: datetime, ahora: datetime) -> str:
    """«A las 08:50 suelen quedar unas 10.», o "" si no se sabe."""
    if not p.get("sabe"):
        return ""
    cuando = f"{'Mañana a' if llegada.date() != ahora.date() else 'A'} las {llegada:%H:%M}"
    n, normal, (bajo, alto) = p["plazas"], p["habitual"], p["entre"]
    if alto - bajo > max(20, 2 * n) and alto > JUSTO:
        # El dato no da para un número: decir uno sería fingir que se sabe.
        return f"{cuando} suelen quedar entre {_redondo(bajo)} y {_redondo(alto)}."
    if abs(n - normal) >= 5:
        # Hoy no es un día cualquiera, y «suelen» sería mentira.
        hoy = "no quedará sitio" if n <= 2 else f"quedarán unas {_redondo(n)}"
        siempre = "es que no quede" if normal <= 2 else f"son {_redondo(normal)}"
        return f"{cuando} calculo que {hoy}; lo normal {siempre}."
    return f"{cuando} {'no suele quedar sitio' if n <= 2 else f'suelen quedar unas {_redondo(n)}'}."


def frase_consejo(p: dict, llegada: datetime, ahora: datetime,
                  trayecto_min: Optional[int] = None) -> str:
    """Qué hacer si va a ir justo, o a qué hora se llena si no. "" si no hay nada que decir."""
    if not p.get("sabe"):
        return ""
    if p["plazas"] <= JUSTO:
        if not p["llegar_antes"]:
            return "Cuente con que puede no haber sitio."
        if trayecto_min is None:
            return f"Para aparcar sin problema, llegue antes de las {p['llegar_antes']}."
        h, m = map(int, p["llegar_antes"].split(":"))
        salir = llegada.replace(hour=h, minute=m, second=0, microsecond=0) - timedelta(minutes=trayecto_min)
        if salir <= ahora + timedelta(minutes=2):
            return "Para encontrar sitio, salga ya."
        return f"Para encontrar sitio, salga antes de las {salir:%H:%M}."
    if p["se_llena"] and llegada.hour * 60 + llegada.minute + 60 >= _de_hhmm(p["se_llena"]):
        return f"Se suele llenar hacia las {p['se_llena']}."
    return ""


def _de_hhmm(texto: str) -> int:
    h, m = texto.split(":")
    return int(h) * 60 + int(m)


def frase_no_se(p: dict) -> str:
    """Por qué no hay pronóstico, en una frase."""
    faltan = p.get("faltan") or 0
    if faltan and "medidos" in p.get("motivo", ""):
        return ("Cuántas quedarán luego aún no lo sé: me "
                f"{'falta un día' if faltan == 1 else f'faltan {faltan} días'} de clase por medir.")
    return f"Cuántas quedarán luego no lo sé: {p.get('motivo') or 'no tengo datos'}."


# ── A qué va a Deusto ─────────────────────────────────────────────────────────

_EXAMEN = re.compile(r"\b(examen|examenes|parcial|parciales|defensa|presentacion|exposicion|"
                     r"tutoria|tutorias|recuperacion|prueba)\b")
_CAMPUS = re.compile(r"universidad de deusto|campus de deusto|\bunideusto\b|parking de deusto")
_AULA   = re.compile(r"\b(aula|laboratorio|lab|sala|edificio|facultad|paraninfo|campus|universidad|uni)\b")


def es_en_deusto(titulo: str, lugar: str, de_clases: bool) -> bool:
    """Si ese compromiso es en el campus. Título y lugar, en minúsculas y sin tildes.

    Una clase lo es por estar en el calendario de clases. Un examen de Outlook, si no dice
    sitio o dice un aula: con una dirección de otra parte, no. Y «Deusto» a secas tampoco
    vale, que también es un barrio con dentistas."""
    if _CAMPUS.search(lugar) or _CAMPUS.search(titulo):
        return True
    return de_clases or bool(_EXAMEN.search(titulo) and (not lugar.strip() or _AULA.search(lugar)))
