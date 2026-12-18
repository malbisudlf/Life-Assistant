"""La búsqueda por significado del buscador de la vida (vida/vectores.py y su enganche en
vida/indice.py), sin modelo: los vectores se fabrican a mano.

Lo que se protege: que el int8 no pierda lo que separa un documento de otro, que la matriz
no confunda ids al quitar, que la mezcla con las palabras suba lo que está en las dos
listas, que algo que solo se parece por significado entre (y lo diga), que lo que cambia de
texto pierda su vector y que lo borrado se vaya también de la matriz.
"""
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

import vectores  # noqa: E402
from indice import Indice  # noqa: E402
from vectores import DIM, Matriz, cuantizar, descuantizar, fusionar, huella, texto_para_vector  # noqa: E402


def _e(i, ruido=0.0, semilla=0):
    v = np.zeros(DIM, dtype=np.float32)
    v[i] = 1.0
    if ruido:
        v += np.random.default_rng(semilla).normal(0, ruido, DIM).astype(np.float32)
    return v


class TestCuantizar:
    def test_ida_y_vuelta(self):
        v = np.random.default_rng(1).normal(size=DIM)
        v /= np.linalg.norm(v)
        assert np.max(np.abs(descuantizar(cuantizar(v)) - v)) < 0.01

    def test_lo_malo_no_entra(self):
        with pytest.raises(ValueError):
            cuantizar([1.0] * 10)
        with pytest.raises(ValueError):
            cuantizar([0.0] * DIM)
        with pytest.raises(ValueError):
            descuantizar(b"x" * 10)


class TestMatriz:
    def test_poner_reescribir_y_buscar(self):
        m = Matriz()
        for i in range(3):
            m.poner(f"e{i}", cuantizar(_e(i)))
        m.poner("e1", cuantizar(_e(1)))
        assert len(m) == 3 and "e1" in m
        assert m.buscar(_e(1, 0.01), k=2)[0][0] == "e1"

    def test_quitar_del_medio_no_confunde_ids(self):
        m = Matriz()
        for i in range(5):
            m.poner(f"e{i}", cuantizar(_e(i)))
        assert m.quitar(["e1", "nada"]) == 1
        assert "e1" not in m and len(m) == 4
        for i in (0, 2, 3, 4):
            assert m.buscar(_e(i), k=1)[0][0] == f"e{i}"

    def test_permitidos_filtra(self):
        m = Matriz()
        for i in range(3):
            m.poner(f"e{i}", cuantizar(_e(i)))
        assert [i for i, _ in m.buscar(_e(1), k=3, permitidos={"e0", "e2"})] != []
        assert "e1" not in [i for i, _ in m.buscar(_e(1), k=3, permitidos={"e0", "e2"})]

    def test_crece_mas_alla_del_bloque(self):
        m = Matriz()
        rng = np.random.default_rng(7)
        guardados = rng.normal(size=(1500, DIM))
        for k, v in enumerate(guardados):
            m.poner(f"d{k}", cuantizar(v))
        assert len(m) == 1500
        assert m.buscar(guardados[1234], k=5)[0][0] == "d1234"

    def test_vacia_y_consulta_nula(self):
        assert Matriz().buscar(_e(0)) == []
        m = Matriz()
        m.poner("a", cuantizar(_e(0)))
        assert m.buscar(np.zeros(DIM)) == []


class TestFusionar:
    def test_lo_que_esta_en_las_dos_sube(self):
        assert fusionar([["a", "b", "c"], ["x", "c", "y"]], limite=3)[0] == "c"

    def test_empates_estables_repetidos_y_limite(self):
        assert fusionar([["a", "b"], ["c", "d"]], limite=4) == ["a", "c", "b", "d"]
        assert fusionar([["a", "a", "b"]]) == ["a", "b"]
        assert len(fusionar([list("abcdefghijkl")], limite=5)) == 5


class TestTexto:
    def test_titulo_quien_resumen_y_recorte(self):
        t = texto_para_vector({"titulo": "Familia", "quien": "TÚ", "texto": "el 22   salimos\n\nResumen: fiesta"})
        assert t == "Familia. TÚ: el 22 salimos Resumen: fiesta"
        assert texto_para_vector({"texto": "x" * 5000}) == "x" * 2000
        assert texto_para_vector({}) == ""

    def test_huella(self):
        assert huella("hola") == huella("hola") and len(huella("hola")) == 16


