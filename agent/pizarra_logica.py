"""La lógica pura de las pizarras de Jarvis en el escritorio (`pizarra.py`): lo que se
acepta de cada una y cómo avanza una explicación paso a paso. Sin ventanas: se prueba en CI,
`tests/backend/test_pizarra.py`.

Las pizarras son las ventanas flotantes en las que Jarvis explica algo dibujándolo: el
diagrama (`diagrama_logica.py`), la traza de un código, la tabla comparativa y la línea de
tiempo. Lo que llega lo decide un modelo que pudo leer una web antes, así que cada una tiene
su esquema cerrado y recortado: texto y cifras, nunca nada que se ejecute. El código de una
traza **se enseña, no se corre**: los valores de las variables los pone el modelo.
"""

TONOS = ("normal", "bien", "mal", "aviso")
MAX_TITULO = 60

MAX_LINEAS_CODIGO = 60
MAX_ANCHO_LINEA = 110
MAX_PASOS = 40
MAX_VARIABLES = 10
MAX_NOTA = 180

MAX_COLUMNAS = 6
MAX_FILAS = 12
MAX_CELDA = 60

MAX_HITOS = 14

SI = frozenset({"si", "sí", "yes", "true", "✓", "✔"})
NO = frozenset({"no", "false", "✗", "✘"})


def _texto(valor, largo: int) -> str:
    return " ".join(str(valor if valor is not None else "").split())[:largo]


def _tono(valor) -> str:
    return valor if valor in TONOS else "normal"


def _entero(valor):
    try:
        n = int(valor)
    except (TypeError, ValueError):
        return None
    return n


# ── El paso a paso (recorrido de un diagrama y traza de un código) ──

def duracion_paso(nota: str) -> float:
    """Cuánto se queda un paso si no lo narra la voz: lo que se tarda en leer la nota."""
    return min(7.0, max(2.2, 1.4 + 0.055 * len(nota or "")))


class Reproductor:
    """Por qué paso va una explicación y cuándo toca el siguiente. La ventana le cuenta la
    hora y si la voz está hablando; él dice si se avanza. Sin reloj propio, como el
    `Tutorial` del lienzo, para poder probarlo.

    Con `narrar`, cada paso espera a que la voz acabe de decir su nota (y un respiro); sin
    ella, lo que se tarda en leerla. Al llegar al último se para ahí: no vuelve a empezar
    solo. ◀ ▶ mueven a mano y paran la reproducción; ⏯ la reanuda (desde el principio si ya
    había acabado)."""

    RESPIRO_S = 0.9
    MINIMO_S = 1.4

    def __init__(self, notas: list, narrar: bool = False):
        self.notas = list(notas)
        self.narrar = narrar
        self.i = -1                  # -1 = aún no ha empezado (se está dibujando)
        self.pausado = False
        self.desde = 0.0
        self.dicho_en = None

    @property
    def total(self) -> int:
        return len(self.notas)

    @property
    def acabado(self) -> bool:
        return self.i >= self.total - 1 and self.i >= 0

    def ir(self, i: int, ahora: float) -> bool:
        """Va al paso `i`. True si cambió (y entonces hay que pintar y, si narra, decirlo)."""
        i = max(0, min(i, self.total - 1))
        if i == self.i or not self.total:
            return False
        self.i, self.desde, self.dicho_en = i, ahora, None
        return True

    def dicho(self, ahora: float) -> None:
        if self.dicho_en is None:
            self.dicho_en = ahora

    def toca_seguir(self, ahora: float) -> bool:
        if self.pausado or self.i < 0 or self.acabado:
            return False
        if ahora - self.desde < self.MINIMO_S:
            return False
        if self.narrar:
            return self.dicho_en is not None and ahora - self.dicho_en >= self.RESPIRO_S
        return ahora - self.desde >= duracion_paso(self.notas[self.i])

    def siguiente(self, ahora: float) -> bool:
        return self.ir(self.i + 1, ahora)

    def a_mano(self, paso: int, ahora: float) -> bool:
        """◀ o ▶: un paso atrás o adelante, y queda en pausa (lo lleva él)."""
        self.pausado = True
        return self.ir(self.i + paso, ahora)

    def alternar(self, ahora: float) -> bool:
        """⏯. True si hay que pintar un paso nuevo (al reanudar tras acabar, vuelve al 1)."""
        if self.pausado or self.acabado:
            self.pausado = False
            if self.acabado:
                self.i = -1
                return self.ir(0, ahora)
            self.desde, self.dicho_en = ahora, ahora
            return False
        self.pausado = True
        return False


# ── La traza de un código ──

