"""«Jarvis, enséñamelo en la tele»: una pantalla hecha al momento con lo que se está hablando.

Aquí vive lo que no sale a la red: el esquema cerrado de cada pantalla, el recorrido
dibujado sin coordenadas y quién puede verla. Los datos de verdad (agenda, salud, tráfico,
fotos, cámaras) los pone `main.py`, y `pantalla.html` los pinta. Ver «Enséñamelo en la tele»
en `docs/JARVIS.md`.

Lo que no se relaja:
  - **El modelo elige piezas, no escribe la página**: ni HTML, ni direcciones, ni imágenes
    que no sean de la lista de Mikel. Todo texto se recorta aquí y se pinta como texto.
  - **El enlace no lleva datos y vale UNA vez** (`billete`): va en el fragmento de la URL,
    que no llega a ningún servidor. Al canjearlo se cambia por un `pase` que solo vive en la
    memoria de esa página y muere con la pantalla. De los dos se guarda solo el resumen.
  - **Nada toca el disco**: un reinicio del backend apaga lo que hubiera puesto.
"""
import base64
import hashlib
import math
import pathlib
import re
import secrets
import threading
import time

TIPOS = ("recorrido", "agenda", "grafica", "comparativa", "tarjetas", "fotos", "camara")
SITIOS = ("tele", "pc")
TONOS = ("normal", "bien", "mal", "aviso")
FOTOS_MAX = 6
CAMARAS_MAX = 4
AGENDA_DIAS_MAX = 7

CADA_S = 4              # cada cuánto pregunta la página si sigue puesta
ACTIVA_S = 10           # sin preguntar en este rato, la página no está delante
# Una página que deja de preguntar es una tele apagada o una pestaña cerrada: lo que enseñaba
# se quita solo. Más de un minuto, porque Chrome frena hasta ahí el reloj de una pestaña tapada.
OLVIDADA_S = 90
SIN_ESTRENAR_S = 180    # nadie ha llegado a abrirla
BILLETE_S = {"tele": 60, "pc": 180}    # en el PC el navegador puede tener que arrancar


# ── El esquema: lo que se puede pintar ────────────────────────────────────────

def texto(valor, tope: int) -> str:
    """Una línea de texto sin caracteres de control, recortada con «…»."""
    if valor is None or isinstance(valor, (dict, list, bool)):
        return ""
    limpio = " ".join(re.sub(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]", " ",
                             str(valor)).split())
    return limpio if len(limpio) <= tope else limpio[:tope - 1].rstrip() + "…"


def comparativa(columnas, filas, ganadora="", nota="") -> tuple:
    """(datos, error). La tabla: hasta 5 opciones y 8 criterios, lo que se lee a tres metros."""
    columnas = [texto(c, 24) for c in (columnas if isinstance(columnas, list) else [])][:5]
    columnas = [c for c in columnas if c]
    limpias = []
    for f in (filas if isinstance(filas, list) else []):
        if not isinstance(f, dict):
            continue
        valores = [texto(v, 40) for v in (f.get("valores") if isinstance(f.get("valores"), list) else [])]
        valores = (valores + [""] * len(columnas))[:len(columnas)]
        nombre = texto(f.get("nombre"), 34)
        if nombre or any(valores):
            limpias.append({"nombre": nombre, "valores": valores,
                            "tono": f.get("tono") if f.get("tono") in TONOS else "normal"})
    if not columnas or not limpias:
        return None, "La comparativa necesita `columnas` y al menos una de `filas` con sus valores."
    gana = texto(ganadora, 24).lower()
    return {"columnas": columnas, "filas": limpias[:8],
            "ganadora": next((i for i, c in enumerate(columnas) if c.lower() == gana), -1) if gana else -1,
            "nota": texto(nota, 160)}, ""


def tarjetas(lista) -> tuple:
    """(datos, error). Hasta ocho tarjetas con su dato en grande."""
    limpias = []
    for t in (lista if isinstance(lista, list) else []):
        if not isinstance(t, dict):
            continue
        una = {"titulo": texto(t.get("titulo"), 40), "valor": texto(t.get("valor"), 16),
               "texto": texto(t.get("texto"), 160), "tono": t.get("tono") if t.get("tono") in TONOS else "normal"}
        if una["titulo"] or una["valor"] or una["texto"]:
            limpias.append(una)
    if not limpias:
        return None, "Faltan las `tarjetas`: cada una con `titulo`, `valor` o `texto`."
    return {"tarjetas": limpias[:8]}, ""


