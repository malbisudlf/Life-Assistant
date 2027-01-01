"""Los widgets que cada uno le pide a Jarvis para su dashboard, y los colores (docs/WIDGETS.md).

Lógica pura sobre un diccionario: quien lee y escribe el fichero es `main.py`. Un widget es un
trozo de HTML con su estilo y su script, que el dashboard pinta en un iframe cerrado
(`src/lib/widgetsPropios.js`). No es código de la aplicación: vive con los datos de la cuenta,
así que lo que se hace uno no lo ve ni lo nota el otro.

La regla que manda: **un widget lee datos suyos o sale a internet, nunca las dos cosas**. El
código lo escribe un modelo que puede haber leído una web; así, uno torcido no tiene por dónde
sacar nada.
"""
import copy
import hashlib
import json
import re

MAX_WIDGETS = 30
MAX_CODIGO  = 40_000
MAX_DATOS   = 20_000
_CLAVE_RE   = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
_COLOR_RE   = re.compile(r"^#[0-9a-f]{6}$")

# Lo que un widget puede leer. Las rutas, en `FUENTES` de `src/lib/widgetsPropios.js`: las
# mismas claves (lo comprueba test_widgets.py).
FUENTES = {
    "agenda":   "los próximos eventos del calendario",
    "alarmas":  "sus alarmas",
    "casa":     "los aparatos de casa que puede ver, con su estado",
    "clima":    "el tiempo de hoy y de los próximos días",
    "entregas": "las entregas pendientes de la universidad",
    "finanzas": "el resumen de sus finanzas",
    "ideas":    "sus ideas apuntadas",
    "libros":   "sus libros, con cuándo los empezó y terminó",
    "salud":    "sus métricas de salud",
    "tareas":   "sus tareas pendientes",
}

# Los colores que se pueden cambiar: nombre para hablar → variable CSS del dashboard.
COLORES = {
    "acento": "--accent", "acento2": "--accent2", "fondo": "--bg", "tarjeta": "--surface",
    "tarjeta2": "--surface2", "texto": "--text", "apagado": "--muted", "bien": "--green",
}

GUIA = (
    "Cómo se escribe `codigo`: un trozo de HTML con <style> y <script> dentro, sin <html> ni "
    "librerías externas. Va en un iframe cerrado del ancho de la tarjeta (de 280 a 600 px), que "
    "crece solo con el contenido; el título lo pone el dashboard, no lo repitas. Usa las variables "
    "CSS del tema: --bg --surface --surface2 --border --text --muted --accent --accent2 --green. "
    "Desde el script: `await jarvis.leer('agenda')` da el JSON de una fuente declarada en `lee`; "
    "`await jarvis.datos()` y `await jarvis.guardar(objeto)` recuerdan cosas del propio widget "
    "(no hay localStorage). Contempla que una lectura falle o venga vacía, y dilo en la tarjeta. "
    "Si no conoces la forma de una fuente, pinta lo que encuentres con cuidado y no inventes "
    "campos. Con `internet` puede usar fetch a API públicas https que admitan CORS e imágenes "
    "https, pero entonces no puede leer ninguna fuente. No hay enlaces que saquen de la página, "
    "ni formularios, ni alert."
)


class WidgetMal(ValueError):
    """Lo que no vale, dicho para que el modelo lo corrija."""


def vacio() -> dict:
    return {"widgets": {}, "aspecto": {}}


def _sano(estado) -> dict:
    d = copy.deepcopy(estado) if isinstance(estado, dict) else {}
    if not isinstance(d.get("widgets"), dict):
        d["widgets"] = {}
    if not isinstance(d.get("aspecto"), dict):
        d["aspecto"] = {}
    return d


def _clave(valor) -> str:
    clave = str(valor or "").strip().lower()
    if not _CLAVE_RE.match(clave):
        raise WidgetMal("La clave va en minúsculas, con letras, números y guiones: «partidos-athletic».")
    return clave


def _el(d: dict, clave) -> tuple:
    clave = _clave(clave)
    w = d["widgets"].get(clave)
    if not w:
        raise WidgetMal(f"No hay ningún widget «{clave}». Mira cuáles hay con widgets_propios.")
    return clave, w


