"""Tests para taller/variantes.py."""

import json
from pathlib import Path

import pytest

from variantes import resumen_examen, herramientas_perdidas, proponer, mejor


@pytest.fixture
def informe_ejemplo():
    """Carga el informe de ejemplo."""
    ruta = Path(__file__).parent / "ejemplo_eval.json"
    if not ruta.exists():
        pytest.skip("ejemplo_eval.json no disponible en el entorno de pruebas")
    with open(ruta, "r", encoding="utf-8") as f:
        return json.load(f)


def test_resumen_examen_basico(informe_ejemplo):
    """Prueba el resumen básico del informe de ejemplo."""
    resumen = resumen_examen(informe_ejemplo)
    
    # Verificar estructura
    assert "aciertos" in resumen
    assert "total" in resumen
    assert "porcentaje" in resumen
    assert "mediana_segundos" in resumen
    assert "fallos" in resumen
    
    # Verificar tipos
    assert isinstance(resumen["aciertos"], int)
    assert isinstance(resumen["total"], int)
    assert isinstance(resumen["porcentaje"], float)
    assert isinstance(resumen["mediana_segundos"], float)
    assert isinstance(resumen["fallos"], list)
    
    # Verificar valores
    assert resumen["total"] > 0
    assert resumen["aciertos"] <= resumen["total"]
    assert 0.0 <= resumen["porcentaje"] <= 100.0


def test_resumen_examen_vacio():
    """Prueba el resumen con un informe vacío."""
    informe = {"modelos": []}
    resumen = resumen_examen(informe)
    
    assert resumen["aciertos"] == 0
    assert resumen["total"] == 0
    assert resumen["porcentaje"] == 0.0
    assert resumen["mediana_segundos"] == 0.0
    assert resumen["fallos"] == []


def test_resumen_examen_sin_casos():
    """Prueba el resumen con un modelo sin casos."""
    informe = {"modelos": [{"detalle": []}]}
    resumen = resumen_examen(informe)
    
    assert resumen["aciertos"] == 0
    assert resumen["total"] == 0
    assert resumen["porcentaje"] == 0.0
    assert resumen["mediana_segundos"] == 0.0
    assert resumen["fallos"] == []


def test_resumen_examen_con_fallos():
    """Prueba el resumen con casos fallados."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": True, "error": "", "segundos": 1.0},
                    {"acierto": False, "error": "", "segundos": 2.0},
                    {"acierto": False, "error": "timeout", "segundos": 3.0},
                ]
            }
        ]
    }
    resumen = resumen_examen(informe)
    
    assert resumen["aciertos"] == 1
    # El caso con error (la API no contestó) no cuenta, como en evals/correr.py.
    assert resumen["total"] == 2
    assert resumen["porcentaje"] == 50.0
    assert resumen["mediana_segundos"] == 1.5  # Mediana de [1.0, 2.0]
    assert len(resumen["fallos"]) == 1
    assert resumen["fallos"][0]["acierto"] == False
    assert resumen["fallos"][0]["error"] == ""


def test_herramientas_perdidas_basico(informe_ejemplo):
    """Prueba herramientas_perdidas con el informe de ejemplo."""
    perdidas = herramientas_perdidas(informe_ejemplo)
    
    # Verificar estructura
    assert isinstance(perdidas, list)
    for item in perdidas:
        assert isinstance(item, tuple)
        assert len(item) == 2
        assert isinstance(item[0], str)
        assert isinstance(item[1], int)
        assert item[1] > 0


def test_herramientas_perdidas_vacio():
    """Prueba herramientas_perdidas con informe vacío."""
    informe = {"modelos": []}
    perdidas = herramientas_perdidas(informe)
    assert perdidas == []


def test_herramientas_perdidas_sin_fallos():
    """Prueba herramientas_perdidas sin casos fallados."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": True, "error": "", "segundos": 1.0},
                ]
            }
        ]
    }
    perdidas = herramientas_perdidas(informe)
    assert perdidas == []


