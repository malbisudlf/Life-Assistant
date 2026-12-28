"""De quién es este Jarvis y qué puede tocar de la casa (docs/CUENTAS.md).

Cada persona tiene su propia copia del backend en marcha: mismo código y todo lo demás
aparte (base de datos, claves, índice, WhatsApp, ficheros). No hay un campo `usuario` en
ninguna tabla, y es a propósito: bastaría un filtro olvidado entre cientos de consultas para
que uno oyera la agenda del otro. Aquí vive lo poco que esa copia tiene que saber de sí misma.

Dos reglas:

1. **Solo se cambia el nombre en lo que está escrito en el código**, nunca en los datos: la
   agenda de otra persona puede tener un contacto que se llame como el dueño de siempre.
   Por eso `a_nombre()` envuelve constantes, y las f-strings llevan `{DUENO}`.
2. **La casa es compartida y se cierra por lista.** Una cuenta que no es la principal no ve
   ni toca nada que no esté en `CASA_PERMITIDA`; sin lista, nada. La principal, sin lista, todo.
"""
import os
import re
from fnmatch import fnmatchcase

from dotenv import load_dotenv

load_dotenv()

_DE_SIEMPRE = "Mikel"

# Vacía = la cuenta principal. Las demás llevan su nombre corto, el de `~/cuentas/<cuenta>`.
CUENTA      = os.getenv("CUENTA", "").strip().lower()
DUENO       = os.getenv("DUENO_NOMBRE", "").strip() or _DE_SIEMPRE
if not re.fullmatch(r"[^\W\d_][\w '.-]{0,39}", DUENO):
    # Acaba dentro de plantillas con `.format` y de instrucciones a un modelo: un nombre es un
    # nombre, sin llaves ni saltos de línea.
    raise RuntimeError("DUENO_NOMBRE no parece un nombre")
DUENO_MAYUS = DUENO.upper()
if CUENTA and not os.getenv("DUENO_NOMBRE", "").strip():
    # Sin esto, el Jarvis de otra persona le hablaría creyendo que es Mikel.
    raise RuntimeError("CUENTA está puesta pero falta DUENO_NOMBRE: de quién es este Jarvis")

CASA_PERMITIDA = tuple(p.strip().lower() for p in os.getenv("CASA_PERMITIDA", "").split(",")
                       if p.strip())

_NOMBRE_RE  = re.compile(r"\b(?:Mikel|MIKEL)\b")
_ENTIDAD_RE = re.compile(r"^[a-z_]{1,32}\.[a-z0-9_]{1,64}$")


def a_nombre(texto: str) -> str:
    """Un texto del código, a nombre del dueño de esta copia. Nunca para datos."""
    if DUENO == _DE_SIEMPRE:
        return texto
    return _NOMBRE_RE.sub(lambda m: DUENO_MAYUS if m.group().isupper() else DUENO, texto)


def a_nombre_todo(valor):
    """`a_nombre` en todas las cadenas de un dict o una lista. Lo demás se queda igual."""
    if isinstance(valor, str):
        return a_nombre(valor)
    if isinstance(valor, dict):
        return {k: a_nombre_todo(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [a_nombre_todo(v) for v in valor]
    return valor


def casa_permitida(entidad: str) -> bool:
    """Si esta cuenta puede ver y tocar `entidad`. Es la única puerta: la usan las lecturas,
    las órdenes, las cámaras, los avisos y los Echo."""
    if not CASA_PERMITIDA:
        return not CUENTA
    entidad = str(entidad or "").strip().lower()
    return any(fnmatchcase(entidad, p) for p in CASA_PERMITIDA)


def casa_ajenas(datos) -> list:
    """Las entidades nombradas en los datos de una orden que esta cuenta no puede tocar.
    `scene.apply` y `media_player.join` llevan ahí a quién mueven, así que validar solo la
    entidad de la orden dejaba pasar las demás."""
    if isinstance(datos, dict):
        return [x for k, v in datos.items() for x in casa_ajenas(str(k)) + casa_ajenas(v)]
    if isinstance(datos, (list, tuple)):
        return [x for v in datos for x in casa_ajenas(v)]
    if isinstance(datos, str):
        return [x for x in (p.strip().lower() for p in datos.split(","))
                if _ENTIDAD_RE.match(x) and not casa_permitida(x)]
    return []
