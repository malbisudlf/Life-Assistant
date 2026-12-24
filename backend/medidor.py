"""Cuánto tarda cada cosa y cuántas veces se pide, medido en producción.

El registro de uvicorn dice la hora a la que TERMINA cada petición, no lo que tardó, y el
middleware solo apunta las que pasan de `LOG_SLOW_MS` (8 s). O sea que la pregunta «¿por
qué el dashboard tarda cuatro segundos?» no la podía contestar nadie mirando producción:
en diciembre de 2026 hubo que reconstruirlo a mano a partir de los huecos entre líneas.

Solo cuentas en memoria: ni red, ni reloj propio, ni nada en Supabase. Un reinicio las
pone a cero, y no pasa nada — son para mirar cómo va hoy, no una serie histórica.

De las claves no puede salir un secreto: la URL de Telegram lleva el token del bot en la
RUTA, y las de iCloud o las de los servicios de casa, identificadores. Por eso
`clave_salida` solo escribe la ruta de los dos sitios que la tienen conocida (Supabase:
la tabla; Graph: el recurso, sin ids) y de todos los demás, el host y nada más.
"""
import re
import threading
from collections import deque
from urllib.parse import urlsplit

# Las últimas de cada clave: de ahí salen la mediana y el p95 exactos.
MUESTRAS   = 200
# Tope de claves distintas. Las rutas son finitas, pero un fallo que metiera ids en la
# clave no puede comerse la memoria del proceso.
CLAVES_MAX = 400
OTRAS      = "(otras)"

_TABLA = re.compile(r"/rest/v1/((?:rpc/)?[a-z0-9_]+)")
# El más concreto primero: /me/calendars/<id>/calendarView es calendarView.
_GRAPH = ("calendarView", "events", "calendars", "messages", "mailFolders", "contacts",
          "drive", "todo")


def clave_salida(metodo: str, url: str) -> str:
    """«GET supabase ideas», «GET graph calendarView», «GET api.open-meteo.com»."""
    try:
        partes = urlsplit(str(url))
        host, ruta = (partes.hostname or "?").lower(), partes.path
    except ValueError:
        return f"{str(metodo).upper()} ?"
    tabla = _TABLA.search(ruta)
    if tabla:
        destino = f"supabase {tabla.group(1)}"
    elif host == "graph.microsoft.com":
        trozos = ruta.split("/")
        destino = "graph " + next((r for r in _GRAPH if r in trozos), "otro")
    else:
        destino = host
    return f"{str(metodo).upper()} {destino}"


class Medidor:
    """Cuántas, cuánto y cuánto en total, por clave. Seguro entre hilos."""

    def __init__(self):
        self._lock  = threading.Lock()
        self._datos: dict = {}

    def apuntar(self, clave: str, ms: float) -> None:
        with self._lock:
            if clave not in self._datos and len(self._datos) >= CLAVES_MAX:
                clave = OTRAS
            d = self._datos.setdefault(clave, {"n": 0, "total": 0.0, "max": 0.0,
                                               "ultimas": deque(maxlen=MUESTRAS)})
            d["n"]     += 1
            d["total"] += ms
            d["max"]    = max(d["max"], ms)
            d["ultimas"].append(ms)

    def resumen(self, limite: int = 60) -> list:
        """Lo que más tiempo se ha llevado en total, primero."""
        with self._lock:
            copia = [(c, d["n"], d["total"], d["max"], sorted(d["ultimas"]))
                     for c, d in self._datos.items()]
        copia.sort(key=lambda x: -x[2])
        return [{"clave": c, "n": n, "mediana_ms": round(u[len(u) // 2]),
                 "p95_ms": round(u[min(len(u) - 1, int(len(u) * 0.95))]),
                 "max_ms": round(tope), "total_s": round(total / 1000, 1)}
                for c, n, total, tope, u in copia[:max(0, limite)]]

    def vaciar(self) -> None:
        with self._lock:
            self._datos.clear()


def en_una_linea(filas: list, cuantas: int = 8) -> str:
    """«GET /weather 12× 900/2100 ms; …» (mediana/p95), para el registro."""
    return "; ".join(f"{f['clave']} {f['n']}× {f['mediana_ms']}/{f['p95_ms']} ms"
                     for f in filas[:cuantas])