def guardar(estado, ahora: str, clave, titulo=None, codigo=None, lee=None, internet=None,
            columna=None) -> tuple:
    """Crea un widget, o cambia lo que se diga de uno que ya está. (estado nuevo, era nuevo)."""
    d = _sano(estado)
    clave = _clave(clave)
    antes = d["widgets"].get(clave)
    w = dict(antes or {"titulo": "", "codigo": "", "lee": [], "internet": False,
                       "columna": "left", "datos": None, "creado": ahora})
    if titulo is not None:
        w["titulo"] = " ".join(str(titulo).split())[:60]
    if codigo is not None:
        w["codigo"] = str(codigo).strip()
    if lee is not None:
        if not isinstance(lee, (list, tuple)):
            raise WidgetMal("`lee` es una lista de fuentes.")
        w["lee"] = sorted({str(x).strip().lower() for x in lee})
    if internet is not None:
        w["internet"] = internet is True or str(internet).strip().lower() in ("true", "1", "si", "sí")
    if columna is not None:
        w["columna"] = "right" if str(columna).strip().lower() in ("right", "derecha") else "left"
    if not w["titulo"] or not w["codigo"]:
        raise WidgetMal("Un widget nuevo necesita `titulo` y `codigo`.")
    if len(w["codigo"]) > MAX_CODIGO:
        raise WidgetMal(f"El código pasa de {MAX_CODIGO} caracteres: hazlo más corto.")
    raras = [x for x in w["lee"] if x not in FUENTES]
    if raras:
        raise WidgetMal(f"No existe la fuente {', '.join(raras)}. Hay: {', '.join(FUENTES)}.")
    if w["internet"] and w["lee"]:
        raise WidgetMal("Un widget lee datos suyos o sale a internet, no las dos cosas: haz dos.")
    if antes is None and len([x for x in d["widgets"].values() if not x.get("borrado")]) >= MAX_WIDGETS:
        raise WidgetMal(f"Ya hay {MAX_WIDGETS} widgets: borra alguno antes.")
    if antes and any(antes.get(k) != w.get(k) for k in ("codigo", "lee", "internet", "titulo")):
        # Una vuelta atrás, no un historial: para «déjalo como estaba».
        w["anterior"] = {k: antes.get(k) for k in ("codigo", "lee", "internet", "titulo")}
    w.pop("borrado", None)
    w["cambiado"] = ahora
    d["widgets"][clave] = w
    return d, antes is None or bool(antes.get("borrado"))


def borrar(estado, ahora: str, clave) -> dict:
    """Lo quita de la vista. El código se queda, para poder recuperarlo."""
    d = _sano(estado)
    clave, w = _el(d, clave)
    w["borrado"] = ahora
    return d


def recuperar(estado, ahora: str, clave) -> tuple:
    """Deshace: vuelve a poner uno borrado o, si está puesto, la versión anterior."""
    d = _sano(estado)
    clave, w = _el(d, clave)
    if w.pop("borrado", None):
        hecho = "Ha vuelto al dashboard."
    elif w.get("anterior"):
        ahora_mismo = {k: w.get(k) for k in ("codigo", "lee", "internet", "titulo")}
        w.update(w["anterior"])
        w["anterior"] = ahora_mismo
        hecho = "Vuelve a estar como antes del último cambio."
    else:
        raise WidgetMal("No tiene ninguna versión anterior.")
    w["cambiado"] = ahora
    return d, hecho


def poner_datos(estado, clave, datos) -> dict:
    d = _sano(estado)
    clave, w = _el(d, clave)
    if len(json.dumps(datos, ensure_ascii=False)) > MAX_DATOS:
        raise WidgetMal(f"Un widget guarda hasta {MAX_DATOS} caracteres.")
    w["datos"] = datos
    return d


def aspecto(estado, colores) -> dict:
    """Cambia los colores que se digan; uno a None o vacío vuelve al de siempre."""
    if not isinstance(colores, dict) or not colores:
        raise WidgetMal(f"Di qué colores: {', '.join(COLORES)}.")
    d = _sano(estado)
    for nombre, valor in colores.items():
        nombre = str(nombre).strip().lower()
        if nombre not in COLORES:
            raise WidgetMal(f"No existe el color «{nombre}». Hay: {', '.join(COLORES)}.")
        color = str(valor or "").strip().lower()
        if not color:
            d["aspecto"].pop(nombre, None)
        elif _COLOR_RE.match(color):
            d["aspecto"][nombre] = color
        else:
            raise WidgetMal(f"«{color[:20]}» no es un color: van como #c8a96e.")
    return d


def lista(estado) -> list:
    """Para Jarvis: sin el código, que se pide aparte."""
    return [{"clave": k, "titulo": w.get("titulo"), "lee": w.get("lee") or [],
             "internet": bool(w.get("internet")), "borrado": bool(w.get("borrado")),
             "cambiado": w.get("cambiado")} for k, w in sorted(_sano(estado)["widgets"].items())]


def ver(estado, clave) -> dict:
    clave, w = _el(_sano(estado), clave)
    return {"clave": clave, **{k: w.get(k) for k in ("titulo", "codigo", "lee", "internet", "columna")}}


def para_el_dashboard(estado) -> dict:
    d = _sano(estado)
    fuera = [{"clave": k, "titulo": w["titulo"], "codigo": w["codigo"], "lee": w.get("lee") or [],
              "internet": bool(w.get("internet")), "columna": w.get("columna") or "left",
              "datos": w.get("datos")}
             for k, w in sorted(d["widgets"].items(), key=lambda x: str(x[1].get("creado") or ""))
             if not w.get("borrado")]
    colores = {COLORES[k]: v for k, v in d["aspecto"].items() if k in COLORES}
    # Los `datos` no cuentan: los guarda el propio widget, y recargarlo por eso lo reiniciaría.
    huella = json.dumps([[{k: v for k, v in w.items() if k != "datos"} for w in fuera], colores],
                        sort_keys=True, ensure_ascii=False)
    return {"widgets": fuera, "aspecto": colores,
            "version": hashlib.sha256(huella.encode("utf-8")).hexdigest()[:16]}