def _doc(id_, texto, fuente="whatsapp", fecha="2026-12-15T20:00:00Z"):
    return {"id": id_, "fuente": fuente, "fecha": fecha, "texto": texto}


class TestEnElIndice:
    def _vectorizar(self, ix, vec):
        pend = ix.pendientes_vector(100)
        return ix.poner_vectores([(i, h, vec[i]) for i, h, _ in pend])

    def test_lo_que_solo_se_parece_por_significado_entra(self):
        ix = Indice()
        ix.guardar([_doc("fiesta", "el martes salimos al ITUR"), _doc("otro", "compra pan"),
                    _doc("palabra", "la fiesta de la uni fue genial")])
        assert self._vectorizar(ix, {"fiesta": _e(1), "otro": _e(2), "palabra": _e(3)}) == 3
        assert ix.pendientes_vector() == []
        r = ix.buscar("fiesta", vector=_e(1, 0.01))
        ids = [x["id"] for x in r["resultados"]]
        assert set(ids) == {"fiesta", "palabra"} and r["modo"] == "todas+significado"
        assert "otro" not in ids          # lejos por significado y sin la palabra: fuera

    def test_sin_vector_es_como_siempre(self):
        ix = Indice()
        ix.guardar([_doc("a", "fiesta"), _doc("b", "otra cosa")])
        r = ix.buscar("fiesta")
        assert [x["id"] for x in r["resultados"]] == ["a"] and r["modo"] == "todas"

    def test_los_filtros_valen_tambien_por_significado(self):
        ix = Indice()
        ix.guardar([_doc("w", "salimos el martes"), _doc("c", "salimos el martes", fuente="correo")])
        self._vectorizar(ix, {"w": _e(1), "c": _e(1)})
        ids = [x["id"] for x in ix.buscar("nada parecido", fuentes=["correo"], vector=_e(1))["resultados"]]
        assert ids == ["c"]

    def test_cambiar_el_texto_le_quita_el_vector(self):
        ix = Indice()
        ix.guardar([_doc("a", "uno")])
        self._vectorizar(ix, {"a": _e(1)})
        ix.guardar([_doc("a", "uno")])                     # igual: lo conserva
        assert ix.n_vectores() == 1 and ix.pendientes_vector() == []
        ix.guardar([_doc("a", "dos")])                     # otro texto: a recalcular
        assert ix.n_vectores() == 0 and [p[0] for p in ix.pendientes_vector()] == ["a"]

    def test_un_lote_con_y_sin_vector_se_guarda(self):
        # El fallo del 2026-12-18: si solo una parte del lote tenía vector, las marcas
        # salían del lote entero y sqlite rechazaba el /indexar con un 500.
        ix = Indice()
        ix.guardar([_doc("a", "uno"), _doc("b", "dos")])
        self._vectorizar(ix, {"a": _e(1), "b": _e(2)})
        r = ix.guardar([_doc("a", "uno cambiado"), _doc("b", "dos"), _doc("c", "nuevo")])
        assert r["guardados"] == 3
        assert ix.n_vectores() == 1 and sorted(p[0] for p in ix.pendientes_vector()) == ["a", "c"]

    def test_un_vector_de_un_texto_viejo_no_se_guarda(self):
        ix = Indice()
        ix.guardar([_doc("a", "uno")])
        (id_, h, _), = ix.pendientes_vector()
        ix.guardar([_doc("a", "dos")])
        assert ix.poner_vectores([(id_, h, _e(1))]) == 0

    def test_lo_olvidado_se_va_de_la_matriz(self):
        ix = Indice()
        ix.guardar([_doc("a", "uno"), _doc("b", "dos")])
        self._vectorizar(ix, {"a": _e(1), "b": _e(2)})
        ix.olvidar(ids=["a"])
        assert ix.n_vectores() == 1 and "a" not in ix.matriz

    def test_la_matriz_se_carga_al_abrir(self, tmp_path):
        ruta = str(tmp_path / "v.db")
        ix = Indice(ruta)
        ix.guardar([_doc("a", "uno")])
        self._vectorizar(ix, {"a": _e(1)})
        assert Indice(ruta).n_vectores() == 1

    def test_sin_numpy_no_hay_vectores(self, monkeypatch):
        import indice
        monkeypatch.setattr(indice, "vectores", None)
        ix = Indice()
        ix.guardar([_doc("a", "fiesta")])
        assert ix.pendientes_vector() == [] and ix.n_vectores() == 0
        assert ix.buscar("fiesta", vector=_e(1))["modo"] == "todas"
        assert vectores is not None


