"""Las pizarras de Jarvis: ventanas flotantes en el escritorio en las que explica algo
dibujándolo mientras habla. Viven en el proceso del reactor (`escritorio.py`), como el
lienzo, y se las pide `pc_mcp.py` por el mismo canal (`lienzo.py`, `POST /pizarra`).

- `Pizarra`: lo común. La ventana (encima de todo, sin robar el foco nunca), la barra con
  el título y los botones (○ fijar, ⤢ ampliar, ✕ cerrar; ◀ ⏯ ▶ si va por pasos), el
  arrastre, el encogerse para caber, irse sola si no está fijada y el **paso a paso**: un
  `Reproductor` (lógica pura en `pizarra_logica.py`) que avanza solo al ritmo de la nota
  o, si `narrar`, al de la voz de Jarvis diciéndola por los altavoces.
- `Traza`: un código línea a línea, como un depurador: la línea que se ejecuta, las
  variables (las que cambian se encienden) y una nota.
- `Tabla`: una comparativa con ✓ y ✗ y la columna ganadora rodeada.
- `LineaTiempo`: hitos sobre una línea que se traza de izquierda a derecha.
- El diagrama (`diagrama.py`) es otra pizarra, con su recorrido.

Lo que pintan es texto y cifras de un esquema cerrado; nada se ejecuta. Esta ventana sí se
toca (al revés que el lienzo), pero NOACTIVATE: no le quita el teclado a lo que esté
haciendo.
"""

import logging
import re
import time
from ctypes import wintypes

import tkinter as tk
import tkinter.font as tkfont

from pizarra_logica import Reproductor, cambiadas, reparto_hitos, tipo_celda, variables_en

log = logging.getLogger("escritorio")

FONDO = "#071a1f"
REJILLA = "#0c262c"
BARRA = "#0a2329"
NODO = "#0b2a31"
TEXTO = "#e6fbff"
TENUE = "#8fb9c2"
APAGADO = "#4f727a"
BORDE = "#2fd3c8"
CIAN = "#7fd8ff"
AMBAR = "#f5d061"
VERDE = "#8ff0a4"
ROJO = "#ff7a7a"
TONO = {"normal": CIAN, "bien": VERDE, "mal": ROJO, "aviso": AMBAR}
ANIMACION_MS = 33
SEGUNDOS_POR_DEFECTO = 600


def mezcla(a: str, b: str, t: float) -> str:
    t = min(max(t, 0.0), 1.0)
    ca = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(ca, cb))


def suave(t: float) -> float:
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def _segundos(valor) -> int:
    try:
        n = float(valor)
    except (TypeError, ValueError):
        return SEGUNDOS_POR_DEFECTO
    if n != n or n <= 0:
        return SEGUNDOS_POR_DEFECTO
    return int(min(max(n, 10), 3600))


