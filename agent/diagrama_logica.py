"""La lógica pura de los diagramas que Jarvis dibuja en el escritorio (`lienzo.py`): el
esquema que se acepta, dónde va cada caja y en qué orden se dibuja. Sin ventanas: se prueba
en CI, `tests/backend/test_diagrama.py`.

Lo decide un modelo, que pudo leer una web antes: por eso el esquema es cerrado y recortado,
como el de las tarjetas (`lienzo_logica`). Texto, formas de una lista y flechas entre ids
que existen; nada se ejecuta ni se interpreta. Lo peor que puede salir es un diagrama feo.

La maqueta es un «por capas» sencillo (Sugiyama sin nodos ficticios): las flechas que
vuelven atrás (un bucle, «repetir») se apartan, el resto decide la fila de cada caja por el
camino más largo, el orden dentro de la fila se ordena por baricentro para cruzar poco, y
cada caja se centra bajo sus padres sin pisar a sus vecinas. Las que vuelven atrás salen por
la derecha y suben por su propio carril, como en una pizarra.
"""

FORMAS = ("caja", "decision", "inicio", "fin")
TONOS = ("normal", "bien", "mal", "aviso")
MAX_NODOS = 18
MAX_ARISTAS = 30
MAX_TEXTO_NODO = 90
MAX_TEXTO_ARISTA = 24
MAX_TITULO = 60
MAX_RECORRIDO = 24
MAX_NOTA = 180
DIRECCIONES = ("abajo", "derecha")
SEGUNDOS_POR_DEFECTO = 600          # diez minutos: un diagrama se estudia, no se ojea
SEGUNDOS_MAX = 3600


def _texto(valor, largo: int) -> str:
    return " ".join(str(valor or "").split())[:largo]


def _id(valor) -> str:
    return _texto(valor, 32)


def segundos(valor) -> int:
    try:
        n = float(valor)
    except (TypeError, ValueError):
        return SEGUNDOS_POR_DEFECTO
    if n != n or n <= 0:
        return SEGUNDOS_POR_DEFECTO
    return int(min(max(n, 10), SEGUNDOS_MAX))


def validar_diagrama(diagrama):
    """El diagrama, limpio: `titulo`, `nodos` ([{id, texto, forma, tono}]) y `aristas`
    ([{de, a, texto}]). Un nodo sin id toma su posición como id; uno sin texto se tira; una
    flecha a un id que no existe, también. None si no queda ni un nodo."""
    if not isinstance(diagrama, dict):
        return None
    nodos, vistos = [], set()
    crudos = diagrama.get("nodos") if isinstance(diagrama.get("nodos"), list) else []
    for i, n in enumerate(crudos[:MAX_NODOS]):
        if isinstance(n, str):
            n = {"texto": n}
        if not isinstance(n, dict):
            continue
        texto = _texto(n.get("texto"), MAX_TEXTO_NODO)
        nid = _id(n.get("id")) or str(i + 1)
        if not texto or nid in vistos:
            continue
        vistos.add(nid)
        forma = n.get("forma") if n.get("forma") in FORMAS else "caja"
        tono = n.get("tono") if n.get("tono") in TONOS else "normal"
        nodos.append({"id": nid, "texto": texto, "forma": forma, "tono": tono})
    if not nodos:
        return None
    aristas, pares = [], set()
    crudas = diagrama.get("aristas") if isinstance(diagrama.get("aristas"), list) else []
    for a in crudas[:MAX_ARISTAS]:
        if not isinstance(a, dict):
            continue
        de, hacia = _id(a.get("de")), _id(a.get("a"))
        if de not in vistos or hacia not in vistos or de == hacia or (de, hacia) in pares:
            continue
        pares.add((de, hacia))
        aristas.append({"de": de, "a": hacia, "texto": _texto(a.get("texto"), MAX_TEXTO_ARISTA)})
    direccion = diagrama.get("direccion") if diagrama.get("direccion") in DIRECCIONES else "abajo"
    return {"titulo": _texto(diagrama.get("titulo"), MAX_TITULO), "nodos": nodos, "aristas": aristas,
            "direccion": direccion,
            "recorrido": validar_recorrido(diagrama.get("recorrido"), vistos)}


