"""Mutantes: la misma función estropeada a propósito, para saber si los tests sirven.

Un test en verde no demuestra nada. Si se cambia un `<` por un `<=` y los tests siguen en
verde, ese comportamiento no está probado: ahí tiene Qwen trabajo, y lo comprueba la
máquina (el test nuevo tiene que pasar con el código bueno y fallar con el estropeado).
Aquí solo hay lógica pura (árbol de Python); ejecutar los tests es cosa de `taller.py`.
"""
from __future__ import annotations

import ast
import copy

_COMPARA = {ast.Lt: ast.LtE, ast.LtE: ast.Lt, ast.Gt: ast.GtE, ast.GtE: ast.Gt,
            ast.Eq: ast.NotEq, ast.NotEq: ast.Eq, ast.In: ast.NotIn, ast.NotIn: ast.In,
            ast.Is: ast.IsNot, ast.IsNot: ast.Is}
_OPERA = {ast.Add: ast.Sub, ast.Sub: ast.Add, ast.Mult: ast.FloorDiv, ast.Div: ast.Mult,
          ast.FloorDiv: ast.Mult}


def _cambios(nodo: ast.AST):
    """Las maneras de estropear UN nodo: funciones que lo modifican en el sitio."""
    if isinstance(nodo, ast.Compare):
        for i, op in enumerate(nodo.ops):
            if type(op) in _COMPARA:
                yield lambda n, i=i, t=_COMPARA[type(op)]: n.ops.__setitem__(i, t())
    elif isinstance(nodo, ast.BoolOp):
        otro = ast.Or if isinstance(nodo.op, ast.And) else ast.And
        yield lambda n: setattr(n, "op", otro())
    elif isinstance(nodo, ast.BinOp) and type(nodo.op) in _OPERA:
        yield lambda n, t=_OPERA[type(nodo.op)]: setattr(n, "op", t())
    elif isinstance(nodo, ast.Constant):
        if isinstance(nodo.value, bool):
            yield lambda n: setattr(n, "value", not n.value)
        elif isinstance(nodo.value, (int, float)):
            yield lambda n: setattr(n, "value", n.value + 1)
    elif isinstance(nodo, (ast.If, ast.IfExp)):
        yield lambda n: setattr(n, "test", ast.UnaryOp(op=ast.Not(), operand=n.test))
    elif isinstance(nodo, ast.Return) and nodo.value is not None \
            and not (isinstance(nodo.value, ast.Constant) and nodo.value.value is None):
        yield lambda n: setattr(n, "value", ast.Constant(value=None))


def _sin_docstring(funcion: ast.FunctionDef) -> ast.FunctionDef:
    cuerpo = funcion.body
    if len(cuerpo) > 1 and isinstance(cuerpo[0], ast.Expr) and isinstance(cuerpo[0].value, ast.Constant):
        funcion.body = cuerpo[1:]
    return funcion


def generar(fuente: str, maximo: int = 24) -> list[dict]:
    """[{codigo, linea, antes, despues}] de una función. Repartidos por toda ella si hay
    más de `maximo`, y siempre los mismos para el mismo código."""
    funcion = _sin_docstring(ast.parse(fuente).body[0])
    original = ast.unparse(funcion)
    lineas = original.splitlines()
    salida, vistos = [], {original}
    for indice, nodo in enumerate(ast.walk(funcion)):
        for cual, _ in enumerate(_cambios(nodo)):
            copia = copy.deepcopy(funcion)
            objetivo = list(ast.walk(copia))[indice]
            list(_cambios(objetivo))[cual](objetivo)
            codigo = ast.unparse(ast.fix_missing_locations(copia))
            if codigo in vistos:
                continue
            vistos.add(codigo)
            n, antes, despues = next(((i, a, b) for i, (a, b) in enumerate(zip(lineas, codigo.splitlines()))
                                      if a != b), (0, "", ""))
            salida.append({"codigo": codigo, "linea": n + 1, "antes": antes.strip(),
                           "despues": despues.strip()})
    if len(salida) > maximo:
        paso = len(salida) / maximo
        salida = [salida[int(i * paso)] for i in range(maximo)]
    return salida


def sustituir(modulo: str, nombre: str, nueva: str) -> str:
    """El módulo entero con la función `nombre` (de nivel de módulo) cambiada por `nueva`."""
    for nodo in ast.parse(modulo).body:
        if isinstance(nodo, ast.FunctionDef) and nodo.name == nombre:
            lineas = modulo.split("\n")
            return "\n".join(lineas[:nodo.lineno - 1] + nueva.split("\n") + lineas[nodo.end_lineno:])
    raise ValueError(f"no encuentro la función {nombre}")


def describir(vivos: list[dict], maximo: int = 6) -> str:
    return "\n".join(f"{i}. línea {m['linea']}: «{m['antes']}» cambiada por «{m['despues']}»"
                     for i, m in enumerate(vivos[:maximo], 1))