class Pizarra:
    """Lo común de todas. Una subclase pone `maquetar(k)` (el tamaño de su contenido a la
    escala `k`), `pintar(oy)` (lo que no se mueve, con el contenido empezando en y = `oy`) y
    `animar(t)` (lo que se mueve, en la etiqueta «anim»; True mientras quede algo por
    moverse). Si va por pasos, crea `self.rep` y pone `mostrar_paso(i)`."""

    tipo = "pizarra"
    pie_lineas = 0                 # líneas de nota al pie (0 = sin pie)

    def __init__(self, app, datos: dict, segundos=None, junto=None, narrar: bool = False):
        self.app, self.root, self.s = app, app.root, app.escala
        self.datos = datos
        self.titulo = datos.get("titulo") or self.tipo
        self.narrar = bool(narrar)
        self.rep = None
        self.zoom = 1.0
        self.fijado = False
        self.cerrada = False
        self.segundos = _segundos(segundos)
        self.hasta = time.monotonic() + self.segundos
        self._junto = junto
        self.movida = junto is not None
        self._monitor = None
        self._arrastre = None
        self._siguiente = None
        self.dibujado = False
        self.nota = ""
        self._crear()

    def empezar(self) -> None:
        """Lo llama la subclase al final de su __init__, cuando ya tiene sus datos."""
        self._rehacer(animar=True)

    # ── la ventana ──
    def _crear(self) -> None:
        import lienzo
        v = tk.Toplevel(self.root)
        v.overrideredirect(True)
        v.attributes("-topmost", True)
        v.configure(bg=FONDO)
        self.c = tk.Canvas(v, bg=FONDO, highlightthickness=0, bd=0)
        self.c.pack(fill="both", expand=True)
        v.geometry("10x10+-3000+-3000")
        v.update_idletasks()
        hwnd = int(v.wm_frame(), 16)
        estilo = lienzo._u32.GetWindowLongW(hwnd, -20)
        # TOOLWINDOW (sin botón en la barra de tareas) | NOACTIVATE (no roba el foco). Sin
        # TRANSPARENT: esta se toca.
        lienzo._u32.SetWindowLongW(hwnd, -20, estilo | 0x80 | 0x08000000)
        self.ventana, self.hwnd = v, hwnd
        self.c.bind("<ButtonPress-1>", self._baja)
        self.c.bind("<B1-Motion>", self._mueve)
        self.c.bind("<ButtonRelease-1>", self._sube)

    def _colocar(self, x: int, y: int, w: int = 0, h: int = 0) -> None:
        """A su sitio por Win32 y no por `geometry`: con el estilo extendido cambiado, Tk
        no la mueve a coordenadas negativas (la pantalla de la izquierda) y la dejaba fuera
        de la vista. HWND_TOPMOST, sin activarla; sin tamaño, solo se mueve. Los HWND, como
        punteros: un -1 pasado como int de 32 bits no es HWND_TOPMOST en 64 bits."""
        import lienzo
        banderas = 0x0010 | (0x0001 if not w else 0)          # NOACTIVATE (| NOSIZE)
        lienzo._u32.SetWindowPos(wintypes.HWND(self.hwnd), wintypes.HWND(-1), int(x), int(y),
                                 int(w), int(h), banderas)

    def posicion(self) -> tuple:
        return self.ventana.winfo_x(), self.ventana.winfo_y()

    def rect(self) -> tuple:
        x, y = self.posicion()
        return x, y, x + self.w, y + self.h

    # ── las fuentes y el texto ──
    def _fuentes(self, k: float) -> None:
        def f(familia, tam, **kw):
            return tkfont.Font(family=familia, size=max(6, round(tam * k)), **kw)
        self.f_titulo = f("Consolas", 9)
        self.f_icono = f("Segoe UI Symbol", 10)
        self.f_mono = f("Consolas", 10)
        self.f_mono_negrita = f("Consolas", 10, weight="bold")
        self.f_texto = f("Segoe UI", 10)
        self.f_negrita = f("Segoe UI", 10, weight="bold")
        self.f_peque = f("Consolas", 8)

    def envolver(self, texto: str, ancho: float, fuente) -> list:
        lineas, actual = [], ""
        for palabra in (texto or "").split():
            prueba = f"{actual} {palabra}".strip()
            if fuente.measure(prueba) <= ancho or not actual:
                actual = prueba
            else:
                lineas.append(actual)
                actual = palabra
        return lineas + ([actual] if actual else [])

    # ── maquetar, colocar y empezar ──
    def maquetar(self, k: float) -> tuple:
        raise NotImplementedError

    def pintar(self, oy: float) -> None:
        raise NotImplementedError

    def animar(self, t: float) -> bool:
        return False

    def mostrar_paso(self, i: int) -> None:
        pass

    def reiniciar_dibujo(self) -> None:
        """Se ha borrado todo (al ampliar): lo que `animar` llevaba hecho, a cero."""

    def _rehacer(self, animar: bool) -> None:
        import lienzo
        if self._monitor is None:
            self._monitor = lienzo.pantalla_de_raton()
        mon = self._monitor
        max_w = (mon[2] - mon[0]) * (0.92 if self.zoom > 1 else 0.6)
        max_h = (mon[3] - mon[1]) * (0.9 if self.zoom > 1 else 0.75)
        k = self.zoom
        for _ in range(4):              # medir, maquetar y encoger hasta que quepa
            self._fuentes(k)
            s = self.s * k
            self.k = k
            self.barra = int(30 * s)
            self.alto_pie = (self.pie_lineas * self.f_texto.metrics("linespace") + int(18 * s)) \
                if self.pie_lineas else 0
            cw, ch = self.maquetar(k)
            w = max(cw, self.f_titulo.measure(self.titulo) + (230 if self.rep else 130) * s)
            h = ch + self.barra + self.alto_pie
            ajuste = min(1.0, max_w / w, max_h / h)
            if ajuste >= 0.98 or k <= 0.56:
                break
            k = max(0.55, k * ajuste)
        self.w, self.h = int(w), int(h)
        if self._junto is not None:
            x, y = self._junto
        else:
            x, y = mon[0] + int(40 * self.s), mon[1] + int(70 * self.s)
        x = min(max(x, mon[0]), mon[2] - self.w)
        y = min(max(y, mon[1]), mon[3] - self.h)
        self.c.configure(width=self.w, height=self.h)
        self._colocar(int(x), int(y), self.w, self.h)
        # Al ampliar no se vuelve a animar: ya se vio.
        self.inicio = time.monotonic() - (0 if animar else 1000)
        self._pintar_todo()
        if self._siguiente is not None:          # un solo latido, aunque se rehaga
            self.root.after_cancel(self._siguiente)
        self._tic()

    # ── pintar ──
    def _pintar_todo(self) -> None:
        c, s, w, h, b = self.c, self.s * self.k, self.w, self.h, self.barra
        c.delete("all")
        self.reiniciar_dibujo()
        paso = int(22 * s)
        for x in range(0, w, paso):
            c.create_line(x, b, x, h, fill=REJILLA)
        for y in range(b, h, paso):
            c.create_line(0, y, w, y, fill=REJILLA)
        c.create_rectangle(0, 0, w, b, fill=BARRA, outline="")
        c.create_line(0, b, w, b, fill=mezcla(BORDE, FONDO, 0.55))
        for i, color in enumerate(("#ff6b6b", "#3fe0cf")):
            cx = int((12 + i * 12) * s)
            c.create_oval(cx - 3 * s, b / 2 - 3 * s, cx + 3 * s, b / 2 + 3 * s, fill=color, outline="")
        c.create_text(int(36 * s), b / 2, text=self.titulo, fill=TENUE, font=self.f_titulo, anchor="w")
        self.iconos = {}
        botones = [("cerrar", "✕"), ("ampliar", "⤢"), ("fijar", "●" if self.fijado else "○")]
        if self.rep:
            botones += [("adelante", "▶"), ("pausa", "⏯"), ("atras", "◀")]
        for j, (nombre, glifo) in enumerate(botones):
            x = w - int((16 + j * 24) * s) - (int(10 * s) if j >= 3 else 0)
            color = BORDE if nombre == "fijar" and self.fijado else TENUE
            self.iconos[nombre] = c.create_text(x, b / 2, text=glifo, fill=color, font=self.f_icono,
                                                tags=("icono", nombre))
        if self.rep:
            self.marcador = c.create_text(w - int(166 * s), b / 2, text="", fill=APAGADO,
                                          font=self.f_peque, anchor="e", tags=("icono",))
        if self.alto_pie:
            y0 = h - self.alto_pie
            c.create_rectangle(0, y0, w, h, fill=BARRA, outline="")
            c.create_line(0, y0, w, y0, fill=mezcla(BORDE, FONDO, 0.55))
            self.texto_pie = c.create_text(int(16 * s), y0 + int(9 * s), text="", fill=TEXTO,
                                           font=self.f_texto, anchor="nw", width=w - int(32 * s),
                                           tags=("pie",))
        self.pintar(b)
        # El marco, con un brillo por fuera.
        c.create_rectangle(1, 1, w - 2, h - 2, outline=mezcla(BORDE, FONDO, 0.6), width=3)
        c.create_rectangle(0, 0, w - 1, h - 1, outline=BORDE, width=1)
        if self.rep and self.rep.i >= 0:
            self._paso_pintado(self.rep.i, decir=False)

    def poner_nota(self, texto: str) -> None:
        self.nota = texto or ""
        if self.alto_pie:
            self.c.itemconfigure(self.texto_pie, text=self.nota)

    # ── el latido ──
    def _tic(self) -> None:
        self._siguiente = None
        if self.cerrada:
            return
        ahora = time.monotonic()
        if not self.fijado and ahora > self.hasta:
            self.cerrar()
            return
        self.c.delete("anim")
        quedan = self.animar(ahora - self.inicio)
        if not quedan and not self.dibujado:
            self.dibujado = True
            if self.rep and self.rep.i < 0 and self.rep.ir(0, ahora):
                self._paso_pintado(0)
                quedan = True
        if self.rep and self.dibujado:
            voz = getattr(self.app, "voz", None)
            if self.narrar and voz is not None:
                if not voz.hablando and not voz.pendientes and ahora - self.rep.desde > 0.6:
                    self.rep.dicho(ahora)
            elif self.rep.dicho_en is None:
                self.rep.dicho(ahora)
            if self.rep.toca_seguir(ahora) and self.rep.siguiente(ahora):
                self._paso_pintado(self.rep.i)
            quedan = quedan or not self.rep.pausado
        self.c.tag_raise("etiqueta")
        self.c.tag_raise("icono")
        self._siguiente = self.root.after(ANIMACION_MS if quedan else 400, self._tic)

    def _paso_pintado(self, i: int, decir: bool = True) -> None:
        self.mostrar_paso(i)
        nota = self.rep.notas[i]
        self.poner_nota(nota)
        self.c.itemconfigure(self.marcador, text=f"{i + 1}/{self.rep.total}")
        voz = getattr(self.app, "voz", None)
        if decir and self.narrar and nota and voz is not None:
            voz.di(nota)

    # ── el ratón ──
    def _icono_en(self, x, y):
        for nombre, item in self.iconos.items():
            caja = self.c.bbox(item)
            if not caja:
                continue
            pad = 6 * self.s
            if caja[0] - pad <= x <= caja[2] + pad and caja[1] - pad <= y <= caja[3] + pad:
                return nombre
        return None

    def _baja(self, e) -> None:
        icono = self._icono_en(e.x, e.y)
        if icono:
            self._arrastre = None
            self.root.after(1, getattr(self, f"_boton_{icono}"))
            return
        self._arrastre = (e.x_root - self.ventana.winfo_x(), e.y_root - self.ventana.winfo_y())

    def _mueve(self, e) -> None:
        if self._arrastre:
            dx, dy = self._arrastre
            self._colocar(e.x_root - dx, e.y_root - dy)

    def _sube(self, _e) -> None:
        if self._arrastre:
            import lienzo
            self._monitor = lienzo.pantalla_de_punto(self.posicion())
            self.movida = True
        self._arrastre = None

    def _boton_cerrar(self) -> None:
        self.cerrar()

    def _boton_fijar(self) -> None:
        self.fijado = not self.fijado
        self.c.itemconfigure(self.iconos["fijar"], text="●" if self.fijado else "○",
                             fill=BORDE if self.fijado else TENUE)
        if not self.fijado:
            self.hasta = time.monotonic() + self.segundos

    def _boton_ampliar(self) -> None:
        self.zoom = 1.0 if self.zoom > 1 else 1.45
        self._junto = self.posicion()
        self._rehacer(animar=False)

    def _a_mano(self, paso: int) -> None:
        voz = getattr(self.app, "voz", None)
        if voz is not None and self.narrar:
            voz.callar()
        if self.rep.a_mano(paso, time.monotonic()):
            self._paso_pintado(self.rep.i)

    def _boton_atras(self) -> None:
        self._a_mano(-1)

    def _boton_adelante(self) -> None:
        self._a_mano(1)

    def _boton_pausa(self) -> None:
        if self.rep.alternar(time.monotonic()):
            self._paso_pintado(self.rep.i)
        elif self.rep.pausado:
            voz = getattr(self.app, "voz", None)
            if voz is not None and self.narrar:
                voz.callar()

    def cerrar(self) -> None:
        if self.cerrada:
            return
        self.cerrada = True
        if self._siguiente is not None:
            self.root.after_cancel(self._siguiente)
            self._siguiente = None
        try:
            self.ventana.destroy()
        except tk.TclError:
            pass


