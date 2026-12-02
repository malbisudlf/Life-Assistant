"""Qué funciones del backend necesitan tests: las del nivel de módulo, puras (sin red, disco
ni modelos), de tamaño razonable y que ningún test nombra. Escrito por Qwen (la cuadrilla)."""
import ast
import re

_PATRON_IDENTIFICADOR = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_PATRONES_EXCLUIR = (
    r"requests\.",
    r"http\.",
    r"httpx",
    r"urlopen",
    r"_sb\(",
    r"supabase",
    r"SUPABASE",
    r"get_openai_client",
    r"\.chat\.completions",
    r"subprocess",
    r"os\.system",
    r"socket",
    r"smtplib",
    r"open\(",
    r"time\.sleep",
    r"threading",
)


def _tiene_return_con_valor(func: ast.FunctionDef) -> bool:
    """Devuelve True si la función tiene al menos un return con valor."""
    for nodo in ast.walk(func):
        if isinstance(nodo, ast.Return) and nodo.value is not None:
            return True
    return False


def _usa_excluido(fuente: str) -> bool:
    """Devuelve True si la fuente contiene alguno de los patrones excluidos."""
    for patron in _PATRONES_EXCLUIR:
        if re.search(patron, fuente):
            return True
    return False


def candidatas(codigo: str, modulo: str, nombres_en_tests: set[str], minimo: int = 6, maximo: int = 80) -> list[dict]:
    """Analiza un fichero Python y devuelve las funciones candidatas para tests unitarios."""
    arbol = ast.parse(codigo)
    resultado: list[dict] = []

    for nodo in arbol.body:
        # Solo funciones de nivel de módulo, no async, no métodos
        if not isinstance(nodo, ast.FunctionDef):
            continue
        if isinstance(nodo, ast.AsyncFunctionDef):
            continue
        # Excluir funciones con decoradores (endpoints)
        if nodo.decorator_list:
            continue
        # Excluir nombres ya en tests
        if nodo.name in nombres_en_tests:
            continue
        # Excluir si no tiene return con valor
        if not _tiene_return_con_valor(nodo):
            continue

        # Calcular líneas
        lineas = nodo.end_lineno - nodo.lineno + 1
        if lineas < minimo or lineas > maximo:
            continue

        # Obtener fuente exacta
        fuente = ast.get_source_segment(codigo, nodo)
        if fuente is None:
            continue

        # Excluir si usa red, BD, modelos, etc.
        if _usa_excluido(fuente):
            continue

        resultado.append({
            "modulo": modulo,
            "nombre": nodo.name,
            "lineas": lineas,
            "fuente": fuente,
        })

    # Orden: primero las de 15 a 40 líneas, luego el resto; dentro de cada grupo por nombre
    def clave_orden(c: dict):
        if 15 <= c["lineas"] <= 40:
            return (0, c["nombre"])
        return (1, c["nombre"])

    resultado.sort(key=clave_orden)
    return resultado


def nombres_usados(textos: list[str]) -> set[str]:
    """Devuelve todos los identificadores que aparecen en los textos dados."""
    nombres: set[str] = set()
    for texto in textos:
        nombres.update(_PATRON_IDENTIFICADOR.findall(texto))
    return nombres


def siguiente(candidatas: list[dict], probadas: set[str]) -> dict | None:
    """Devuelve la primera candidata cuyo módulo:nombre no esté en probadas."""
    for c in candidatas:
        clave = c["modulo"] + ":" + c["nombre"]
        if clave not in probadas:
            return c
    return None


def nombre_fichero_test(c: dict) -> str:
    """Devuelve el nombre del fichero de test para la candidata dada."""
    nombre = c["nombre"]
    # Quitar guiones bajos iniciales
    nombre = nombre.lstrip("_")
    return "tests/backend/test_taller_" + nombre + ".py"
