"""Los diagramas que Jarvis dibuja en el escritorio (agent/diagrama_logica.py): el esquema
cerrado, la maqueta por capas y el orden en que se trazan.

Lo que llega lo decide un modelo que pudo leer una web: lo que no se entiende se tira, y
una flecha a un nodo que no existe no se dibuja.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "agent"))

import diagrama_logica as D  # noqa: E402


def _busqueda_binaria():
    return D.validar_diagrama({
        "titulo": "búsqueda binaria: partir el rango",
        "nodos": [
            {"id": "ini", "texto": "lo = 0, hi = n - 1", "forma": "inicio"},
            {"id": "cond", "texto": "¿lo <= hi?", "forma": "decision"},
            {"id": "mid", "texto": "mid = (lo + hi) // 2"},
            {"id": "vacio", "texto": "Rango vacío: -1", "forma": "fin", "tono": "mal"},
            {"id": "cmp", "texto": "Comparar nums[mid] con target", "forma": "decision"},
            {"id": "ok", "texto": "Devolver mid", "forma": "fin", "tono": "bien"},
            {"id": "izq", "texto": "hi = mid - 1"},
            {"id": "der", "texto": "lo = mid + 1"},
        ],
        "aristas": [
            {"de": "ini", "a": "cond"},
            {"de": "cond", "a": "mid", "texto": "sí"},
            {"de": "cond", "a": "vacio", "texto": "no"},
            {"de": "mid", "a": "cmp"},
            {"de": "cmp", "a": "ok", "texto": "igual"},
            {"de": "cmp", "a": "izq", "texto": "grande"},
            {"de": "cmp", "a": "der", "texto": "pequeño"},
            {"de": "izq", "a": "cond", "texto": "repetir"},
            {"de": "der", "a": "cond", "texto": "repetir"},
        ],
    })


def _tamanos(d, w=120, h=40):
    return {n["id"]: (w, h) for n in d["nodos"]}


class TestEsquema:
    def test_tira_lo_que_no_se_entiende(self):
        d = D.validar_diagrama({
            "titulo": "x" * 200,
            "nodos": [{"id": "a", "texto": "Uno", "forma": "cohete", "tono": "fucsia"},
                      {"id": "a", "texto": "Repetido"},
                      {"texto": "  sin   id  "},
                      {"id": "c"},                          # sin texto
                      "suelto", 42],
            "aristas": [{"de": "a", "a": "3"}, {"de": "a", "a": "nadie"}, {"de": "a", "a": "a"},
                        {"de": "a", "a": "3"}, "basura"],
        })
        assert len(d["titulo"]) == D.MAX_TITULO
        assert d["nodos"] == [
            {"id": "a", "texto": "Uno", "forma": "caja", "tono": "normal"},
            {"id": "3", "texto": "sin id", "forma": "caja", "tono": "normal"},
            {"id": "5", "texto": "suelto", "forma": "caja", "tono": "normal"},
        ]
        assert d["aristas"] == [{"de": "a", "a": "3", "texto": ""}]

    def test_sin_nodos_no_hay_diagrama(self):
        assert D.validar_diagrama({"nodos": []}) is None
        assert D.validar_diagrama("no") is None
        assert D.validar_diagrama({"nodos": [{"id": "x"}]}) is None

    def test_topes(self):
        d = D.validar_diagrama({"nodos": [{"id": str(i), "texto": "t" * 500} for i in range(50)],
                                "aristas": [{"de": "0", "a": str(i)} for i in range(1, 50)]})
        assert len(d["nodos"]) == D.MAX_NODOS
        assert len(d["nodos"][0]["texto"]) == D.MAX_TEXTO_NODO
        assert len(d["aristas"]) == D.MAX_NODOS - 1

    def test_segundos(self):
        assert D.segundos(None) == D.SEGUNDOS_POR_DEFECTO
        assert D.segundos("nan") == D.SEGUNDOS_POR_DEFECTO
        assert D.segundos(1) == 10
        assert D.segundos(10 ** 9) == D.SEGUNDOS_MAX


class TestMaqueta:
    def test_los_bucles_son_las_flechas_que_vuelven(self):
        d = _busqueda_binaria()
        atras = D.vueltas(d["nodos"], d["aristas"])
        assert {d["aristas"][k]["texto"] for k in atras} == {"repetir"}
        assert len(atras) == 2

    def test_filas_por_el_camino_mas_largo(self):
        d = _busqueda_binaria()
        fila = D.filas(d["nodos"], d["aristas"], D.vueltas(d["nodos"], d["aristas"]))
        assert fila["ini"] == 0 and fila["cond"] == 1 and fila["mid"] == 2
        assert fila["vacio"] == 2 and fila["cmp"] == 3
        assert fila["ok"] == fila["izq"] == fila["der"] == 4

    def test_nada_se_pisa_y_todo_cabe(self):
        d = _busqueda_binaria()
        m = D.maquetar(d, _tamanos(d))
        cajas = list(m["nodos"].values())
        for i, a in enumerate(cajas):
            assert a[0] >= 0 and a[1] >= 0 and a[2] <= m["ancho"] and a[3] <= m["alto"]
            for b in cajas[i + 1:]:
                assert not (a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3])

    def test_las_flechas_van_de_borde_a_borde(self):
        d = _busqueda_binaria()
        m = D.maquetar(d, _tamanos(d))
        for a in m["aristas"]:
            arista = d["aristas"][a["i"]]
            o, f = m["nodos"][arista["de"]], m["nodos"][arista["a"]]
            (x0, y0), (x1, y1) = a["puntos"][0], a["puntos"][-1]
            if a["vuelta"]:
                # Entra por la derecha del de arriba, por un carril a la derecha de todo lo
                # que hay entre medias. Sale por la derecha si es la última de su fila; si
                # no, por arriba, para no atravesar a su vecina.
                assert x1 == f[2]
                assert a["puntos"][-2][0] > max(o[2], f[2])
                if m["capas"][-1][-1] == arista["de"]:
                    assert x0 == o[2]
                else:
                    assert y0 == o[1] and o[0] <= x0 <= o[2]
                    assert a["puntos"][1][1] < o[1]
            else:
                assert y0 == o[3] and y1 == f[1]
                assert o[0] <= x0 <= o[2] and f[0] <= x1 <= f[2]

    def test_cada_vuelta_tiene_su_carril(self):
        d = _busqueda_binaria()
        m = D.maquetar(d, _tamanos(d))
        carriles = [a["puntos"][-2][0] for a in m["aristas"] if a["vuelta"]]
        assert len(set(carriles)) == len(carriles) == 2
        assert max(carriles) < m["ancho"]

    def test_un_hijo_unico_queda_bajo_su_padre(self):
        d = D.validar_diagrama({"nodos": [{"id": "a", "texto": "A"}, {"id": "b", "texto": "B"}],
                                "aristas": [{"de": "a", "a": "b"}]})
        m = D.maquetar(d, {"a": (200, 40), "b": (80, 40)})
        assert D.centro(m["nodos"]["a"])[0] == D.centro(m["nodos"]["b"])[0]
        assert len(m["aristas"][0]["puntos"]) == 2          # recta

    def test_sin_flechas_una_fila(self):
        d = D.validar_diagrama({"nodos": ["uno", "dos", "tres"]})
        m = D.maquetar(d, _tamanos(d))
        assert m["capas"] == [["1", "2", "3"]]
        assert m["aristas"] == []

    def test_un_ciclo_sin_entrada_no_se_cuelga(self):
        d = D.validar_diagrama({"nodos": ["a", "b", "c"],
                                "aristas": [{"de": "1", "a": "2"}, {"de": "2", "a": "3"},
                                            {"de": "3", "a": "1"}]})
        m = D.maquetar(d, _tamanos(d))
        assert sum(a["vuelta"] for a in m["aristas"]) == 1
        assert [len(c) for c in m["capas"]] == [1, 1, 1]

    def test_el_baricentro_deshace_un_cruce(self):
        # a→y y b→x, escritos al revés: al ordenar, y queda bajo a y x bajo b.
        d = D.validar_diagrama({"nodos": [{"id": "a", "texto": "a"}, {"id": "b", "texto": "b"},
                                          {"id": "x", "texto": "x"}, {"id": "y", "texto": "y"}],
                                "aristas": [{"de": "a", "a": "y"}, {"de": "b", "a": "x"}]})
        m = D.maquetar(d, _tamanos(d))
        assert m["capas"][1] == ["y", "x"]


class TestDibujo:
    def test_orden_fila_a_fila_y_los_bucles_al_final(self):
        d = _busqueda_binaria()
        m = D.maquetar(d, _tamanos(d))
        pasos = D.orden_de_dibujo(m, d["aristas"])
        assert pasos[0] == ("nodo", "ini")
        assert len(pasos) == len(d["nodos"]) + len(d["aristas"])
        vueltas = {a["i"] for a in m["aristas"] if a["vuelta"]}
        assert {c for _, c in pasos[-2:]} == vueltas
        # Ninguna flecha se dibuja antes que la caja de la que sale.
        vistos = set()
        for tipo, cual in pasos:
            if tipo == "nodo":
                vistos.add(cual)
            else:
                assert d["aristas"][cual]["de"] in vistos

    def test_una_flecha_se_dibuja_a_lo_largo(self):
        puntos = [(0, 0), (0, 10), (10, 10)]
        assert D.a_lo_largo(puntos, 0.25) == [(0, 0), (0.0, 5.0)]
        assert D.a_lo_largo(puntos, 0.75) == [(0, 0), (0, 10), (5.0, 10.0)]
        assert D.a_lo_largo(puntos, 1) == puntos
        assert D.punto_medio(puntos) == (0, 10)

    def test_escala_para_que_quepa(self):
        assert D.escala_para(100, 100, 200, 200) == 1
        assert D.escala_para(400, 100, 200, 200) == 0.55
        assert D.escala_para(250, 100, 200, 200) == 0.8
