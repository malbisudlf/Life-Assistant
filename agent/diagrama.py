"""La ventana de los diagramas: Jarvis dibuja en el escritorio un diagrama de flujo, un
esquema o una arquitectura mientras lo explica, como quien lo pinta en una pizarra.

Vive en el proceso del reactor (`escritorio.py`), como el lienzo, y se la pide `pc_mcp.py`
por el mismo canal (`POST /diagrama` en `lienzo.py`). La maqueta y el orden de dibujo son
lógica pura (`diagrama_logica.py`); aquí solo se mide el texto, se pinta y se anima.

A diferencia del lienzo, esta ventana **sí recibe clics**: se arrastra por la barra del
título, se fija (no se va sola), se amplía y se cierra. Pero nunca roba el foco
(NOACTIVATE): aparece encima de lo que esté haciendo sin quitarle el teclado.
"""

import logging
import time
from ctypes import wintypes

import tkinter as tk
import tkinter.font as tkfont

from diagrama_logica import (a_lo_largo, escala_para, maquetar, orden_de_dibujo, punto_medio,
                             segundos as segundos_de)

log = logging.getLogger("escritorio")

FONDO = "#071a1f"
REJILLA = "#0c262c"
NODO = "#0b2a31"
TEXTO = "#e6fbff"
TENUE = "#8fb9c2"
BORDE = "#2fd3c8"
COLOR = {"normal": "#7fd8ff", "decision": "#f5d061", "bien": "#8ff0a4", "mal": "#ff7a7a",
         "aviso": "#f5d061", "inicio": "#7fd8ff"}
FLECHA = "#3fe0cf"
ANIMACION_MS = 33
NODO_S = 0.32          # lo que tarda en aparecer una caja
FLECHA_PX_S = 520      # lo rápido que se dibuja una flecha (px/s, a escala 1)
ENTRE_S = 0.12         # el respiro entre una pieza y la siguiente


def _mezcla(a: str, b: str, t: float) -> str:
    t = min(max(t, 0.0), 1.0)
    ca = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(ca, cb))


def _color_nodo(n: dict) -> str:
    if n["tono"] != "normal":
        return COLOR[n["tono"]]
    return COLOR["decision"] if n["forma"] == "decision" else COLOR["normal"]


