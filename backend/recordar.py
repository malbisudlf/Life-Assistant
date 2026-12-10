"""Recordatorios por sitio o por persona: la lógica pura (sin red ni reloj).

«Cuando llegue a la uni, recuérdame X», «la próxima vez que hable con Erik, dile Y». Lo que
hay aquí decide, con datos que le pasa `main.py`:

  - a quién se refiere un nombre («Erik» con dos Erik en la agenda NO se adivina);
  - si un recordatorio encaja con lo que acaba de pasar (una llegada, una salida, una
    llamada, un WhatsApp);
  - si toca dispararlo ahora (una vez o cada vez, caducado, apuntado después del suceso,
    o disparado hace nada);
  - qué se escribe en la fila al dispararlo y qué se le dice a Mikel.

Ver «Recordatorios por sitio o por persona» en `docs/JARVIS.md`. El enganche (Supabase,
el puente de WhatsApp, la línea de O2) está en `main.py`.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Optional

LUGARES  = ("casa", "gimnasio", "uni")
MOMENTOS_LUGAR = ("llegar", "salir")
MOMENTO_PERSONA = "hablar"
# Un «cada vez» no vuelve a saltar antes de esto: una conversación de WhatsApp son veinte
# mensajes, y un GPS que baila en la puerta del gimnasio son tres llegadas en una tarde.
CADA_VEZ_HORAS_DEFECTO = 4
# Lo más que dura uno: medio año. Lo que no se ha cumplido en eso ya no dice nada.
DIAS_MAX = 180


def normalizar(texto) -> str:
    """Sin tildes, en minúsculas y con los espacios de uno en uno."""
    t = unicodedata.normalize("NFD", str(texto or "").casefold())
    return " ".join("".join(c for c in t if unicodedata.category(c) != "Mn").split())


def digitos_tel(telefono) -> str:
    """Los nueve últimos dígitos de un teléfono o de un chat de WhatsApp
    («34600111222@s.whatsapp.net» y «+34 600 11 12 22» dan lo mismo). '' si no hay nueve."""
    d = re.sub(r"\D", "", str(telefono or "").split("@", 1)[0])
    return d[-9:] if len(d) >= 9 else ""


def fecha(valor) -> Optional[datetime]:
    """Un instante con zona, de un ISO de Supabase o de un datetime. None si no se entiende."""
    if isinstance(valor, datetime):
        d = valor
    else:
        try:
            d = datetime.fromisoformat(str(valor or "").replace("Z", "+00:00"))
        except (ValueError, TypeError):
            return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


# ── A quién se refiere ──────────────────────────────────────────────────────────

def elegir_contacto(nombre: str, encontrados: list) -> dict:
    """De los contactos que encajan con `nombre`, el único: {"contacto"} o {"error"}.

    Con dos o más que encajan se pregunta, aunque uno «parezca» el bueno: un recordatorio
    que salta al hablar con el Erik equivocado es peor que una pregunta al apuntarlo. Uno
    exacto (el nombre guardado entero) sí gana a los que solo lo contienen.
    """
    nombre = " ".join(str(nombre or "").split())
    if not encontrados:
        return {"error": f"No encuentro a «{nombre}» en sus contactos. Pregúntale cómo lo "
                         "tiene guardado."}
    buscado = normalizar(nombre)
    exactos = [c for c in encontrados if normalizar(c.get("nombre")) == buscado]
    candidatos = exactos or list(encontrados)
    # El mismo número dos veces (Outlook e iCloud) no es «hay varios».
    unicos, vistos = [], set()
    for c in candidatos:
        clave = digitos_tel(c.get("telefono")) or normalizar(c.get("nombre"))
        if clave not in vistos:
            vistos.add(clave)
            unicos.append(c)
    if len(unicos) > 1:
        nombres = ", ".join(str(c.get("nombre")) for c in unicos[:5])
        return {"error": f"Tengo {len(unicos)} que encajan con «{nombre}»: {nombres}. "
                         "Pregúntale cuál.", "candidatos": [c.get("nombre") for c in unicos[:5]]}
    return {"contacto": unicos[0]}


# ── Si encaja con lo que acaba de pasar ───────────────────────────────────────

def coincide_lugar(rec: dict, lugar: str, momento: str) -> bool:
    return (str(rec.get("lugar") or "") == lugar and lugar in LUGARES
            and str(rec.get("momento") or "llegar") == momento)


def coincide_persona(rec: dict, telefono: str = "", nombre: str = "") -> bool:
    """Si el suceso (una llamada, un chat) es con la persona del recordatorio.

    Por el teléfono cuando los dos lo tienen: es lo único que no se escribe mal. Solo si
    falta alguno, por el nombre entero de la agenda (nunca por una palabra suelta: «Erik»
    no es «Erik Gómez»).
    """
    if not rec.get("persona"):
        return False
    suyo, ahora = digitos_tel(rec.get("persona_tel")), digitos_tel(telefono)
    if suyo and ahora:
        return suyo == ahora
    return bool(nombre) and normalizar(rec.get("persona")) == normalizar(nombre)


# ── Si toca dispararlo ─────────────────────────────────────────────────────────

def caducado(rec: dict, ahora: datetime) -> bool:
    c = fecha(rec.get("caduca"))
    return bool(c and c <= ahora)


def toca(rec: dict, ahora: datetime, suceso: Optional[datetime] = None,
         cada_vez_horas: float = CADA_VEZ_HORAS_DEFECTO) -> bool:
    """Si el recordatorio salta ahora por un suceso que ocurrió en `suceso` (o ahora).

    No salta si ya se disparó (de una vez), si ha caducado, si se apuntó DESPUÉS del suceso
    (un «al llegar a casa» dicho en casa, o un mensaje de Erik anterior a pedirlo), ni si es
    de «cada vez» y saltó hace menos de `cada_vez_horas`.
    """
    if rec.get("disparado_at"):
        return False
    if caducado(rec, ahora):
        return False
    creado = fecha(rec.get("creado"))
    if creado and creado > (suceso or ahora):
        return False
    if rec.get("cada_vez"):
        ultimo = fecha(rec.get("ultimo_disparo"))
        if ultimo and ahora - ultimo < timedelta(hours=cada_vez_horas):
            return False
    return True


def tras_disparar(rec: dict, ahora: datetime) -> dict:
    """Lo que se escribe en la fila al dispararlo: uno de una vez queda cerrado; uno de
    cada vez sigue vivo y solo apunta cuándo saltó."""
    iso = ahora.astimezone(timezone.utc).isoformat()
    if rec.get("cada_vez"):
        return {"ultimo_disparo": iso, "veces": int(rec.get("veces") or 0) + 1}
    return {"disparado_at": iso, "ultimo_disparo": iso, "veces": int(rec.get("veces") or 0) + 1}


def caducidad(dias, ahora: datetime) -> Optional[datetime]:
    """Cuándo caduca uno pedido «para esta semana» (dias=7). None = no caduca.
    Lo que no es un número positivo no caduca; más de DIAS_MAX se queda en DIAS_MAX."""
    try:
        d = float(dias)
    except (TypeError, ValueError):
        return None
    if d <= 0:
        return None
    return ahora + timedelta(days=min(d, DIAS_MAX))


def es_cada_vez(veces) -> bool:
    """«cada vez», «siempre», true… Lo demás (y nada) es una vez."""
    if isinstance(veces, bool):
        return veces
    return normalizar(veces) in ("cada vez", "cada_vez", "siempre", "todas", "true", "si", "1")


# ── Qué se dice ────────────────────────────────────────────────────────────────

_SUCESOS = {
    "a_tres":    "Le paso con {p}",
    "whatsapp":  "{p} le ha escrito por WhatsApp",
    "escribe":   "Está escribiendo a {p} por WhatsApp",
    "lee":       "Está mirando el chat de {p}",
}


def texto_aviso(rec: dict, suceso: str = "") -> str:
    """El aviso que le llega a Mikel. Lo de dentro de las comillas es lo que pidió él."""
    texto = " ".join(str(rec.get("texto") or "").split())
    if rec.get("persona"):
        if suceso == "llamada":
            return f"Llamo a {rec.get('persona')} y se lo digo de su parte: {texto}"
        cabeza = _SUCESOS.get(suceso, "Con {p}").format(p=rec.get("persona"))
        return f"{cabeza}. Me pidió que se lo recordara: {texto}"
    return texto


def describir(rec: dict) -> str:
    """«al llegar a uni», «al hablar con Erik Pérez (cada vez, hasta el 17/12)»."""
    if rec.get("persona"):
        base = f"al hablar con {rec.get('persona')}"
    else:
        base = (f"al {'llegar a' if rec.get('momento') != 'salir' else 'salir de'} "
                f"{rec.get('lugar')}")
    extra = []
    if rec.get("cada_vez"):
        extra.append("cada vez")
    c = fecha(rec.get("caduca"))
    if c:
        extra.append(f"hasta el {c.strftime('%d/%m')}")
    return base + (f" ({', '.join(extra)})" if extra else "")
