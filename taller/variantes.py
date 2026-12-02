"""Propuesta de núcleos alternativos para el modelo de jacobo.

Este módulo analiza el informe de un examen (formato de `evals/correr.py`)
para identificar herramientas que el modelo pierde a menudo y propone
variantes del núcleo actual para probarlas.
"""

from statistics import median


def _modelo(informe: dict) -> dict:
    """El primer modelo del informe. `evals/correr.py` los guarda en un diccionario
    {nombre del modelo: {aciertos, total, ratio, detalle: [casos]}}."""
    modelos = informe.get("modelos") or {}
    if isinstance(modelos, dict):
        return next(iter(modelos.values()), {}) or {}
    return modelos[0] if modelos else {}


def _casos(informe: dict) -> list:
    return list(_modelo(informe).get("detalle") or [])


def resumen_examen(informe: dict) -> dict:
    """Extrae un resumen del primer modelo del informe.

    Args:
        informe: Diccionario con la estructura del informe del examen.

    Returns:
        Diccionario con aciertos, total, porcentaje, mediana_segundos y fallos.
    """
    casos = _casos(informe)
    # Los casos que la API no llegó a contestar (`error`) no cuentan, como en correr.py.
    medidos = [c for c in casos if not c.get("error")]
    total = len(medidos)
    aciertos = sum(1 for c in medidos if c.get("acierto"))
    
    if total > 0:
        porcentaje = round((aciertos / total) * 100, 1)
    else:
        porcentaje = 0.0
    
    # Mediana de segundos de los casos sin error y con segundos > 0
    tiempos = [c["segundos"] for c in casos if not c.get("error") and c.get("segundos", 0) > 0]
    if tiempos:
        mediana_segundos = round(median(tiempos), 1)
    else:
        mediana_segundos = 0.0
    
    # Fallos: casos con acierto False y error vacío
    fallos = [c for c in casos if not c.get("acierto") and not c.get("error")]
    
    return {
        "aciertos": aciertos,
        "total": total,
        "porcentaje": porcentaje,
        "mediana_segundos": mediana_segundos,
        "fallos": fallos,
    }


def herramientas_perdidas(informe: dict) -> list[tuple[str, int]]:
    """Cuenta las herramientas que el modelo debería haber usado pero no usó.

    Args:
        informe: Diccionario con la estructura del informe del examen.

    Returns:
        Lista de tuplas (nombre, veces) ordenada por veces descendente y luego por nombre.
    """
    conteo = {}
    for caso in _casos(informe):
        if not caso.get("acierto") and not caso.get("error"):
            espera = caso.get("espera", [])
            for nombre in espera:
                conteo[nombre] = conteo.get(nombre, 0) + 1
    
    # Ordenar por veces descendente y luego por nombre ascendente
    ordenado = sorted(conteo.items(), key=lambda x: (-x[1], x[0]))
    return ordenado


def proponer(nucleo: tuple[str, ...], informe: dict, ya_probadas: set[str], tamanos: tuple[int, ...] = (2, 4, 6, 8)) -> list[str]:
    """Propone variantes del núcleo actual.

    Args:
        nucleo: Tupla de herramientas del núcleo actual.
        informe: Diccionario con la estructura del informe del examen.
        ya_probadas: Conjunto de variantes ya probadas.
        tamanos: Tupla de tamaños k para añadir herramientas.

    Returns:
        Lista de variantes (cadenas separadas por comas) sin duplicados.
    """
    nucleo_set = set(nucleo)
    nucleo_str = ",".join(nucleo)
    
    # Herramientas más perdidas
    perdidas = herramientas_perdidas(informe)
    
    # Variantes de añadir
    variantes_add = []
    for k in tamanos:
        # Las k herramientas más perdidas que no estén ya en el núcleo
        a_anadir = []
        for nombre, _ in perdidas:
            if nombre not in nucleo_set:
                a_anadir.append(nombre)
            if len(a_anadir) == k:
                break
        
        if a_anadir:
            variante = list(nucleo) + a_anadir
            variante_str = ",".join(variante)
            if variante_str != nucleo_str and variante_str not in ya_probadas:
                variantes_add.append(variante_str)
    
    # Variantes de quitar
    # Herramientas del núcleo que NO aparezcan en `espera` de ningún caso acertado
    herramientas_acertadas = set()
    for caso in _casos(informe):
        if caso.get("acierto"):
            herramientas_acertadas.update(caso.get("espera", []))
    
    variantes_remove = []
    for h in nucleo:
        if h not in herramientas_acertadas:
            # Variante sin esta herramienta
            nueva = [x for x in nucleo if x != h]
            if nueva:  # No dejar el núcleo vacío
                variante_str = ",".join(nueva)
                if variante_str != nucleo_str and variante_str not in ya_probadas:
                    variantes_remove.append(variante_str)
    
    # Eliminar duplicados manteniendo el orden
    vistas = set()
    resultado = []
    for v in variantes_add + variantes_remove:
        if v not in vistas:
            vistas.add(v)
            resultado.append(v)
    
    return resultado


def mejor(resultados: dict[str, dict], base: str, margen: float = 3.0) -> str | None:
    """Encuentra la mejor variante que supere a la base en al menos `margen` puntos.

    Args:
        resultados: Diccionario de variante (cadena) a resumen_examen.
        base: Variante actual.
        margen: Margen mínimo de puntos porcentuales para superar a la base.

    Returns:
        La variante con mayor porcentaje que supere el margen, o None.
    """
    if base not in resultados:
        return None
    
    base_resumen = resultados[base]
    base_pct = base_resumen.get("porcentaje", 0.0)
    
    mejor_variante = None
    mejor_pct = -1.0
    mejor_mediana = float('inf')
    
    for variante, resumen in resultados.items():
        if variante == base:
            continue
        
        pct = resumen.get("porcentaje", 0.0)
        mediana = resumen.get("mediana_segundos", 0.0)
        
        # Debe superar al base en al menos margen puntos
        if pct < base_pct + margen:
            continue
        
        # En empate de porcentaje, la de menor mediana_segundos
        if pct > mejor_pct or (pct == mejor_pct and mediana < mejor_mediana):
            mejor_variante = variante
            mejor_pct = pct
            mejor_mediana = mediana
    
    return mejor_variante