def agenda(eventos: list, hoy, dias: int) -> dict:
    """La agenda por días a partir de lo que da `_j_agenda`. Los días sin nada también salen:
    ver un hueco es media respuesta."""
    from datetime import timedelta
    nombres = ("lun", "mar", "mié", "jue", "vie", "sáb", "dom")
    # Con más de cuatro días van en dos filas y cada cita ocupa una línea.
    caben = 5 if dias > 4 else 6
    salida = []
    for n in range(dias):
        dia = hoy + timedelta(days=n)
        suyos = [e for e in eventos if e.get("dia") == dia.isoformat()]
        pinta = [{"hora": "" if e.get("todo_el_dia") else texto(e.get("hora"), 5),
                  "titulo": texto(e.get("titulo"), 70), "lugar": texto(e.get("lugar"), 40)}
                 for e in suyos]
        salida.append({"nombre": {0: "Hoy", 1: "Mañana"}.get(n, f"{nombres[dia.weekday()]} {dia.day}"),
                       "eventos": pinta if len(pinta) <= caben else pinta[:caben - 1],
                       "mas": 0 if len(pinta) <= caben else len(pinta) - caben + 1})
    return {"dias": salida}


def decodificar(polilinea: str, tope: int = 20000) -> list:
    """[(lat, lon)] de una polilínea codificada de Google. Lo roto se corta donde se rompe."""
    puntos, lat, lon, i = [], 0, 0, 0
    codigo = str(polilinea or "")[:tope]
    while i < len(codigo):
        pasos = []
        for _ in range(2):
            desplazado, valor = 0, 0
            while True:
                if i >= len(codigo) or desplazado > 30:
                    return puntos
                b = ord(codigo[i]) - 63
                i += 1
                if b < 0:
                    return puntos
                valor |= (b & 0x1f) << desplazado
                desplazado += 5
                if b < 0x20:
                    break
            pasos.append(~(valor >> 1) if valor & 1 else valor >> 1)
        lat, lon = lat + pasos[0], lon + pasos[1]
        puntos.append((lat / 1e5, lon / 1e5))
    return puntos


def trazos(polilineas: list, ancho: int = 1000, alto: int = 640, puntos_max: int = 240) -> list:
    """Las rutas encajadas en un dibujo de `ancho`×`alto`, a la misma escala y sin una sola
    coordenada real: la página enseña la forma del camino, no dónde está nadie."""
    rutas = [decodificar(p) for p in polilineas]
    todos = [p for r in rutas if len(r) >= 2 for p in r]
    if not todos:
        return []
    coseno = math.cos(math.radians(sum(p[0] for p in todos) / len(todos))) or 1.0
    xs, ys = [p[1] * coseno for p in todos], [-p[0] for p in todos]
    x0, y0 = min(xs), min(ys)
    escala = min(ancho / ((max(xs) - x0) or 1e-9), alto / ((max(ys) - y0) or 1e-9))
    dx, dy = (ancho - (max(xs) - x0) * escala) / 2, (alto - (max(ys) - y0) * escala) / 2
    salida = []
    for r in rutas:
        if len(r) < 2:
            salida.append([])
            continue
        cada = max(1, math.ceil(len(r) / puntos_max))
        elegidos = r[::cada] + ([r[-1]] if (len(r) - 1) % cada else [])
        salida.append([[round((lon * coseno - x0) * escala + dx), round((-lat - y0) * escala + dy)]
                       for lat, lon in elegidos])
    return salida