# ── La traza de un código ─────────────────────────────────────────────────────────────

_PALABRAS = frozenset("""def return if elif else while for in not and or is class import from as
with try except finally raise yield lambda pass break continue global nonlocal function const let
var new this null undefined true false True False None async await switch case default do of
int float double char void bool boolean string String public private static struct fn let mut
match impl use mod pub""".split())
_RESTO = r"\"(?:[^\"\\]|\\.)*\"?|'(?:[^'\\]|\\.)*'?|\b\d+(?:\.\d+)?\b|\w+|\s+|."
_TOKENS = re.compile(r"(#.*$|//.*$|" + _RESTO + ")")
_TOKENS_ALMOHADILLA = re.compile(r"(#.*$|" + _RESTO + ")")
# En estos, `//` es la división entera (o nada) y el comentario es la almohadilla.
_CON_ALMOHADILLA = frozenset({"python", "py", "ruby", "rb", "bash", "sh", "shell", "yaml", "r",
                              "powershell", "ps1"})


def colorear(linea: str, lenguaje: str = "") -> list:
    """[(texto, color)] de una línea de código: palabras clave, cadenas, números y
    comentarios. Suficiente para leer; no es un analizador."""
    trozos = []
    patron = _TOKENS_ALMOHADILLA if (lenguaje or "").lower() in _CON_ALMOHADILLA else _TOKENS
    for m in patron.finditer(linea):
        t = m.group(0)
        if t.startswith(("#", "//")):
            color = APAGADO
        elif t[:1] in "\"'":
            color = VERDE
        elif t[:1].isdigit():
            color = AMBAR
        elif t in _PALABRAS:
            color = "#c792ea"
        else:
            color = TEXTO
        trozos.append((t, color))
    return trozos