def validar_recorrido(pasos, ids) -> list:
    """El recorrido que explica el diagrama: [{nodo, nota}] en orden, como quien sigue el
    flujo con el dedo (puede repetir nodos: un bucle se recorre dos veces). Un paso a un
    nodo que no existe se tira."""
    salida = []
    for p in (pasos if isinstance(pasos, list) else [])[:MAX_RECORRIDO]:
        if isinstance(p, str):
            p = {"nodo": p}
        if not isinstance(p, dict):
            continue
        nodo = _id(p.get("nodo"))
        if nodo in ids:
            salida.append({"nodo": nodo, "nota": _texto(p.get("nota"), MAX_NOTA)})
    return salida


def vueltas(nodos: list, aristas: list) -> set:
    """Los índices de las flechas que cierran un ciclo (las que vuelven atrás). DFS en el
    orden en que el modelo escribió los nodos, empezando por los que no tienen entrada: así
    «repetir» es la que vuelve, no la primera que se escribió."""
    ids = [n["id"] for n in nodos]
    salen = {i: [] for i in ids}
    for k, a in enumerate(aristas):
        salen[a["de"]].append((k, a["a"]))
    con_entrada = {a["a"] for a in aristas}
    estado, atras = {}, set()                 # 1 = en la pila, 2 = terminado
    for raiz in [i for i in ids if i not in con_entrada] + ids:
        if raiz in estado:
            continue
        pila = [(raiz, iter(salen[raiz]))]
        estado[raiz] = 1
        while pila:
            nodo, hijos = pila[-1]
            for k, hijo in hijos:
                if estado.get(hijo) == 1:
                    atras.add(k)
                elif hijo not in estado:
                    estado[hijo] = 1
                    pila.append((hijo, iter(salen[hijo])))
                    break
            else:
                estado[nodo] = 2
                pila.pop()
    return atras


def filas(nodos: list, aristas: list, atras: set) -> dict:
    """La fila de cada nodo: el camino más largo desde un nodo sin entrada, sin contar las
    flechas que vuelven atrás (sin ellas el grafo no tiene ciclos)."""
    ids = [n["id"] for n in nodos]
    entran = {i: [] for i in ids}
    for k, a in enumerate(aristas):
        if k not in atras:
            entran[a["a"]].append(a["de"])
    fila, pendientes = {}, list(ids)
    while pendientes:
        sigue = []
        for i in pendientes:
            if all(p in fila for p in entran[i]):
                fila[i] = max((fila[p] + 1 for p in entran[i]), default=0)
            else:
                sigue.append(i)
        if len(sigue) == len(pendientes):      # no debería pasar sin ciclos; por si acaso
            for i in sigue:
                fila[i] = 0
            break
        pendientes = sigue
    return fila


def ordenar(nodos: list, aristas: list, atras: set, fila: dict, vueltas_max: int = 4) -> list:
    """Las filas, cada una con sus ids en orden de izquierda a derecha. Se empieza por el
    orden en que llegaron y se reordena por baricentro, bajando y subiendo, para cruzar
    poco."""
    n_filas = max(fila.values()) + 1
    capas = [[n["id"] for n in nodos if fila[n["id"]] == f] for f in range(n_filas)]
    padres = {n["id"]: [] for n in nodos}
    hijos = {n["id"]: [] for n in nodos}
    for k, a in enumerate(aristas):
        if k not in atras:
            padres[a["a"]].append(a["de"])
            hijos[a["de"]].append(a["a"])

    def reordenar(capa, vecinos, pos):
        def clave(item):
            i, nid = item
            vs = [pos[v] for v in vecinos[nid] if v in pos]
            return (sum(vs) / len(vs) if vs else i, i)
        return [nid for _, nid in sorted(enumerate(capa), key=clave)]

    for _ in range(vueltas_max):
        pos = {}
        for capa in capas:
            for i, nid in enumerate(capa):
                pos[nid] = i
        for f in range(1, n_filas):
            capas[f] = reordenar(capas[f], padres, pos)
            pos.update({nid: i for i, nid in enumerate(capas[f])})
        for f in range(n_filas - 2, -1, -1):
            capas[f] = reordenar(capas[f], hijos, pos)
            pos.update({nid: i for i, nid in enumerate(capas[f])})
    return capas


def _repartir(deseados: list, anchos: list, hueco: float) -> list:
    """Centros en una fila lo más cerca posible de `deseados`, en orden y sin pisarse:
    empuja a la derecha lo que choca y luego reparte el desvío para que la fila no se
    escore."""
    xs = list(deseados)
    for i in range(1, len(xs)):
        minimo = xs[i - 1] + (anchos[i - 1] + anchos[i]) / 2 + hueco
        xs[i] = max(xs[i], minimo)
    desvio = sum(x - d for x, d in zip(xs, deseados)) / len(xs)
    return [x - desvio for x in xs]


