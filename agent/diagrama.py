"""El diagrama: Jarvis dibuja en el escritorio un diagrama de flujo, un esquema o una
arquitectura mientras lo explica, como quien lo pinta en una pizarra. Y si trae un
**recorrido**, después lo sigue con el dedo: un punto de luz viaja por las flechas de caja en
caja, la caja de cada paso se enciende y su nota sale al pie (y la dice, si `narrar`).

Es una `Pizarra` (`pizarra.py`): la ventana, la barra, el arrastre, el zoom y el paso a paso
son los de todas. Lo suyo es la maqueta y el orden de dibujo, lógica pura en
`diagrama_logica.py`, y aquí medir el texto, pintar y animar.
"""

import time

import tkinter.font as tkfont

from diagrama_logica import a_lo_largo, arista_entre, maquetar_en, orden_de_dibujo, punto_medio
from pizarra import FONDO, NODO, TENUE, TEXTO, Pizarra, mezcla, suave
from pizarra_logica import Reproductor

COLOR = {"normal": "#7fd8ff", "decision": "#f5d061", "bien": "#8ff0a4", "mal": "#ff7a7a",
         "aviso": "#f5d061"}
FLECHA = "#3fe0cf"
LUZ = "#e8fffb"
NODO_S = 0.32          # lo que tarda en aparecer una caja
FLECHA_PX_S = 520      # lo rápido que se dibuja una flecha (px/s, a escala 1)
ENTRE_S = 0.12         # el respiro entre una pieza y la siguiente
VIAJE_S = 0.75         # lo que tarda el punto del recorrido de una caja a la siguiente


def _color_nodo(n: dict) -> str:
    if n["tono"] != "normal":
        return COLOR[n["tono"]]
    return COLOR["decision"] if n["forma"] == "decision" else COLOR["normal"]