class Traza(Pizarra):
    tipo = "traza"
    pie_lineas = 2

    def __init__(self, app, datos, segundos=None, junto=None, narrar=False):
        super().__init__(app, datos, segundos, junto, narrar)
        self.rep = Reproductor([p["nota"] for p in datos["pasos"]], narrar=self.narrar)
        self.paso_desde = 0.0
        self.cajas_cambiadas = []
        self.empezar()

    def reiniciar_dibujo(self):
        self._lineas_hechas = 0

    def maquetar(self, k):
        s = self.s * k
        self.col = self.f_mono.measure("0")
        self.alto_linea = self.f_mono.metrics("linespace") + int(3 * s)
        lineas = self.datos["lineas"]
        self.canalon = self.f_mono.measure(str(len(lineas))) + int(34 * s)
        ancho_codigo = self.canalon + max(len(l) for l in lineas) * self.col + int(24 * s)
        alto_codigo = len(lineas) * self.alto_linea + int(28 * s)
        nombres = set()
        for p in self.datos["pasos"]:
            nombres.update(p["variables"])
        self.orden_vars = []
        for p in self.datos["pasos"]:            # en el orden en que aparecen
            for n in p["variables"]:
                if n not in self.orden_vars:
                    self.orden_vars.append(n)
        largo_valor = max([len(v) for p in self.datos["pasos"] for v in p["variables"].values()] + [4])
        largo_nombre = max([len(n) for n in nombres] + [6])
        self.ancho_vars = int((largo_nombre + min(largo_valor, 48) + 5) * self.col + 28 * s) if nombres else 0
        self.x_vars = ancho_codigo
        alto_vars = len(self.orden_vars) * int(26 * s) + int(52 * s)
        return ancho_codigo + self.ancho_vars, max(alto_codigo, alto_vars)

    def pintar(self, oy):
        c, s = self.c, self.s * self.k
        self.oy = oy + int(14 * s)
        self.c.create_rectangle(0, oy, self.canalon - int(10 * s), self.h - self.alto_pie,
                                fill=mezcla(FONDO, BARRA, 0.6), outline="")
        if self.ancho_vars:
            x = self.x_vars
            c.create_line(x, oy + int(10 * s), x, self.h - self.alto_pie - int(10 * s),
                          fill=mezcla(BORDE, FONDO, 0.6))
            c.create_text(x + int(14 * s), oy + int(14 * s), text="VARIABLES", anchor="nw",
                          fill=BORDE, font=self.f_peque)

    def _y_linea(self, n: int) -> float:
        return self.oy + (n - 1) * self.alto_linea

    def animar(self, t):
        """El código aparece línea a línea (en 1,2 s); luego, el brillo de las variables que
        acaba de cambiar el paso."""
        c, s = self.c, self.s * self.k
        lineas = self.datos["lineas"]
        visibles = len(lineas) if t > 1.4 else int(len(lineas) * suave(t / 1.2) + 0.999)
        for n in range(self._lineas_hechas, visibles):
            y = self._y_linea(n + 1)
            c.create_text(self.canalon - int(16 * s), y, text=str(n + 1), anchor="ne",
                          fill=APAGADO, font=self.f_mono, tags=("fijo",))
            x = self.canalon
            for trozo, color in colorear(lineas[n], self.datos.get("lenguaje", "")):
                if trozo.strip():
                    c.create_text(x, y, text=trozo, anchor="nw", fill=color, font=self.f_mono,
                                  tags=("fijo",))
                x += len(trozo) * self.col
        self._lineas_hechas = visibles
        if visibles < len(lineas):
            return True
        if self.rep.i >= 0:
            # Las variables que cambió este paso se encienden y se apagan en 1,2 s.
            dt = time.monotonic() - self.paso_desde
            if dt < 1.2:
                for nombre, (x0, y0, x1, y1) in self.cajas_cambiadas:
                    color = mezcla(AMBAR, FONDO, suave(dt / 1.2))
                    c.create_rectangle(x0, y0, x1, y1, outline=color, width=max(1, 2 * s), tags=("anim",))
                return True
        return False

    def mostrar_paso(self, i):
        c, s = self.c, self.s * self.k
        c.delete("paso")
        paso = self.datos["pasos"][i]
        self.paso_desde = time.monotonic()
        # La línea que se ejecuta: una banda detrás del texto y una flecha en el canalón.
        y = self._y_linea(paso["linea"])
        banda = c.create_rectangle(self.canalon - int(6 * s), y - int(1 * s),
                                   self.x_vars - int(8 * s), y + self.alto_linea - int(2 * s),
                                   fill=mezcla(BORDE, FONDO, 0.78), outline=mezcla(BORDE, FONDO, 0.35),
                                   tags=("paso",))
        c.tag_lower(banda, "fijo") if c.find_withtag("fijo") else None
        c.create_text(self.canalon - int(4 * s), y + self.alto_linea / 2 - int(1 * s), text="▶",
                      anchor="e", fill=BORDE, font=self.f_peque, tags=("paso",))
        if i > 0:
            antes = self.datos["pasos"][i - 1]["linea"]
            if antes != paso["linea"]:
                ya = self._y_linea(antes)
                c.create_rectangle(self.canalon - int(6 * s), ya + self.alto_linea / 2 - 1,
                                   self.canalon - int(3 * s), ya + self.alto_linea / 2 + 1,
                                   fill=APAGADO, outline="", tags=("paso",))
        # Las variables.
        vistas = variables_en(self.datos["pasos"], i)
        nuevas = cambiadas(self.datos["pasos"], i)
        x0 = self.x_vars + int(14 * s)
        yv = self.barra + int(40 * s)
        self.cajas_cambiadas = []
        for nombre in self.orden_vars:
            if nombre not in vistas:
                yv += int(26 * s)
                continue
            encendida = nombre in nuevas
            c.create_text(x0, yv, text=nombre, anchor="nw", font=self.f_mono,
                          fill=AMBAR if encendida else TENUE, tags=("paso",))
            xv = x0 + (max(len(n) for n in self.orden_vars) + 2) * self.col
            valor = vistas[nombre]
            texto = c.create_text(xv, yv, text=valor, anchor="nw",
                                  font=self.f_mono_negrita if encendida else self.f_mono,
                                  fill=TEXTO, tags=("paso",))
            if encendida:
                x_a, y_a, x_b, y_b = c.bbox(texto)
                self.cajas_cambiadas.append((nombre, (x_a - 4 * s, y_a - 2 * s, x_b + 4 * s, y_b + 2 * s)))
            yv += int(26 * s)