def maquetar(diagrama: dict, tamanos: dict, hueco_x: float = 40, hueco_y: float = 56,
             margen: float = 24, carril: float = 26) -> dict:
    """Dónde va cada cosa, en píxeles desde la esquina del dibujo. `tamanos` da el (ancho,
    alto) de cada nodo, que mide quien sabe de fuentes. Devuelve `ancho` y `alto` del
    dibujo, `nodos` {id: (izq, arriba, der, abajo)}, `aristas` [{puntos, texto, vuelta,
    i}] y `capas` (los ids por fila, que es el orden en que se dibuja)."""
    nodos, aristas = diagrama["nodos"], diagrama["aristas"]
    atras = vueltas(nodos, aristas)
    fila = filas(nodos, aristas, atras)
    capas = ordenar(nodos, aristas, atras, fila)
    padres = {n["id"]: [] for n in nodos}
    for k, a in enumerate(aristas):
        if k not in atras:
            padres[a["a"]].append(a["de"])

    centro_x, cajas, y = {}, {}, margen
    for capa in capas:
        anchos = [tamanos[i][0] for i in capa]
        alto = max(tamanos[i][1] for i in capa)
        deseados, x = [], 0.0
        for i, nid in enumerate(capa):
            ps = [centro_x[p] for p in padres[nid] if p in centro_x]
            if ps:
                deseados.append(sum(ps) / len(ps))
            else:
                deseados.append(x + anchos[i] / 2)
            x += anchos[i] + hueco_x
        for nid, cx in zip(capa, _repartir(deseados, anchos, hueco_x)):
            centro_x[nid] = cx
            w, h = tamanos[nid]
            top = y + (alto - h) / 2
            cajas[nid] = [cx - w / 2, top, cx + w / 2, top + h]
        y += alto + hueco_y
    # Todo a la derecha del margen.
    izq = min(c[0] for c in cajas.values())
    for c in cajas.values():
        c[0] += margen - izq
        c[2] += margen - izq
    ancho = max(c[2] for c in cajas.values()) + margen
    alto = y - hueco_y + margen

    # Las flechas hacia abajo salen repartidas por el borde de abajo de su caja y entran
    # repartidas por el de arriba, ordenadas por dónde está la otra punta (no se cruzan).
    salen, entran = {}, {}
    for k, a in enumerate(aristas):
        if k not in atras:
            salen.setdefault(a["de"], []).append(k)
            entran.setdefault(a["a"], []).append(k)

    def punto_en(borde_de, lista, k, otra):
        orden = sorted(lista, key=lambda j: centro(cajas[otra(j)])[0])
        caja = cajas[borde_de]
        w = caja[2] - caja[0]
        paso = min(w * 0.6 / max(1, len(orden) - 1), 40) if len(orden) > 1 else 0
        return (caja[0] + caja[2]) / 2 + (orden.index(k) - (len(orden) - 1) / 2) * paso

    salida = []
    carriles_usados = 0
    for k, a in enumerate(aristas):
        o, d = cajas[a["de"]], cajas[a["a"]]
        if k in atras:
            # Vuelve atrás: sale por la derecha, sube por un carril propio a la derecha de
            # todo lo que hay entre las dos filas y entra por la derecha del destino.
            f0, f1 = sorted((fila[a["a"]], fila[a["de"]]))
            entre = [cajas[i][2] for i in cajas if f0 <= fila[i] <= f1]
            carriles_usados += 1
            x_carril = max(entre) + carril * carriles_usados
            yo, yd = (o[1] + o[3]) / 2, (d[1] + d[3]) / 2
            capa = capas[fila[a["de"]]]
            if capa[-1] == a["de"]:
                # La última de su fila: a la derecha no tiene nada que atravesar.
                puntos = [(o[2], yo), (x_carril, yo), (x_carril, yd), (d[2], yd)]
            else:
                # Si no, sale por arriba y va por el pasillo entre filas, que no tiene cajas.
                sx = o[0] + (o[2] - o[0]) * 0.75
                y_pasillo = o[1] - hueco_y * 0.3 - 5 * (carriles_usados - 1)
                puntos = [(sx, o[1]), (sx, y_pasillo), (x_carril, y_pasillo), (x_carril, yd),
                          (d[2], yd)]
            ancho = max(ancho, x_carril + margen)
            salida.append({"i": k, "puntos": puntos, "texto": a["texto"], "vuelta": True})
            continue
        x0 = punto_en(a["de"], salen[a["de"]], k, lambda j: aristas[j]["a"])
        x1 = punto_en(a["a"], entran[a["a"]], k, lambda j: aristas[j]["de"])
        y0, y1 = o[3], d[1]
        medio = y0 + min(hueco_y / 2, (y1 - y0) / 2)
        puntos = [(x0, y0), (x0, medio), (x1, medio), (x1, y1)] if abs(x0 - x1) > 2 \
            else [(x0, y0), (x1, y1)]
        salida.append({"i": k, "puntos": puntos, "texto": a["texto"], "vuelta": False})
    return {"ancho": ancho, "alto": alto, "capas": capas,
            "nodos": {i: tuple(c) for i, c in cajas.items()}, "aristas": salida}