class VentanaDiagrama:
    def __init__(self, app, diagrama: dict, segundos, junto=None):
        self.app, self.root, self.s = app, app.root, app.escala
        self.diagrama = diagrama
        self.zoom = 1.0
        self.fijado = False
        self.cerrada = False
        self.hasta = time.monotonic() + segundos_de(segundos)
        self.ventana = None
        self._arrastre = None
        self._monitor = None
        self._junto = junto
        self.movida = junto is not None
        self._siguiente = None
        self._crear()
        self._maquetar_y_empezar()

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

    def _fuentes(self, k: float) -> None:
        tam = max(7, round(9 * k))
        self.f_nodo = tkfont.Font(family="Consolas", size=tam, weight="bold")
        self.f_arista = tkfont.Font(family="Consolas", size=max(6, round(8 * k)))
        self.f_titulo = tkfont.Font(family="Consolas", size=max(7, round(9 * k)))
        self.f_icono = tkfont.Font(family="Segoe UI Symbol", size=max(7, round(10 * k)))

    def _envolver(self, texto: str, ancho: int) -> list:
        lineas, actual = [], ""
        for palabra in texto.split():
            prueba = f"{actual} {palabra}".strip()
            if self.f_nodo.measure(prueba) <= ancho or not actual:
                actual = prueba
            else:
                lineas.append(actual)
                actual = palabra
        return lineas + ([actual] if actual else [])

    def _medir(self, k: float) -> tuple:
        """El (ancho, alto) de cada caja y sus líneas de texto, a la escala `k`."""
        s = self.s * k
        tamanos, textos = {}, {}
        alto_linea = self.f_nodo.metrics("linespace")
        for n in self.diagrama["nodos"]:
            lineas = self._envolver(n["texto"], int(170 * s))
            w = max(self.f_nodo.measure(l) for l in lineas) + int(28 * s)
            h = len(lineas) * alto_linea + int(20 * s)
            if n["forma"] == "decision":
                w += int(34 * s)          # las puntas del hexágono
            elif n["forma"] in ("inicio", "fin"):
                w += int(12 * s)
            tamanos[n["id"]] = (max(w, int(90 * s)), max(h, int(38 * s)))
            textos[n["id"]] = lineas
        return tamanos, textos

    def _maquetar_y_empezar(self, animar: bool = True) -> None:
        import lienzo
        if self._monitor is None:
            self._monitor = lienzo.pantalla_de_raton()
        mon = self._monitor
        max_w = (mon[2] - mon[0]) * (0.9 if self.zoom > 1 else 0.55)
        max_h = (mon[3] - mon[1]) * (0.88 if self.zoom > 1 else 0.72)
        k = self.zoom
        for _ in range(3):              # medir, maquetar y encoger hasta que quepa
            self._fuentes(k)
            tamanos, textos = self._medir(k)
            s = self.s * k
            m = maquetar(self.diagrama, tamanos, hueco_x=36 * s, hueco_y=54 * s, margen=26 * s,
                         carril=24 * s)
            barra = int(30 * s)
            ajuste = escala_para(m["ancho"], m["alto"] + barra, max_w, max_h)
            if ajuste >= 0.98 or k <= 0.56:
                break
            k = max(0.55, k * ajuste)
        self.k, self.m, self.textos, self.barra = k, m, textos, barra
        # Las etiquetas de las flechas que vuelven van sobre su carril, a la derecha del todo:
        # que quepan.
        derecha = [punto_medio(a["puntos"])[0] + self.f_arista.measure(a["texto"]) / 2 + 14 * s
                   for a in m["aristas"] if a["vuelta"] and a["texto"]]
        w = int(max([m["ancho"], self.f_titulo.measure(self.diagrama["titulo"] or "diagrama")
                     + 130 * s] + derecha))
        h = int(m["alto"] + barra)
        self.w, self.h = w, h
        if self._junto is not None:
            x, y = self._junto
        else:
            x, y = mon[0] + int(40 * self.s), mon[1] + int(70 * self.s)
        x = min(max(x, mon[0]), mon[2] - w)
        y = min(max(y, mon[1]), mon[3] - h)
        self.c.configure(width=w, height=h)
        self._colocar(int(x), int(y), w, h)
        self.ventana.lift()
        self.ventana.attributes("-topmost", True)
        # Las flechas se dibujan a la vez que todo lo demás: su duración depende de su largo.
        self.pasos, t = [], 0.25
        for tipo, cual in orden_de_dibujo(m, self.diagrama["aristas"]):
            if tipo == "nodo":
                dura = NODO_S
            else:
                pts = next(a for a in m["aristas"] if a["i"] == cual)["puntos"]
                largo = sum(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
                            for (x0, y0), (x1, y1) in zip(pts, pts[1:]))
                dura = max(0.25, largo / (FLECHA_PX_S * self.s * k))
            self.pasos.append({"tipo": tipo, "cual": cual, "desde": t, "dura": dura, "fijo": False})
            t += dura * (0.55 if tipo == "nodo" else 0.8) + ENTRE_S
        # Al cambiar de tamaño no se vuelve a animar: ya se vio.
        self.inicio = time.monotonic() - (0 if animar else 1000)
        self._pintar_fondo()
        if self._siguiente is not None:          # un solo latido, aunque se rehaga
            self.root.after_cancel(self._siguiente)
        self._tic()

    # ── pintar ──
    def _pintar_fondo(self) -> None:
        c, s, w, h, b = self.c, self.s * self.k, self.w, self.h, self.barra
        c.delete("all")
        paso = int(22 * s)
        for x in range(0, w, paso):
            c.create_line(x, b, x, h, fill=REJILLA)
        for y in range(b, h, paso):
            c.create_line(0, y, w, y, fill=REJILLA)
        c.create_rectangle(0, 0, w, b, fill="#0a2329", outline="")
        c.create_line(0, b, w, b, fill=_mezcla(BORDE, FONDO, 0.55))
        for i, color in enumerate(("#ff6b6b", "#3fe0cf")):
            cx = int((12 + i * 12) * s)
            c.create_oval(cx - 3 * s, b / 2 - 3 * s, cx + 3 * s, b / 2 + 3 * s, fill=color, outline="")
        c.create_text(int(36 * s), b / 2, text=self.diagrama["titulo"] or "diagrama", fill=TENUE,
                      font=self.f_titulo, anchor="w")
        self.iconos = {}
        for j, (nombre, glifo) in enumerate((("cerrar", "✕"), ("ampliar", "⤢"),
                                             ("fijar", "●" if self.fijado else "○"))):
            x = w - int((16 + j * 24) * s)
            self.iconos[nombre] = c.create_text(x, b / 2, text=glifo, fill=TENUE, font=self.f_icono,
                                                tags=("icono", nombre))
        # El marco, con un brillo por fuera.
        c.create_rectangle(1, 1, w - 2, h - 2, outline=_mezcla(BORDE, FONDO, 0.6), width=3)
        c.create_rectangle(0, 0, w - 1, h - 1, outline=BORDE, width=1)
        for p in self.pasos:
            p["fijo"] = False

    def _caja(self, nid: str):
        l, t, r, b = self.m["nodos"][nid]
        return l, t + self.barra, r, b + self.barra

    def _forma(self, n: dict, caja, color: str, relleno: str, ancho: float, tags) -> None:
        c, s = self.c, self.s * self.k
        l, t, r, b = caja
        if n["forma"] == "decision":
            p = int(16 * s)
            pts = [l, (t + b) / 2, l + p, t, r - p, t, r, (t + b) / 2, r - p, b, l + p, b]
            c.create_polygon(pts, fill=relleno, outline=color, width=ancho, tags=tags)
            return
        radio = (b - t) / 2 if n["forma"] in ("inicio", "fin") else int(9 * s)
        radio = min(radio, (r - l) / 2, (b - t) / 2)
        pts = [l + radio, t, r - radio, t, r, t, r, t + radio, r, b - radio, r, b, r - radio, b,
               l + radio, b, l, b, l, b - radio, l, t + radio, l, t]
        c.create_polygon(pts, fill=relleno, outline=color, width=ancho, smooth=True, tags=tags)

    def _pintar_nodo(self, nid: str, avance: float, tags) -> None:
        n = next(x for x in self.diagrama["nodos"] if x["id"] == nid)
        s = self.s * self.k
        color = _color_nodo(n)
        caja = self._caja(nid)
        cx, cy = (caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2
        # Aparece creciendo desde el centro y encendiéndose.
        e = 0.6 + 0.4 * min(1.0, avance * 1.4)
        caja_v = (cx - (cx - caja[0]) * e, cy - (cy - caja[1]) * e,
                  cx + (caja[2] - cx) * e, cy + (caja[3] - cy) * e)
        if avance >= 1:
            # El halo: la misma forma algo más grande y apagada, detrás.
            g = int(3 * s)
            self._forma(n, (caja[0] - g, caja[1] - g, caja[2] + g, caja[3] + g),
                        _mezcla(color, FONDO, 0.72), "", max(2, 3 * s), tags)
        self._forma(n, caja_v, _mezcla(FONDO, color, avance), _mezcla(FONDO, NODO, avance),
                    max(1.5, 2 * s), tags)
        if avance >= 0.5:
            lineas = self.textos[nid]
            alto = self.f_nodo.metrics("linespace")
            y = cy - len(lineas) * alto / 2
            for linea in lineas:
                self.c.create_text(cx, y, text=linea, anchor="n", font=self.f_nodo,
                                   fill=_mezcla(FONDO, TEXTO, (avance - 0.5) * 2), tags=tags)
                y += alto

    def _pintar_arista(self, i: int, avance: float, tags) -> None:
        c, s = self.c, self.s * self.k
        a = next(x for x in self.m["aristas"] if x["i"] == i)
        pts = [(x, y + self.barra) for x, y in a["puntos"]]
        trozo = a_lo_largo(pts, avance)
        if len(trozo) < 2:
            return
        plano = [v for p in trozo for v in p]
        suave = len(trozo) > 2
        c.create_line(*plano, fill=_mezcla(FLECHA, FONDO, 0.75), width=max(3, 6 * s),
                      smooth=suave, capstyle="round", joinstyle="round", tags=tags)
        flecha = {"arrow": "last", "arrowshape": (int(10 * s), int(12 * s), int(5 * s))} \
            if avance >= 1 else {}
        c.create_line(*plano, fill=FLECHA, width=max(1.5, 2 * s), smooth=suave,
                      capstyle="round", joinstyle="round", tags=tags, **flecha)
        if avance < 1:
            # La punta del rotulador.
            x, y = trozo[-1]
            r = 4 * s
            c.create_oval(x - r * 1.8, y - r * 1.8, x + r * 1.8, y + r * 1.8,
                          fill=_mezcla(FLECHA, FONDO, 0.6), outline="", tags=tags)
            c.create_oval(x - r, y - r, x + r, y + r, fill="#e8fffb", outline="", tags=tags)
        elif a["texto"]:
            x, y = punto_medio(pts)
            if a["vuelta"]:
                x += int(4 * s)
            ancho = self.f_arista.measure(a["texto"]) + int(10 * s)
            alto = self.f_arista.metrics("linespace") + int(4 * s)
            tags = tuple(tags) + ("etiqueta",)
            c.create_rectangle(x - ancho / 2, y - alto / 2, x + ancho / 2, y + alto / 2,
                               fill=FONDO, outline="", tags=tags)
            c.create_text(x, y, text=a["texto"], fill=TENUE, font=self.f_arista, tags=tags)

    def _tic(self) -> None:
        self._siguiente = None
        if self.cerrada:
            return
        ahora = time.monotonic()
        if not self.fijado and ahora > self.hasta:
            self.cerrar()
            return
        t = ahora - self.inicio
        self.c.delete("anim")
        quedan = False
        for p in self.pasos:
            if p["fijo"]:
                continue
            avance = (t - p["desde"]) / p["dura"]
            if avance <= 0:
                quedan = True
                continue
            if avance >= 1:
                p["fijo"] = True
                self._pintar(p, 1.0, ("fijo", p["tipo"]))
                # Las flechas, debajo de las cajas: que no crucen el texto.
                if p["tipo"] == "arista" and self.c.find_withtag("nodo"):
                    self.c.tag_lower("arista", "nodo")
                continue
            quedan = True
            self._pintar(p, avance, ("anim",))
        # Las etiquetas, por encima de cualquier línea (los carriles de los bucles se cruzan).
        self.c.tag_raise("etiqueta")
        self.c.tag_raise("icono")
        self._siguiente = self.root.after(ANIMACION_MS if quedan else 1000, self._tic)

    def _pintar(self, p: dict, avance: float, tags) -> None:
        if p["tipo"] == "nodo":
            self._pintar_nodo(p["cual"], avance, tags)
        else:
            self._pintar_arista(p["cual"], avance, tags)

    # ── el ratón ──
    def _icono_en(self, x, y):
        for nombre, item in self.iconos.items():
            x0, y0, x1, y1 = self.c.bbox(item)
            pad = 6 * self.s
            if x0 - pad <= x <= x1 + pad and y0 - pad <= y <= y1 + pad:
                return nombre
        return None

    def _baja(self, e) -> None:
        icono = self._icono_en(e.x, e.y)
        if icono:
            self._arrastre = None
            self.root.after(1, getattr(self, f"_{icono}"))
            return
        self._arrastre = (e.x_root - self.ventana.winfo_x(), e.y_root - self.ventana.winfo_y())

    def _mueve(self, e) -> None:
        if self._arrastre:
            dx, dy = self._arrastre
            self._colocar(e.x_root - dx, e.y_root - dy)

    def _sube(self, _e) -> None:
        if self._arrastre:
            import lienzo
            self._monitor = lienzo.pantalla_de_punto((self.ventana.winfo_x(), self.ventana.winfo_y()))
            self.movida = True
        self._arrastre = None

    def _cerrar(self) -> None:
        self.cerrar()

    def _fijar(self) -> None:
        self.fijado = not self.fijado
        self.c.itemconfigure(self.iconos["fijar"], text="●" if self.fijado else "○",
                             fill=BORDE if self.fijado else TENUE)
        if not self.fijado:
            self.hasta = time.monotonic() + segundos_de(None)

    def _ampliar(self) -> None:
        self.zoom = 1.0 if self.zoom > 1 else 1.45
        self._junto = (self.ventana.winfo_x(), self.ventana.winfo_y())
        self._maquetar_y_empezar(animar=False)

    def _colocar(self, x: int, y: int, w: int = 0, h: int = 0) -> None:
        """A su sitio por Win32 y no por `geometry`: con el estilo extendido cambiado, Tk
        no la mueve a coordenadas negativas (la pantalla de la izquierda) y la dejaba fuera
        de la vista. HWND_TOPMOST, sin activarla; sin tamaño, solo se mueve."""
        import lienzo
        banderas = 0x0010 | (0x0001 if not w else 0)          # NOACTIVATE (| NOSIZE)
        # Los HWND, como punteros: un -1 pasado como int de 32 bits no es HWND_TOPMOST en 64
        # bits, y SetWindowPos fallaba en silencio.
        lienzo._u32.SetWindowPos(wintypes.HWND(self.hwnd), wintypes.HWND(-1), int(x), int(y),
                                 int(w), int(h), banderas)

    def posicion(self) -> tuple:
        return self.ventana.winfo_x(), self.ventana.winfo_y()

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
