"""Las farmacias de guardia de la comarca, de la lista semanal que publica su periódico.

El 2027-01-01 Mikel preguntó por teléfono cuál estaba de guardia. La web del Colegio no
contestaba, y el buscador dio un extracto de ella guardado otro día, sin fecha: Jarvis le mandó a
una farmacia a la que le tocaba el día 3. Aquí la lista lleva sus fechas dentro.

Dos reglas:

1. **Sin fecha que cuadre, no hay respuesta.** Cada día viene como «BARIKUA, 1»: si el día de la
   semana y el número no caen en una fecha de estos días, ese bloque no existe. Una lista vieja
   no contesta por hoy: se devuelve `None` y que se busque de otra manera, diciéndolo.
2. **Lo que sale de la página va en campos cerrados**: apellido, calle y un pueblo de los
   configurados. Una línea que no tiene esa forma se tira.

Qué periódico y qué pueblos son van en `FARMACIAS_PORTADA` y `FARMACIAS_PUEBLOS`, fuera del
repositorio, que es público: dirían dónde vive Mikel. Sin ellas, esto está apagado.

Sin red ni reloj: el HTML y `ahora` llegan de fuera. El enganche está en `backend/main.py`
(`_farmacia_de_guardia`).
"""

from __future__ import annotations

import html as html_mod
import re
import unicodedata
from datetime import date, datetime, time, timedelta
from typing import Optional

CERCA_DIAS = 10        # a cuántos días de hoy puede estar un bloque de la lista

_DIAS_EU = {"ASTELEHENA": 0, "MARTITZENA": 1, "ASTEARTEA": 1, "EGUAZTENA": 2, "ASTEAZKENA": 2,
            "EGUENA": 3, "OSTEGUNA": 3, "BARIKUA": 4, "OSTIRALA": 4, "ZAPATUA": 5,
            "LARUNBATA": 5, "DOMEKA": 6, "IGANDEA": 6}
_DIAS_ES = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")

_RE_ENLACE = re.compile(r'href="([^"]*/\d+-[a-z0-9-]*guardiako-farmazi[a-z0-9-]*)"', re.I)
_RE_DIA    = re.compile(r"^(" + "|".join(_DIAS_EU) + r")\s*,?\s*(\d{1,2})\b", re.I)
_RE_TURNO  = re.compile(r"^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$")
# Apellidos (una o dos mayúsculas, con sus «de») y calle, los dos en mayúscula y cortos: una frase no entra.
_RE_LINEA  = re.compile(r"^((?:(?:de|del|la) )?[A-ZÁÉÍÓÚÑ][\w'-]{1,20}(?: (?:(?:de|del|la) )*[A-ZÁÉÍÓÚÑ][\w'-]{1,20})?)\s*,"
                        r"\s*([A-ZÁÉÍÓÚÑ][\w .,'ªº/-]{2,40}?)\s*[-–]\s*([^\W\d_]+)$")

# De qué pueblos es la lista lo dice la configuración, y cualquier otro sitio que se nombre no es
# de ella: contestar lo de aquí sería otra farmacia equivocada. Estas palabras no son un sitio.
_NO_SITIO = frozenset("""el la los las un una mi este esta estos estas mismo casa caso turno guardia guardias
    farmacia farmacias farmaziak farmazia botika botikak hoy ahora manana pasado tarde noche semana
    fin festivo festivos dia dias ano nuevo navidad nochebuena nochevieja reyes enero febrero marzo
    abril mayo junio julio agosto septiembre octubre noviembre diciembre lunes martes miercoles
    jueves viernes sabado domingo jarvis senor oye dime mira busca buscame que cual cuales donde hay
    esta abierta abiertas abierto urgencia urgencias servicio algun alguna cerca momento digo zona
    barrio pueblo rato general internet y de del""".split())
_CIUDADES = re.compile(r"\b(bilbao|bilbo|gasteiz|vitoria|donostia|san sebastian|madrid|barcelona)\b")


def _plano(texto: str) -> str:
    sin = unicodedata.normalize("NFD", str(texto or "").lower())
    return "".join(c for c in sin if unicodedata.category(c) != "Mn")


def pueblos(crudo: str) -> dict:
    """`FARMACIAS_PUEBLOS`, «como se escribe=Como se dice» con comas. El primero es el de serie."""
    salida = {}
    for trozo in str(crudo or "").split(","):
        clave, _, nombre = (x.strip() for x in trozo.partition("="))
        if clave:
            salida[_plano(clave)] = nombre or clave
    return salida


def enlace(portada: str) -> Optional[str]:
    """La dirección de la lista de esta semana, sacada de la portada: cambia cada vez."""
    m = _RE_ENLACE.search(portada or "")
    return m.group(1) if m else None


def _fecha(dia_semana: int, numero: int, hoy: date) -> Optional[date]:
    for lejos in range(CERCA_DIAS + 1):
        for d in (hoy + timedelta(days=lejos), hoy - timedelta(days=lejos)):
            if d.day == numero and d.weekday() == dia_semana:
                return d
    return None