def maquetar_en(diagrama: dict, tamanos: dict, **kw) -> dict:
    """`maquetar`, pero en la dirección del diagrama. «derecha» (de izquierda a derecha, para
    tuberías y arquitecturas) es la misma maqueta traspuesta: se maqueta con los anchos y los
    altos cambiados y luego se cambian x por y en todo. Las flechas que vuelven atrás pasan
    así por debajo."""
    if diagrama.get("direccion") != "derecha":
        return maquetar(diagrama, tamanos, **kw)
    traspuestos = {i: (h, w) for i, (w, h) in tamanos.items()}
    m = maquetar(diagrama, traspuestos, **kw)
    return {"ancho": m["alto"], "alto": m["ancho"], "capas": m["capas"],
            "nodos": {i: (c[1], c[0], c[3], c[2]) for i, c in m["nodos"].items()},
            "aristas": [dict(a, puntos=[(y, x) for x, y in a["puntos"]]) for a in m["aristas"]]}


def arista_entre(maqueta: dict, aristas: list, de: str, a: str):
    """La flecha que va de `de` a `a`, si la hay: por ella viaja el punto del recorrido."""
    for x in maqueta["aristas"]:
        arista = aristas[x["i"]]
        if arista["de"] == de and arista["a"] == a:
            return x
    return None


def centro(caja) -> tuple:
    return ((caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2)


def orden_de_dibujo(maqueta: dict, aristas: list) -> list:
    """En qué orden aparece cada cosa: fila a fila, cada nodo y, tras él, las flechas que
    salen de su fila hacia abajo; las que vuelven atrás, al final, como quien cierra el
    bucle en la pizarra. [("nodo", id) | ("arista", i)]."""
    pasos, puestas = [], set()
    por_origen = {}
    for a in maqueta["aristas"]:
        if not a["vuelta"]:
            por_origen.setdefault(aristas[a["i"]]["de"], []).append(a["i"])
    for capa in maqueta["capas"]:
        for nid in capa:
            pasos.append(("nodo", nid))
        for nid in capa:
            for i in por_origen.get(nid, []):
                pasos.append(("arista", i))
                puestas.add(i)
    for a in maqueta["aristas"]:
        if a["i"] not in puestas:
            pasos.append(("arista", a["i"]))
    return pasos


def a_lo_largo(puntos: list, t: float) -> list:
    """El trozo de la polilínea que va de su principio hasta la fracción `t` (0-1) de su
    largo: es como se «dibuja» una flecha."""
    t = min(max(t, 0.0), 1.0)
    tramos = [((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
              for (x0, y0), (x1, y1) in zip(puntos, puntos[1:])]
    total = sum(tramos)
    if total == 0 or t >= 1:
        return list(puntos)
    falta, salida = t * total, [puntos[0]]
    for (p0, p1), largo in zip(zip(puntos, puntos[1:]), tramos):
        if falta >= largo:
            salida.append(p1)
            falta -= largo
            continue
        r = falta / largo if largo else 0
        salida.append((p0[0] + (p1[0] - p0[0]) * r, p0[1] + (p1[1] - p0[1]) * r))
        break
    return salida


def punto_medio(puntos: list) -> tuple:
    """El punto a mitad de camino de la polilínea, donde va su etiqueta."""
    trozo = a_lo_largo(puntos, 0.5)
    return trozo[-1]


def escala_para(ancho: float, alto: float, max_ancho: float, max_alto: float,
                minimo: float = 0.55) -> float:
    """Cuánto hay que encoger un dibujo para que quepa (1 = cabe tal cual)."""
    if ancho <= 0 or alto <= 0:
        return 1.0
    return max(minimo, min(1.0, max_ancho / ancho, max_alto / alto))