# ── La tabla comparativa ──────────────────────────────────────────────────────────────

class Tabla(Pizarra):
    tipo = "tabla"

    def __init__(self, app, datos, segundos=None, junto=None, narrar=False):
        super().__init__(app, datos, segundos, junto, narrar)
        self.pie_lineas = 2 if datos.get("nota") else 0
        self.empezar()

    def reiniciar_dibujo(self):
        self._hechas = -1

    def maquetar(self, k):
        s = self.s * k
        d = self.datos
        tope = 200 * s
        self.pad = int(12 * s)
        ancho_nombre = max([self.f_negrita.measure(f["nombre"]) for f in d["filas"]] + [int(60 * s)])
        self.anchos = [min(ancho_nombre, tope * 0.9) + 2 * self.pad]
        for j, col in enumerate(d["columnas"]):
            celdas = [f["valores"][j] for f in d["filas"]]
            w = max([self.f_negrita.measure(col) + self.f_texto.measure(" ★")]
                    + [self.f_texto.measure(v) for v in celdas])
            self.anchos.append(min(w, tope) + 2 * self.pad)
        alto = self.f_texto.metrics("linespace")
        self.celdas, self.altos = [], []
        for f in d["filas"]:
            fila = [self.envolver(f["nombre"], self.anchos[0] - 2 * self.pad, self.f_negrita)]
            fila += [self.envolver(v, self.anchos[j + 1] - 2 * self.pad, self.f_texto)
                     for j, v in enumerate(f["valores"])]
            self.celdas.append(fila)
            self.altos.append(max(len(x) for x in fila) * alto + 2 * self.pad)
        self.alto_cabecera = alto + int(2.2 * self.pad)
        self.margen = int(16 * s)
        return (sum(self.anchos) + 2 * self.margen,
                self.alto_cabecera + sum(self.altos) + 2 * self.margen)

    def pintar(self, oy):
        self.ox, self.oy = self.margen, oy + self.margen
        if self.datos.get("nota"):
            self.poner_nota(self.datos["nota"])

    def _x(self, j: int) -> float:
        return self.ox + sum(self.anchos[:j])

    def animar(self, t):
        """La cabecera, luego las filas de una en una, y al final se rodea la ganadora."""
        c, s, d = self.c, self.s * self.k, self.datos
        hechas = self._hechas
        total = len(d["filas"])
        mostrar = min(total, int((t - 0.15) / 0.16)) if t > 0.15 else -1
        if hechas < 0 and t > 0.15:
            y = self.oy
            for j, col in enumerate(d["columnas"]):
                x = self._x(j + 1)
                gana = d["ganadora"] == j
                c.create_text(x + self.pad, y + self.pad, text=col + (" ★" if gana else ""),
                              anchor="nw", font=self.f_negrita, fill=AMBAR if gana else CIAN,
                              tags=("fijo",))
            yl = y + self.alto_cabecera
            c.create_line(self.ox, yl, self._x(len(self.anchos)), yl, fill=BORDE, width=max(1, 1.5 * s),
                          tags=("fijo",))
            hechas = 0
        for i in range(max(hechas, 0), max(mostrar, 0)):
            y = self.oy + self.alto_cabecera + sum(self.altos[:i])
            if i % 2:
                c.create_rectangle(self.ox, y, self._x(len(self.anchos)), y + self.altos[i],
                                   fill=mezcla(FONDO, NODO, 0.7), outline="", tags=("fijo",))
            fila = d["filas"][i]
            for j, lineas in enumerate(self.celdas[i]):
                x = self._x(j) + self.pad
                if j == 0:
                    color = TONO[fila["tono"]] if fila["tono"] != "normal" else TEXTO
                    fuente = self.f_negrita
                else:
                    color, fuente = TEXTO, self.f_texto
                    tipo = tipo_celda(fila["valores"][j - 1])
                    if tipo != "texto":
                        c.create_text(x, y + self.pad, text="✓" if tipo == "si" else "✗", anchor="nw",
                                      font=self.f_negrita, fill=VERDE if tipo == "si" else ROJO,
                                      tags=("fijo",))
                        continue
                yy = y + self.pad
                for linea in lineas:
                    c.create_text(x, yy, text=linea, anchor="nw", font=fuente, fill=color, tags=("fijo",))
                    yy += self.f_texto.metrics("linespace")
            c.create_line(self.ox, y + self.altos[i], self._x(len(self.anchos)), y + self.altos[i],
                          fill=REJILLA, tags=("fijo",))
        self._hechas = max(hechas, mostrar)
        if mostrar < total:
            return True
        g = d["ganadora"]
        if g is None:
            return False
        dt = t - (0.15 + 0.16 * (total + 1))
        if dt < 0:
            return True
        x0, x1 = self._x(g + 1), self._x(g + 2)
        y0, y1 = self.oy, self.oy + self.alto_cabecera + sum(self.altos)
        a = suave(dt / 0.5)
        caja = (x0 + 2, y0 + 2, x0 + 2 + (x1 - x0 - 4) * a, y0 + 2 + (y1 - y0 - 4) * a)
        tags = ("anim",) if a < 1 else ("fijo",)
        c.create_rectangle(*caja, outline=mezcla(AMBAR, FONDO, 0.55), width=max(3, 5 * s), tags=tags)
        c.create_rectangle(*caja, outline=AMBAR, width=max(1, 1.5 * s), tags=tags)
        return a < 1