# ── El servidor: el trabajador de fondo y la búsqueda con el modelo ──────────
import asyncio  # noqa: E402
import importlib.util  # noqa: E402

aiohttp = pytest.importorskip("aiohttp")
from aiohttp import web  # noqa: E402
from aiohttp.test_utils import TestClient, TestServer  # noqa: E402


def _servidor(monkeypatch, url):
    ruta = os.path.join(os.path.dirname(__file__), "..", "..", "vida", "servidor.py")
    spec = importlib.util.spec_from_file_location("vida_servidor_prueba", ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    monkeypatch.setattr(mod, "SIGNIFICADO_URL", url)
    monkeypatch.setattr(mod, "TOKEN", "")
    monkeypatch.setattr(mod, "SIGNIFICADO_PAUSA_S", 0.0)
    return mod


def _modelo_falso(llamadas, caido=False):
    """Un llama-server de mentira: el vector de un texto es e_1 si habla de salir, e_2 si no."""
    async def embeddings(request):
        datos = await request.json()
        llamadas.append(list(datos["input"]))
        if caido:
            return web.json_response({}, status=503)
        return web.json_response({"data": [
            {"index": k, "embedding": _e(1 if ("salimos" in t or "dónde salgo" in t) else 2).tolist()}
            for k, t in enumerate(datos["input"])]})
    app = web.Application()
    app.router.add_post("/v1/embeddings", embeddings)
    return app


class TestServidor:
    def test_el_trabajador_vectoriza_y_la_busqueda_usa_el_significado(self, monkeypatch):
        async def prueba():
            llamadas = []
            modelo = TestServer(_modelo_falso(llamadas))
            await modelo.start_server()
            mod = _servidor(monkeypatch, str(modelo.make_url("")).rstrip("/"))
            ix = Indice()
            ix.guardar([_doc("itur", "el martes salimos al ITUR"), _doc("pan", "compra pan")])
            cliente = TestClient(TestServer(mod.crear_app(ix)))
            await cliente.start_server()
            for _ in range(50):
                if ix.n_vectores() == 2:
                    break
                await asyncio.sleep(0.05)
            assert ix.n_vectores() == 2
            r = await (await cliente.post("/buscar", json={"consulta": "¿a dónde salgo el 22?"})).json()
            assert [x["id"] for x in r["resultados"]] == ["itur"] and "significado" in r["modo"]
            salud = await (await cliente.get("/salud")).json()
            assert salud["vectores"] == 2
            await cliente.close()
            await modelo.close()
        asyncio.run(prueba())

    def test_con_el_modelo_caido_se_busca_por_palabras(self, monkeypatch):
        async def prueba():
            modelo = TestServer(_modelo_falso([], caido=True))
            await modelo.start_server()
            mod = _servidor(monkeypatch, str(modelo.make_url("")).rstrip("/"))
            ix = Indice()
            ix.guardar([_doc("pan", "compra pan")])
            cliente = TestClient(TestServer(mod.crear_app(ix)))
            await cliente.start_server()
            r = await (await cliente.post("/buscar", json={"consulta": "pan"})).json()
            assert [x["id"] for x in r["resultados"]] == ["pan"] and r["modo"] == "todas"
            await cliente.close()
            await modelo.close()
        asyncio.run(prueba())

    def test_sin_url_no_hay_trabajador(self, monkeypatch):
        async def prueba():
            mod = _servidor(monkeypatch, "")
            cliente = TestClient(TestServer(mod.crear_app(Indice())))
            await cliente.start_server()
            assert cliente.server.app.get("trabajador") is None
            await cliente.close()
        asyncio.run(prueba())
