import pytest

from objetivos import (
    candidatas,
    nombres_usados,
    siguiente,
    nombre_fichero_test,
)


CODIGO_EJEMPLO = '''
import requests


def funcion_pura(a: int, b: int) -> int:
    """Función pura buena candidata."""
    resultado = a + b
    if resultado > 10:
        return resultado * 2
    elif resultado < 0:
        return 0
    else:
        return resultado


@app.route("/endpoint")
def endpoint_funcion():
    """Función con decorador, debe excluirse."""
    return "hola"


def usa_requests(url: str) -> str:
    """Función que usa requests, debe excluirse."""
    respuesta = requests.get(url)
    return respuesta.text


def corta(a):
    """Función demasiado corta."""
    return a


def sin_return(a):
    """Función sin return con valor."""
    print(a)


def funcion_anidada():
    """Función que contiene una anidada."""
    def interna():
        return 42
    return interna()


class MiClase:
    def metodo(self):
        """Método de clase, debe excluirse."""
        return self
'''


def test_candidatas_solo_pura():
    """Solo la función pura debe aparecer como candidata."""
    resultado = candidatas(CODIGO_EJEMPLO, "mi_modulo", set())
    nombres = [c["nombre"] for c in resultado]
    assert nombres == ["funcion_pura"]
    assert resultado[0]["modulo"] == "mi_modulo"
    assert resultado[0]["lineas"] > 0
    assert "resultado" in resultado[0]["fuente"]


def test_nombres_usados():
    """Comprueba que extrae todos los identificadores."""
    textos = ["def hola_mundo(x): return x", "import os"]
    nombres = nombres_usados(textos)
    assert "hola_mundo" in nombres
    assert "x" in nombres
    assert "def" in nombres
    assert "return" in nombres
    assert "import" in nombres
    assert "os" in nombres


def test_siguiente():
    """Comprueba que devuelve la primera no probada."""
    candidatas_list = [
        {"modulo": "m", "nombre": "a", "lineas": 10, "fuente": "def a(): pass"},
        {"modulo": "m", "nombre": "b", "lineas": 10, "fuente": "def b(): pass"},
        {"modulo": "m", "nombre": "c", "lineas": 10, "fuente": "def c(): pass"},
    ]
    probadas = {"m:a"}
    resultado = siguiente(candidatas_list, probadas)
    assert resultado is not None
    assert resultado["nombre"] == "b"

    # Si todas están probadas, devuelve None
    probadas_todas = {"m:a", "m:b", "m:c"}
    assert siguiente(candidatas_list, probadas_todas) is None


def test_nombre_fichero_test():
    """Comprueba la generación del nombre de fichero de test."""
    c = {"modulo": "m", "nombre": "_parsear_fecha", "lineas": 10, "fuente": ""}
    assert nombre_fichero_test(c) == "tests/backend/test_taller_parsear_fecha.py"

    c2 = {"modulo": "m", "nombre": "funcion_normal", "lineas": 10, "fuente": ""}
    assert nombre_fichero_test(c2) == "tests/backend/test_taller_funcion_normal.py"