def validar_traza(datos):
    """`codigo` (texto, hasta 60 líneas) y `pasos` [{linea (1..n), variables {nombre:
    valor}, nota}]. Un paso con una línea que no existe se tira. None si no hay código o
    no queda ningún paso."""
    if not isinstance(datos, dict):
        return None
    codigo = datos.get("codigo")
    if not codigo and isinstance(datos.get("lineas"), list):     # ya validada: la valida el PC
        codigo = "\n".join(str(l) for l in datos["lineas"])        # y otra vez el reactor
    codigo = str(codigo or "").replace("\t", "    ").rstrip()
    lineas = [l.rstrip()[:MAX_ANCHO_LINEA] for l in codigo.split("\n")][:MAX_LINEAS_CODIGO]
    while lineas and not lineas[0].strip():
        lineas.pop(0)
    if not any(l.strip() for l in lineas):
        return None
    pasos = []
    crudos = datos.get("pasos") if isinstance(datos.get("pasos"), list) else []
    for p in crudos[:MAX_PASOS]:
        if not isinstance(p, dict):
            continue
        linea = _entero(p.get("linea"))
        if linea is None or not 1 <= linea <= len(lineas):
            continue
        variables = {}
        crudas = p.get("variables") if isinstance(p.get("variables"), dict) else {}
        for k, v in list(crudas.items())[:MAX_VARIABLES]:
            nombre = _texto(k, 24)
            if nombre:
                variables[nombre] = _texto(v if not isinstance(v, (list, dict)) else _corto(v), 48)
        pasos.append({"linea": linea, "variables": variables, "nota": _texto(p.get("nota"), MAX_NOTA)})
    if not pasos:
        return None
    return {"titulo": _texto(datos.get("titulo"), MAX_TITULO),
            "lenguaje": _texto(datos.get("lenguaje"), 20), "lineas": lineas, "pasos": pasos}


def _corto(valor) -> str:
    """Una lista o un dict como lo escribiría uno: [2, 4, 6]."""
    if isinstance(valor, list):
        return "[" + ", ".join(_corto(v) for v in valor[:12]) + (", …" if len(valor) > 12 else "") + "]"
    if isinstance(valor, dict):
        return "{" + ", ".join(f"{k}: {_corto(v)}" for k, v in list(valor.items())[:6]) + "}"
    return str(valor)


def variables_en(pasos: list, i: int) -> dict:
    """Las variables que se ven en el paso `i`: lo que cada paso dice, acumulado (una
    variable que un paso no menciona conserva su último valor)."""
    vistas = {}
    for p in pasos[:i + 1]:
        vistas.update(p["variables"])
    return vistas


def cambiadas(pasos: list, i: int) -> set:
    """Las variables que el paso `i` cambia respecto al anterior: se iluminan."""
    antes = variables_en(pasos, i - 1) if i > 0 else {}
    return {k for k, v in pasos[i]["variables"].items() if antes.get(k) != v}


# ── La tabla comparativa ──

def tipo_celda(valor: str) -> str:
    """«si» y «no» se pintan como ✓ y ✗; lo demás, texto."""
    v = (valor or "").strip().lower()
    if v in SI:
        return "si"
    if v in NO:
        return "no"
    return "texto"


def validar_tabla(datos):
    """`columnas` (las cosas que se comparan, hasta 6) y `filas` [{nombre (el criterio),
    valores (uno por columna), tono}]; `ganadora` (índice de la columna que gana, o su
    nombre) y una `nota` al pie. None si no hay columnas o no queda ninguna fila."""
    if not isinstance(datos, dict):
        return None
    columnas = [_texto(c, 30) for c in (datos.get("columnas") if isinstance(datos.get("columnas"), list) else [])]
    columnas = [c for c in columnas if c][:MAX_COLUMNAS]
    if not columnas:
        return None
    filas = []
    for f in (datos.get("filas") if isinstance(datos.get("filas"), list) else [])[:MAX_FILAS]:
        if not isinstance(f, dict):
            continue
        valores = f.get("valores") if isinstance(f.get("valores"), list) else []
        valores = [_texto(v, MAX_CELDA) for v in valores[:len(columnas)]]
        valores += [""] * (len(columnas) - len(valores))
        nombre = _texto(f.get("nombre"), 40)
        if not nombre and not any(valores):
            continue
        filas.append({"nombre": nombre, "valores": valores, "tono": _tono(f.get("tono"))})
    if not filas:
        return None
    ganadora = datos.get("ganadora")
    if isinstance(ganadora, str) and _texto(ganadora, 30) in columnas:
        ganadora = columnas.index(_texto(ganadora, 30))
    ganadora = _entero(ganadora) if not isinstance(ganadora, bool) else None
    if ganadora is not None and not 0 <= ganadora < len(columnas):
        ganadora = None
    return {"titulo": _texto(datos.get("titulo"), MAX_TITULO), "columnas": columnas,
            "filas": filas, "ganadora": ganadora, "nota": _texto(datos.get("nota"), MAX_NOTA)}


# ── La línea de tiempo ──

def validar_linea_tiempo(datos):
    """`hitos` [{fecha (texto corto: «1969», «mayo», «t = 3 s»), texto, tono}], en el
    orden en que se cuentan. None si no queda ninguno."""
    if not isinstance(datos, dict):
        return None
    hitos = []
    for h in (datos.get("hitos") if isinstance(datos.get("hitos"), list) else [])[:MAX_HITOS]:
        if not isinstance(h, dict):
            continue
        texto = _texto(h.get("texto"), 90)
        if not texto:
            continue
        hitos.append({"fecha": _texto(h.get("fecha"), 24), "texto": texto, "tono": _tono(h.get("tono"))})
    if not hitos:
        return None
    return {"titulo": _texto(datos.get("titulo"), MAX_TITULO), "hitos": hitos}


def reparto_hitos(n: int, ancho_hito: float, hueco: float, margen: float) -> list:
    """El centro x de cada hito sobre la línea, repartidos por igual. Arriba y abajo se
    alternan (lo decide quien pinta), así que caben más juntos que su ancho."""
    paso = max(ancho_hito / 2 + hueco, ancho_hito * 0.62)
    return [margen + ancho_hito / 2 + i * paso for i in range(n)]