def test_herramientas_perdidas_orden():
    """Prueba el orden de herramientas_perdidas."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": False, "error": "", "segundos": 1.0, "espera": ["b", "a"]},
                    {"acierto": False, "error": "", "segundos": 2.0, "espera": ["a"]},
                    {"acierto": False, "error": "", "segundos": 3.0, "espera": ["c"]},
                ]
            }
        ]
    }
    perdidas = herramientas_perdidas(informe)
    
    # a aparece 2 veces, b y c aparecen 1 vez
    # Orden: a (2), b (1), c (1) - por veces desc y luego nombre asc
    assert perdidas[0] == ("a", 2)
    assert perdidas[1] == ("b", 1)
    assert perdidas[2] == ("c", 1)


def test_proponer_basico(informe_ejemplo):
    """Prueba proponer con el informe de ejemplo."""
    nucleo = ("buscar", "leer")
    ya_probadas = set()
    variantes = proponer(nucleo, informe_ejemplo, ya_probadas)
    
    # Verificar estructura
    assert isinstance(variantes, list)
    for v in variantes:
        assert isinstance(v, str)
        assert v != ",".join(nucleo)  # No debe ser igual al núcleo actual
    
    # No debe haber duplicados
    assert len(variantes) == len(set(variantes))


def test_proponer_sin_perdidas():
    """Prueba proponer sin herramientas perdidas."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": True, "error": "", "segundos": 1.0, "espera": ["x"]},
                ]
            }
        ]
    }
    nucleo = ("a", "b")
    ya_probadas = set()
    variantes = proponer(nucleo, informe, ya_probadas)
    
    # No hay herramientas perdidas, pero puede haber variantes de quitar
    # Si a o b no aparecen en espera de casos acertados, se proponen variantes sin ellas
    # En este caso, espera es ["x"], así que a y b no aparecen -> variantes sin a y sin b
    assert "b" in variantes  # Variante sin a
    assert "a" in variantes  # Variante sin b


def test_proponer_con_ya_probadas():
    """Prueba proponer con variantes ya probadas."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": False, "error": "", "segundos": 1.0, "espera": ["c"]},
                ]
            }
        ]
    }
    nucleo = ("a", "b")
    ya_probadas = {"a,b,c"}  # Variante con c ya probada
    variantes = proponer(nucleo, informe, ya_probadas)
    
    # La variante "a,b,c" no debe aparecer
    assert "a,b,c" not in variantes


def test_proponer_tamanos():
    """Prueba proponer con diferentes tamaños."""
    informe = {
        "modelos": [
            {
                "detalle": [
                    {"acierto": False, "error": "", "segundos": 1.0, "espera": ["c", "d", "e", "f"]},
                ]
            }
        ]
    }
    nucleo = ("a", "b")
    ya_probadas = set()
    variantes = proponer(nucleo, informe, ya_probadas, tamanos=(2, 4))
    
    # Con k=2: a,b,c,d
    # Con k=4: a,b,c,d,e,f
    assert "a,b,c,d" in variantes
    assert "a,b,c,d,e,f" in variantes


def test_mejor_basico():
    """Prueba mejor con resultados básicos."""
    resultados = {
        "base": {"porcentaje": 50.0, "mediana_segundos": 1.0},
        "variante1": {"porcentaje": 55.0, "mediana_segundos": 2.0},
        "variante2": {"porcentaje": 52.0, "mediana_segundos": 1.5},
    }
    base = "base"
    margen = 3.0
    
    mejor_variante = mejor(resultados, base, margen)
    
    # variante1 supera a base en 5 puntos (> 3)
    # variante2 supera a base en 2 puntos (< 3)
    assert mejor_variante == "variante1"


def test_mejor_empate():
    """Prueba mejor con empate en porcentaje."""
    resultados = {
        "base": {"porcentaje": 50.0, "mediana_segundos": 1.0},
        "variante1": {"porcentaje": 55.0, "mediana_segundos": 2.0},
        "variante2": {"porcentaje": 55.0, "mediana_segundos": 1.5},
    }
    base = "base"
    margen = 3.0
    
    mejor_variante = mejor(resultados, base, margen)
    
    # Empate en porcentaje (55.0), variante2 tiene menor mediana (1.5 < 2.0)
    assert mejor_variante == "variante2"


def test_mejor_sin_superar_margen():
    """Prueba mejor cuando nadie supera el margen."""
    resultados = {
        "base": {"porcentaje": 50.0, "mediana_segundos": 1.0},
        "variante1": {"porcentaje": 52.0, "mediana_segundos": 2.0},
    }
    base = "base"
    margen = 3.0
    
    mejor_variante = mejor(resultados, base, margen)
    
    # variante1 solo supera en 2 puntos (< 3)
    assert mejor_variante is None


def test_mejor_base_no_existe():
    """Prueba mejor cuando la base no está en resultados."""
    resultados = {
        "variante1": {"porcentaje": 55.0, "mediana_segundos": 2.0},
    }
    base = "base"
    margen = 3.0
    
    mejor_variante = mejor(resultados, base, margen)
    
    assert mejor_variante is None


def test_mejor_resultados_vacios():
    """Prueba mejor con resultados vacíos."""
    resultados = {}
    base = "base"
    margen = 3.0
    
    mejor_variante = mejor(resultados, base, margen)
    
    assert mejor_variante is None