def leer(pagina: str, hoy: date, lugares: dict) -> list:
    """Los turnos de la página: `[{desde, hasta, farmacia, calle, pueblo}]`, con fecha y hora."""
    texto = re.sub(r"<(script|style)\b.*?</\1>", " ", pagina or "", flags=re.S | re.I)
    texto = re.sub(r"</(p|div|h\d|li)>|<br\s*/?>", "\n", texto, flags=re.I)
    texto = html_mod.unescape(re.sub(r"<[^>]+>", "", texto))
    turnos, dia, horas = [], None, None
    for linea in texto.splitlines():
        linea = " ".join(linea.split())
        if m := _RE_DIA.match(linea):
            dia, horas = _fecha(_DIAS_EU[m.group(1).upper()], int(m.group(2)), hoy), None
        elif m := _RE_TURNO.match(linea):
            h1, m1, h2, m2 = (int(x) for x in m.groups())
            horas = (time(h1, m1), time(h2, m2)) if h1 < 24 and h2 < 24 and m1 < 60 and m2 < 60 else None
        elif dia and horas and (m := _RE_LINEA.match(linea)):
            pueblo = lugares.get(_plano(m.group(3)))
            if not pueblo:
                continue
            desde, hasta = datetime.combine(dia, horas[0]), datetime.combine(dia, horas[1])
            if hasta <= desde:          # «09:00-09:00» acaba al día siguiente
                hasta += timedelta(days=1)
            turnos.append({"desde": desde, "hasta": hasta, "farmacia": m.group(1).strip(),
                           "calle": m.group(2).strip(" ,"), "pueblo": pueblo})
    return turnos


def pregunta(texto: str, hoy: date, lugares: dict) -> Optional[dict]:
    """¿Pregunta por una farmacia de guardia de esta zona? `{pueblo, dia}`; `dia` None es ahora."""
    t = _plano(texto)
    if not lugares:
        return None
    if not re.search(r"\b(farmacias?|farmaziak?|botikak?)\b", t):
        return None
    if not re.search(r"guardia|abiert|urgencia|turno|24 ?h|festivo", t) or _CIUDADES.search(t):
        return None
    # Lo que va tras un «en», o con mayúscula a mitad de frase, es un sitio de fuera si no es una
    # palabra corriente. Pasarse solo cuesta buscarlo en internet.
    nombrados = re.findall(r"\ben (\w+)", t) + [
        _plano(x) for x in re.findall(r"(?<=[\w,] )[A-ZÁÉÍÓÚÑ]\w+", str(texto))]
    if any(x not in lugares and x not in _NO_SITIO and not x.isdigit() for x in nombrados):
        return None
    pueblo = next((v for k, v in lugares.items() if re.search(rf"\b{re.escape(k)}\b", t)),
                  next(iter(lugares.values())))
    dia = None
    if "pasado manana" in t:
        dia = hoy + timedelta(days=2)
    elif re.search(r"(?<!la )(?<!esta )\bmanana\b", t):
        dia = hoy + timedelta(days=1)
    else:
        for i, nombre in enumerate(_DIAS_ES):
            if re.search(rf"\b{nombre}\b", t) and "hoy" not in t:
                dia = hoy + timedelta(days=(i - hoy.weekday()) % 7)
    return {"pueblo": pueblo, "dia": None if dia == hoy else dia}


def _hora(cuando: datetime) -> str:
    return f"{cuando.hour}:{cuando.minute:02d}"


def _hasta(t: dict, ahora: datetime) -> str:
    cuando = "mañana a las " if t["hasta"].date() > ahora.date() else "las "
    return f"hasta {cuando}{_hora(t['hasta'])}"


def _sitio(t: dict) -> str:
    return f"la farmacia {t['farmacia']}, en {t['calle']}"


def _junta(partes: list) -> str:
    return partes[0] if len(partes) == 1 else ", ".join(partes[:-1]) + " y " + partes[-1]


def frase(turnos: list, pedido: dict, ahora: datetime, de_serie: str) -> Optional[str]:
    """La respuesta, o None si la lista no cubre ese momento (no es «no hay ninguna»)."""
    pueblo, dia = pedido["pueblo"], pedido["dia"]
    if dia is None:
        valen = [t for t in turnos if t["desde"] <= ahora < t["hasta"]]
        if not valen:
            return None
        suyas = [t for t in valen if t["pueblo"] == pueblo]
        if suyas:
            return (f"En {pueblo} está de guardia ahora "
                    + _junta([f"{_sitio(t)}, {_hasta(t, ahora)}" for t in suyas]) + ", según la lista de esta semana.")
        # Ninguna en su pueblo: la del de serie si la hay, y si no, las que haya.
        otras = [t for t in valen if t["pueblo"] == de_serie] or valen
        return (f"En {pueblo} no hay ninguna de guardia ahora. Está "
                + _junta([f"{_sitio(t)} de {t['pueblo']}, {_hasta(t, ahora)}" for t in otras])
                + ", según la lista de esta semana.")
    valen = [t for t in turnos if t["desde"].date() == dia]
    if not valen:
        return None
    cual = f"El {('lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo')[dia.weekday()]} {dia.day}"
    suyas = [t for t in valen if t["pueblo"] == pueblo]
    if not suyas:
        return f"{cual} no hay ninguna de guardia en {pueblo}, según la lista de esta semana."
    return (f"{cual}, en {pueblo}, está de guardia "
            + _junta([f"{_sitio(t)}, de {_hora(t['desde'])} a {_hora(t['hasta'])}" for t in suyas])
            + ", según la lista de esta semana.")