def tipo_de_imagen(datos: bytes) -> str:
    """El tipo por sus primeros bytes, no por lo que diga nadie; "" si no es de las que pinta
    el navegador de la tele."""
    if datos[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if datos[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if datos[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "image/webp"
    return ""


# ── Quién puede verla ─────────────────────────────────────────────────────────

def _resumen(secreto: str) -> str:
    return hashlib.sha256(str(secreto or "").encode()).hexdigest()


class Pantallas:
    """Lo que hay puesto en cada sitio (la tele, el PC): como mucho una pantalla en cada uno,
    y solo en memoria."""

    def __init__(self, reloj=time.time):
        self._reloj = reloj
        self._cambio = threading.Condition()
        self._puestas: dict = {}
        self._version = 0
        self._app_vista = 0.0

    def _viva(self, sitio: str) -> dict | None:
        """La de ese sitio si sigue puesta; la caducada o abandonada se quita aquí."""
        p = self._puestas.get(sitio)
        if p is None:
            return None
        ahora = self._reloj()
        ultima = p["vista"] or p["puesta"]
        if ahora >= p["caduca"] or ahora - ultima > (OLVIDADA_S if p["vista"] else SIN_ESTRENAR_S):
            del self._puestas[sitio]
            return None
        return p

    def poner(self, sitio: str, escena: dict, imagenes: list, minutos: int) -> int:
        """La pone y devuelve su versión. Si la página de ese sitio sigue delante, conserva
        su pase y cambia de pantalla sola; si no, hará falta otro billete."""
        with self._cambio:
            anterior = self._viva(sitio)
            ahora = self._reloj()
            sigue = bool(anterior and ahora - anterior["vista"] <= ACTIVA_S)
            self._version += 1
            self._puestas[sitio] = {
                "version": self._version, "escena": escena, "imagenes": imagenes,
                "puesta": ahora, "caduca": ahora + minutos * 60, "pintada": 0,
                "vista": anterior["vista"] if sigue else 0.0,
                "pase": anterior["pase"] if sigue else "", "billete": "", "billete_caduca": 0.0}
            return self._version

    def quitar(self, sitio: str = "") -> list:
        with self._cambio:
            quitadas = [s for s in SITIOS if (not sitio or s == sitio) and self._viva(s)]
            for s in quitadas:
                del self._puestas[s]
            self._cambio.notify_all()
            return quitadas

    def hay(self, sitio: str) -> int:
        """La versión de lo que hay puesto en ese sitio, o 0."""
        with self._cambio:
            p = self._viva(sitio)
            return p["version"] if p else 0

    def delante(self, sitio: str) -> bool:
        """Si su página está abierta y preguntando ahora mismo."""
        with self._cambio:
            p = self._viva(sitio)
            return bool(p and p["pase"] and self._reloj() - p["vista"] <= ACTIVA_S)

    def billete(self, sitio: str) -> str:
        """Un enlace de un solo uso para esa pantalla; el anterior deja de valer."""
        with self._cambio:
            p = self._viva(sitio)
            if p is None:
                return ""
            nuevo = secrets.token_urlsafe(32)
            p["billete"], p["billete_caduca"] = _resumen(nuevo), self._reloj() + BILLETE_S[sitio]
            return nuevo

    def entrar(self, billete: str) -> dict | None:
        """Canjea el billete por el pase de la página. Una vez, y el pase de antes muere."""
        buscado = _resumen(billete)
        with self._cambio:
            for sitio in SITIOS:
                p = self._viva(sitio)
                if p and p["billete"] and secrets.compare_digest(p["billete"], buscado) \
                        and self._reloj() < p["billete_caduca"]:
                    pase = secrets.token_urlsafe(32)
                    p.update(billete="", pase=_resumen(pase), vista=self._reloj())
                    return {"pase": pase, "version": p["version"], "escena": p["escena"], "caduca": p["caduca"]}
        return None

    def _del_pase(self, pase: str) -> dict | None:
        buscado = _resumen(pase)
        for sitio in SITIOS:
            p = self._viva(sitio)
            if p and p["pase"] and secrets.compare_digest(p["pase"], buscado):
                return p
        return None

    def estado(self, pase: str, version: int) -> dict | None:
        """Lo que contesta a la página, o None si ya no hay nada puesto para ella. `version`
        es la que dice tener PINTADA: así se sabe que ha salido de verdad."""
        with self._cambio:
            p = self._del_pase(pase)
            if p is None:
                return None
            p["vista"] = self._reloj()
            if version == p["version"]:
                p["pintada"] = version
                self._cambio.notify_all()
                return {"version": version, "caduca": p["caduca"]}
            return {"version": p["version"], "caduca": p["caduca"], "escena": p["escena"]}

    def imagen(self, pase: str, n: int) -> dict | None:
        with self._cambio:
            p = self._del_pase(pase)
            return p["imagenes"][n] if p and 0 <= n < len(p["imagenes"]) else None

    def esperar_pintada(self, sitio: str, version: int, segundos: float) -> bool:
        """True en cuanto la página dice que esa versión está en pantalla."""
        def lista():
            p = self._puestas.get(sitio)
            return p is None or p["version"] != version or p["pintada"] == version
        with self._cambio:
            self._cambio.wait_for(lista, timeout=segundos)
            p = self._puestas.get(sitio)
            return bool(p and p["version"] == version and p["pintada"] == version)

    def app_pregunta(self) -> None:
        """La app de la tele acaba de preguntar: está abierta y delante."""
        with self._cambio:
            self._app_vista = self._reloj()

    def app_delante(self) -> bool:
        with self._cambio:
            return self._reloj() - self._app_vista <= ACTIVA_S


# ── La página ─────────────────────────────────────────────────────────────────

def _huella(trozo: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(trozo.encode()).digest()).decode() + "'"


def pagina() -> tuple:
    """(html, cabeceras). La página no lleva ningún dato: los pide ella con su billete. Solo
    corre su propio script (por su huella) y solo habla con este backend."""
    html = pathlib.Path(__file__).with_name("pantalla.html").read_text(encoding="utf-8")
    guion = re.search(r"<script>(.*?)</script>", html, re.S).group(1)
    estilo = re.search(r"<style>(.*?)</style>", html, re.S).group(1)
    return html, {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        # Sin `frame-ancestors`: la app de la tele la abre dentro de sí, y su origen es un
        # fichero que esa directiva no sabe nombrar. Suelta no enseña nada ni tiene qué pulsar.
        "Content-Security-Policy": (
            f"default-src 'none'; script-src {_huella(guion)}; style-src {_huella(estilo)}; "
            "connect-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'")}