class VentanaDiagrama(Pizarra):
    tipo = "diagrama"

    def __init__(self, app, diagrama: dict, segundos=None, junto=None, narrar: bool = False):
        super().__init__(app, diagrama, segundos, junto, narrar)
        self.diagrama = diagrama
        self.nodos = {n["id"]: n for n in diagrama["nodos"]}
        recorrido = diagrama.get("recorrido") or []
        if recorrido:
            self.rep = Reproductor([p["nota"] for p in recorrido], narrar=self.narrar)
            self.pie_lineas = 2
        self.actual, self.camino, self.paso_desde = None, None, 0.0
        self.empezar()

    def reiniciar_dibujo(self):
        for p in getattr(self, "pasos", []):
            p["fijo"] = False

    # ── medir y maquetar ──
    def _medir(self, k: float) -> tuple:
        """El (ancho, alto) de cada caja y sus líneas de texto, a la escala `k`."""
        s = self.s * k
        tamanos, textos = {}, {}
        alto_linea = self.f_nodo.metrics("linespace")
        for n in self.diagrama["nodos"]:
            lineas = self.envolver(n["texto"], int(170 * s), self.f_nodo)
            w = max(self.f_nodo.measure(l) for l in lineas) + int(28 * s)
            h = len(lineas) * alto_linea + int(20 * s)
            if n["forma"] == "decision":
                w += int(34 * s)          # las puntas del hexágono
            elif n["forma"] in ("inicio", "fin"):
                w += int(12 * s)
            tamanos[n["id"]] = (max(w, int(90 * s)), max(h, int(38 * s)))
            textos[n["id"]] = lineas
        return tamanos, textos

    def maquetar(self, k):
        s = self.s * k
        self.f_nodo = tkfont.Font(family="Consolas", size=max(7, round(9 * k)), weight="bold")
        self.f_arista = tkfont.Font(family="Consolas", size=max(6, round(8 * k)))
        tamanos, self.textos = self._medir(k)
        m = maquetar_en(self.diagrama, tamanos, hueco_x=36 * s, hueco_y=54 * s, margen=26 * s,
                        carril=24 * s)
        self.m = m
        ancho, alto = m["ancho"], m["alto"]
        # Las etiquetas de las flechas que vuelven van sobre su carril, al borde: que quepan.
        for a in m["aristas"]:
            if a["vuelta"] and a["texto"]:
                x, y = punto_medio(a["puntos"])
                ancho = max(ancho, x + self.f_arista.measure(a["texto"]) / 2 + 14 * s)
                alto = max(alto, y + self.f_arista.metrics("linespace") + 10 * s)
        # Las flechas se dibujan a la vez que todo lo demás: su duración depende de su largo.
        self.pasos, t = [], 0.25
        for tipo, cual in orden_de_dibujo(m, self.diagrama["aristas"]):
            if tipo == "nodo":
                dura = NODO_S
            else:
                pts = next(a for a in m["aristas"] if a["i"] == cual)["puntos"]
                largo = sum(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
                            for (x0, y0), (x1, y1) in zip(pts, pts[1:]))
                dura = max(0.25, largo / (FLECHA_PX_S * s))
            self.pasos.append({"tipo": tipo, "cual": cual, "desde": t, "dura": dura, "fijo": False})
            t += dura * (0.55 if tipo == "nodo" else 0.8) + ENTRE_S
        return ancho, alto

    def pintar(self, oy):
        self.oy = oy

    # ── pintar ──
    def _caja(self, nid: str):
        l, t, r, b = self.m["nodos"][nid]
        return l, t + self.oy, r, b + self.oy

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
        n = self.nodos[nid]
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
                        mezcla(color, FONDO, 0.72), "", max(2, 3 * s), tags)
        self._forma(n, caja_v, mezcla(FONDO, color, avance), mezcla(FONDO, NODO, avance),
                    max(1.5, 2 * s), tags)
        if avance >= 0.5:
            lineas = self.textos[nid]
            alto = self.f_nodo.metrics("linespace")
            y = cy - len(lineas) * alto / 2
            for linea in lineas:
                self.c.create_text(cx, y, text=linea, anchor="n", font=self.f_nodo,
                                   fill=mezcla(FONDO, TEXTO, (avance - 0.5) * 2), tags=tags)
                y += alto

    def _puntos(self, a: dict) -> list:
        return [(x, y + self.oy) for x, y in a["puntos"]]

    def _pintar_arista(self, i: int, avance: float, tags) -> None:
        c, s = self.c, self.s * self.k
        a = next(x for x in self.m["aristas"] if x["i"] == i)
        pts = self._puntos(a)
        trozo = a_lo_largo(pts, avance)
        if len(trozo) < 2:
            return
        plano = [v for p in trozo for v in p]
        curva = len(trozo) > 2
        c.create_line(*plano, fill=mezcla(FLECHA, FONDO, 0.75), width=max(3, 6 * s),
                      smooth=curva, capstyle="round", joinstyle="round", tags=tags)
        flecha = {"arrow": "last", "arrowshape": (int(10 * s), int(12 * s), int(5 * s))} \
            if avance >= 1 else {}
        c.create_line(*plano, fill=FLECHA, width=max(1.5, 2 * s), smooth=curva,
                      capstyle="round", joinstyle="round", tags=tags, **flecha)
        if avance < 1:
            # La punta del rotulador.
            x, y = trozo[-1]
            r = 4 * s
            c.create_oval(x - r * 1.8, y - r * 1.8, x + r * 1.8, y + r * 1.8,
                          fill=mezcla(FLECHA, FONDO, 0.6), outline="", tags=tags)
            c.create_oval(x - r, y - r, x + r, y + r, fill=LUZ, outline="", tags=tags)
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

    def _pintar(self, p: dict, avance: float, tags) -> None:
        if p["tipo"] == "nodo":
            self._pintar_nodo(p["cual"], avance, tags)
        else:
            self._pintar_arista(p["cual"], avance, tags)

    def animar(self, t):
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
        if self.actual is not None:
            quedan = self._pintar_recorrido() or quedan
        return quedan

    # ── el recorrido ──
    def mostrar_paso(self, i):
        recorrido = self.diagrama["recorrido"]
        previo = recorrido[i - 1]["nodo"] if i > 0 else None
        self.actual = recorrido[i]["nodo"]
        self.camino = None
        if previo and previo != self.actual:
            a = arista_entre(self.m, self.diagrama["aristas"], previo, self.actual)
            if a is not None:
                self.camino = self._puntos(a)
            else:
                (l0, t0, r0, b0), (l1, t1, r1, b1) = self._caja(previo), self._caja(self.actual)
                self.camino = [((l0 + r0) / 2, (t0 + b0) / 2), ((l1 + r1) / 2, (t1 + b1) / 2)]
        self.paso_desde = time.monotonic()
        self.c.delete("recorrido")
        # Las cajas ya visitadas quedan marcadas con un punto, para ver por dónde se ha ido.
        s = self.s * self.k
        for nid in {p["nodo"] for p in recorrido[:i]}:
            l, t, r, _b = self._caja(nid)
            self.c.create_oval(r - 9 * s, t + 5 * s, r - 4 * s, t + 10 * s, fill=FLECHA,
                               outline="", tags=("recorrido", "etiqueta"))

    def _pintar_recorrido(self) -> bool:
        c, s = self.c, self.s * self.k
        dt = time.monotonic() - self.paso_desde
        n = self.nodos[self.actual]
        viajando = self.camino is not None and dt < VIAJE_S
        if viajando:
            trozo = a_lo_largo(self.camino, suave(dt / VIAJE_S))
            x, y = trozo[-1]
            for k, radio in ((0.55, 11), (0.25, 7), (0.0, 4)):
                r = radio * s
                c.create_oval(x - r, y - r, x + r, y + r, fill=mezcla(LUZ, FONDO, k), outline="",
                              tags=("anim",))
            return True
        # La caja de este paso, encendida y latiendo.
        pulso = (time.monotonic() * 1.6) % 1.0
        l, t, r, b = self._caja(self.actual)
        for g, k in ((int(5 * s + 8 * s * pulso), 0.35 + 0.6 * pulso), (int(3 * s), 0.0)):
            self._forma(n, (l - g, t - g, r + g, b + g), mezcla(LUZ, FONDO, k), "",
                        max(2, 2.5 * s), ("anim",))
        return not (self.rep and self.rep.pausado)
