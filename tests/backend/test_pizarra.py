"""Las pizarras de Jarvis en el escritorio (agent/pizarra_logica.py, y el recorrido y la
dirección de agent/diagrama_logica.py): lo que se acepta de cada una y cómo avanza una
explicación paso a paso.

Lo que llega lo decide un modelo que pudo leer una web: el código de una traza se enseña y
nunca se ejecuta, y lo que no se entiende se tira.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "agent"))

import diagrama_logica as D  # noqa: E402
import pizarra_logica as P  # noqa: E402


class TestReproductor:
    def test_sin_voz_avanza_al_ritmo_de_la_nota(self):
        r = P.Reproductor(["corta", "x" * 100])
        assert r.i == -1 and not r.acabado
        assert r.ir(0, 0.0)
        r.dicho(0.0)
        assert not r.toca_seguir(1.0)
        assert r.toca_seguir(P.duracion_paso("corta"))
        assert r.siguiente(3.0) and r.i == 1
        assert r.acabado
        assert not r.toca_seguir(100.0)          # al acabar se queda en el último

    def test_con_voz_espera_a_que_lo_diga(self):
        r = P.Reproductor(["uno", "dos"], narrar=True)
        r.ir(0, 0.0)
        assert not r.toca_seguir(30.0)           # la voz aún no ha acabado
        r.dicho(10.0)
        assert not r.toca_seguir(10.5)           # el respiro
        assert r.toca_seguir(10.0 + P.Reproductor.RESPIRO_S)

    def test_a_mano_pausa_y_no_se_sale(self):
        r = P.Reproductor(["a", "b", "c"])
        r.ir(0, 0.0)
        assert not r.a_mano(-1, 1.0)             # no hay paso -1
        assert r.pausado
        assert r.a_mano(1, 2.0) and r.i == 1
        r.dicho(2.0)
        assert not r.toca_seguir(50.0)           # en pausa no avanza solo

    def test_reanudar_tras_acabar_vuelve_al_principio(self):
        r = P.Reproductor(["a", "b"])
        r.ir(1, 0.0)
        assert r.acabado
        assert r.alternar(5.0) and r.i == 0 and not r.pausado
        assert not r.alternar(6.0) and r.pausado
        assert not r.alternar(7.0) and not r.pausado and r.i == 0

    def test_duracion_acotada(self):
        assert P.duracion_paso("") == 2.2
        assert P.duracion_paso("x" * 1000) == 7.0


class TestTraza:
    CODIGO = "\n\ndef suma(xs):\n\ttotal = 0\n    for x in xs:\n        total += x\n    return total\n"

    def test_limpia_el_codigo_y_tira_pasos_imposibles(self):
        t = P.validar_traza({"titulo": "suma", "codigo": self.CODIGO, "pasos": [
            {"linea": 2, "variables": {"total": 0}, "nota": "empieza en cero"},
            {"linea": 99, "nota": "no existe"},
            {"linea": "3", "variables": {"x": 2, "xs": [2, 4, 6]}},
            {"linea": 0}, "basura",
        ]})
        assert t["lineas"][0] == "def suma(xs):"           # sin las vacías del principio
        assert t["lineas"][1] == "    total = 0"           # tabuladores a espacios
        assert [p["linea"] for p in t["pasos"]] == [2, 3]
        assert t["pasos"][1]["variables"] == {"x": "2", "xs": "[2, 4, 6]"}

    def test_sin_codigo_o_sin_pasos_no_hay_traza(self):
        assert P.validar_traza({"codigo": "  \n ", "pasos": [{"linea": 1}]}) is None
        assert P.validar_traza({"codigo": "x = 1", "pasos": []}) is None
        assert P.validar_traza("no") is None

    def test_topes(self):
        t = P.validar_traza({"codigo": "\n".join("y" * 500 for _ in range(200)),
                             "pasos": [{"linea": 1, "variables": {f"v{i}": i for i in range(30)}}] * 90})
        assert len(t["lineas"]) == P.MAX_LINEAS_CODIGO
        assert len(t["lineas"][0]) == P.MAX_ANCHO_LINEA
        assert len(t["pasos"]) == P.MAX_PASOS
        assert len(t["pasos"][0]["variables"]) == P.MAX_VARIABLES

    def test_las_variables_se_acumulan_y_se_ven_las_que_cambian(self):
        pasos = [{"variables": {"lo": "0", "hi": "4"}}, {"variables": {"mid": "2"}},
                 {"variables": {"lo": "3", "mid": "2"}}]
        assert P.variables_en(pasos, 2) == {"lo": "3", "hi": "4", "mid": "2"}
        assert P.cambiadas(pasos, 0) == {"lo", "hi"}
        assert P.cambiadas(pasos, 2) == {"lo"}               # mid repite valor: no cambia


class TestTabla:
    def test_columnas_filas_y_ganadora(self):
        t = P.validar_tabla({"titulo": "bases de datos", "columnas": ["SQLite", "Postgres", ""],
                             "filas": [{"nombre": "Servidor", "valores": ["no", "sí", "extra"]},
                                       {"nombre": "Coste", "valores": ["0 €"]},
                                       {"nombre": "", "valores": []}, "basura"],
                             "ganadora": "Postgres", "nota": "Para un proyecto pequeño, SQLite."})
        assert t["columnas"] == ["SQLite", "Postgres"]
        assert t["filas"][0]["valores"] == ["no", "sí"]          # recortadas a las columnas
        assert t["filas"][1]["valores"] == ["0 €", ""]           # y rellenas
        assert len(t["filas"]) == 2
        assert t["ganadora"] == 1

    def test_ganadora_fuera_de_rango_o_rara(self):
        base = {"columnas": ["a", "b"], "filas": [{"nombre": "x", "valores": ["1", "2"]}]}
        assert P.validar_tabla(dict(base, ganadora=7))["ganadora"] is None
        assert P.validar_tabla(dict(base, ganadora=True))["ganadora"] is None
        assert P.validar_tabla(dict(base, ganadora="c"))["ganadora"] is None
        assert P.validar_tabla(dict(base, ganadora=0))["ganadora"] == 0

    def test_si_y_no_son_iconos(self):
        assert P.tipo_celda("Sí") == "si" and P.tipo_celda("✓") == "si"
        assert P.tipo_celda("no") == "no" and P.tipo_celda(" ✗ ") == "no"
        assert P.tipo_celda("a veces") == "texto" and P.tipo_celda("-") == "texto"

    def test_sin_columnas_o_filas_no_hay_tabla(self):
        assert P.validar_tabla({"columnas": [], "filas": [{"nombre": "x"}]}) is None
        assert P.validar_tabla({"columnas": ["a"], "filas": []}) is None


class TestLineaTiempo:
    def test_hitos(self):
        l = P.validar_linea_tiempo({"titulo": "apolo", "hitos": [
            {"fecha": "1961", "texto": "Kennedy: a la Luna"}, {"fecha": "1969"},
            {"fecha": "1969", "texto": "Apolo 11", "tono": "bien"}, "basura"]})
        assert [h["fecha"] for h in l["hitos"]] == ["1961", "1969"]
        assert l["hitos"][1]["tono"] == "bien" and l["hitos"][0]["tono"] == "normal"
        assert P.validar_linea_tiempo({"hitos": []}) is None

    def test_reparto_sin_pisarse_en_la_misma_fila(self):
        xs = P.reparto_hitos(5, 160, 14, 24)
        # Arriba y abajo se alternan: los de la misma fila (de dos en dos) no se pisan.
        assert all(b - a >= 160 for a, b in zip(xs, xs[2:]))
        assert xs[0] == 24 + 80


class TestDiagramaRecorridoYDireccion:
    def _d(self, **extra):
        return D.validar_diagrama(dict({
            "nodos": [{"id": "a", "texto": "A"}, {"id": "b", "texto": "B"}, {"id": "c", "texto": "C"}],
            "aristas": [{"de": "a", "a": "b"}, {"de": "b", "a": "c"}, {"de": "c", "a": "b"}]}, **extra))

    def test_recorrido_solo_por_nodos_que_existen(self):
        d = self._d(recorrido=[{"nodo": "a", "nota": "empieza"}, "b", {"nodo": "zz"}, 3,
                               {"nodo": "c", "nota": "x" * 500}, {"nodo": "b"}])
        assert [p["nodo"] for p in d["recorrido"]] == ["a", "b", "c", "b"]
        assert len(d["recorrido"][2]["nota"]) == D.MAX_NOTA
        assert self._d()["recorrido"] == []

    def test_direccion(self):
        assert self._d()["direccion"] == "abajo"
        assert self._d(direccion="derecha")["direccion"] == "derecha"
        assert self._d(direccion="diagonal")["direccion"] == "abajo"

    def test_en_horizontal_las_filas_son_columnas(self):
        d = self._d(direccion="derecha")
        tam = {n["id"]: (120, 40) for n in d["nodos"]}
        m = D.maquetar_en(d, tam)
        a, b, c = m["nodos"]["a"], m["nodos"]["b"], m["nodos"]["c"]
        assert a[2] < b[0] < b[2] < c[0]                     # de izquierda a derecha
        assert a[2] - a[0] == 120 and a[3] - a[1] == 40       # cada caja con su tamaño
        ida = next(x for x in m["aristas"] if not x["vuelta"] and d["aristas"][x["i"]]["de"] == "a")
        assert ida["puntos"][0][0] == a[2] and ida["puntos"][-1][0] == b[0]
        assert m["ancho"] > m["alto"]

    def test_la_flecha_entre_dos_cajas(self):
        d = self._d()
        m = D.maquetar_en(d, {n["id"]: (100, 40) for n in d["nodos"]})
        assert d["aristas"][D.arista_entre(m, d["aristas"], "b", "c")["i"]] == {"de": "b", "a": "c", "texto": ""}
        assert D.arista_entre(m, d["aristas"], "a", "c") is None


def test_validar_dos_veces_da_lo_mismo():
    """`pc_mcp` valida y el reactor vuelve a validar lo que le llega: lo limpio tiene que
    seguir siendo válido (la traza llegó a cerrarse sola por guardar `lineas` y no `codigo`)."""
    casos = [
        (P.validar_traza, {"codigo": "x = 1\ny = 2", "pasos": [{"linea": 2, "variables": {"y": 2}}]}),
        (P.validar_tabla, {"columnas": ["a", "b"], "filas": [{"nombre": "x", "valores": ["sí", "2"]}],
                           "ganadora": "b", "nota": "n"}),
        (P.validar_linea_tiempo, {"hitos": [{"fecha": "1", "texto": "t", "tono": "mal"}]}),
        (D.validar_diagrama, {"nodos": ["a", "b"], "aristas": [{"de": "1", "a": "2"}],
                              "recorrido": ["1", "2"], "direccion": "derecha"}),
    ]
    for validar, crudo in casos:
        una = validar(crudo)
        assert una is not None and validar(una) == una, validar.__name__