# ── La línea de tiempo ────────────────────────────────────────────────────────────────

class LineaTiempo(Pizarra):
    tipo = "linea_tiempo"

    def __init__(self, app, datos, segundos=None, junto=None, narrar=False):
        super().__init__(app, datos, segundos, junto, narrar)
        self.empezar()

    def reiniciar_dibujo(self):
        self._hechos, self._linea_fija = 0, False

    def maquetar(self, k):
        s = self.s * k
        self.ancho_hito = int(160 * s)
        self.textos = [self.envolver(h["texto"], self.ancho_hito - int(16 * s), self.f_texto)
                       for h in self.datos["hitos"]]
        linea = self.f_texto.metrics("linespace")
        self.alto_tarjeta = max(len(t) for t in self.textos) * linea + self.f_negrita.metrics("linespace") \
            + int(18 * s)
        self.tallo = int(26 * s)
        self.margen = int(24 * s)
        self.xs = reparto_hitos(len(self.textos), self.ancho_hito, int(14 * s), self.margen)
        ancho = self.xs[-1] + self.ancho_hito / 2 + self.margen
        alto = 2 * (self.alto_tarjeta + self.tallo) + 2 * self.margen
        return ancho, alto

    def pintar(self, oy):
        self.y_linea = oy + self.margen + self.alto_tarjeta + self.tallo

    def animar(self, t):
        c, s = self.c, self.s * self.k
        x0, x1 = self.margen / 2, self.w - self.margen / 2
        dura = 0.5 + 0.28 * len(self.xs)
        a = suave(t / dura)
        punta = x0 + (x1 - x0) * a
        tags = ("anim",) if a < 1 else ("fijo",)
        if a < 1 or not self._linea_fija:
            c.create_line(x0, self.y_linea, punta, self.y_linea, fill=mezcla(BORDE, FONDO, 0.7),
                          width=max(4, 7 * s), capstyle="round", tags=tags)
            c.create_line(x0, self.y_linea, punta, self.y_linea, fill=BORDE, width=max(2, 2.5 * s),
                          capstyle="round", tags=tags, **({"arrow": "last", "arrowshape": (
                              int(12 * s), int(14 * s), int(6 * s))} if a >= 1 else {}))
            if a >= 1:
                self._linea_fija = True
        hechos = self._hechos
        for i in range(hechos, len(self.xs)):
            if self.xs[i] > punta:
                break
            self._hito(i)
            hechos = i + 1
        self._hechos = hechos
        c.tag_raise("hito")             # los hitos, encima de la línea que pasa por ellos
        if a < 1:
            c.create_oval(punta - 5 * s, self.y_linea - 5 * s, punta + 5 * s, self.y_linea + 5 * s,
                          fill="#e8fffb", outline="", tags=("anim",))
        return a < 1

    def _hito(self, i: int) -> None:
        c, s = self.c, self.s * self.k
        h, x, y = self.datos["hitos"][i], self.xs[i], self.y_linea
        color = TONO[h["tono"]]
        arriba = i % 2 == 0
        r = 6 * s
        c.create_oval(x - r * 1.9, y - r * 1.9, x + r * 1.9, y + r * 1.9, fill=mezcla(color, FONDO, 0.75),
                      outline="", tags=("fijo", "hito"))
        c.create_oval(x - r, y - r, x + r, y + r, fill=color, outline="", tags=("fijo", "hito"))
        y_t = y - self.tallo - self.alto_tarjeta if arriba else y + self.tallo
        c.create_line(x, y - r if arriba else y + r, x, y_t + (self.alto_tarjeta if arriba else 0),
                      fill=mezcla(color, FONDO, 0.4), width=max(1, 1.5 * s), tags=("fijo",))
        l, rr = x - self.ancho_hito / 2 + 2, x + self.ancho_hito / 2 - 2
        c.create_rectangle(l, y_t, rr, y_t + self.alto_tarjeta, fill=NODO, outline=mezcla(color, FONDO, 0.3),
                           width=max(1, 1.5 * s), tags=("fijo",))
        yy = y_t + int(8 * s)
        c.create_text(l + int(8 * s), yy, text=h["fecha"] or "·", anchor="nw", fill=color,
                      font=self.f_negrita, tags=("fijo",))
        yy += self.f_negrita.metrics("linespace")
        for linea in self.textos[i]:
            c.create_text(l + int(8 * s), yy, text=linea, anchor="nw", fill=TEXTO, font=self.f_texto,
                          tags=("fijo",))
            yy += self.f_texto.metrics("linespace")
