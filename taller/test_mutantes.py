"""Los mutantes, la criba y las defensas de la mejora de instrucciones."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent.parent / "backend"))
import instrucciones  # noqa: E402
import jacobo  # noqa: E402
import mutantes  # noqa: E402
import taller  # noqa: E402

FUNCION = '''def tramo(n, tope=10):
    """Docstring que no se toca."""
    if n < 0 or n > tope:
        return "fuera"
    return "dentro"
'''


def _ejecutar(codigo, n):
    espacio = {}
    exec(codigo, espacio)
    return espacio["tramo"](n)


def test_cada_mutante_cambia_algo_y_compila():
    lista = mutantes.generar(FUNCION)
    assert len(lista) >= 5
    assert len({m["codigo"] for m in lista}) == len(lista)
    originales = [_ejecutar(FUNCION, n) for n in (-1, 0, 5, 10, 11)]
    assert any([_ejecutar(m["codigo"], n) for n in (-1, 0, 5, 10, 11)] != originales for m in lista)
    assert all("Docstring" not in m["antes"] and m["antes"] != m["despues"] for m in lista)


def test_el_tope_reparte_y_es_estable():
    assert mutantes.generar(FUNCION, 3) == mutantes.generar(FUNCION, 3)
    assert len(mutantes.generar(FUNCION, 3)) == 3


def test_sustituir_solo_toca_esa_funcion():
    modulo = "X = 1\n\n\ndef tramo(n):\n    return n\n\n\ndef otra():\n    return X\n"
    nuevo = mutantes.sustituir(modulo, "tramo", "def tramo(n):\n    return None")
    assert "return None" in nuevo and "def otra():\n    return X" in nuevo and nuevo.startswith("X = 1")


def test_el_modulo_vuelve_a_su_sitio_aunque_reviente(tmp_path, monkeypatch):
    (tmp_path / "backend").mkdir()
    ruta = tmp_path / "backend" / "m.py"
    ruta.write_text(FUNCION, encoding="utf-8")
    antes = ruta.read_bytes()
    monkeypatch.setattr(taller, "REPO", tmp_path)
    monkeypatch.setattr(taller, "MUTANTES_PAUSA", 0)
    trabajo = taller.Mutantes(None, None)

    def reventar(ficheros):
        raise KeyboardInterrupt

    monkeypatch.setattr(trabajo, "_pasan", reventar)
    try:
        trabajo._vivos({"modulo": "m", "nombre": "tramo"}, mutantes.generar(FUNCION), ["t.py"])
    except KeyboardInterrupt:
        pass
    assert ruta.read_bytes() == antes


def test_copiar_la_peticion_se_nota():
    peticiones = ["¿Qué tengo mañana en el calendario?"]
    assert instrucciones.copia_el_examen("Úsala si dice «qué tengo mañana en el calendario».", peticiones)
    assert not instrucciones.copia_el_examen("Citas y clases de un día concreto.", peticiones)


def _r(ok, *pedidas):
    return {"acierto": ok, "pedidas": list(pedidas)}


def test_las_reservadas_no_se_atacan_ni_se_miran():
    ids = [f"c{i}" for i in range(60)]
    casos = [{"id": i, "peticion": i, "espera": ["agenda"]} for i in ids]
    base = {i: _r(False) for i in ids}
    caso, herramienta = instrucciones.fallo_a_atacar(casos, base, {})
    assert herramienta == "agenda" and not instrucciones.reservada(caso["id"])
    assert not any(instrucciones.reservada(i) for i in instrucciones.afectados(casos, "agenda", base))
    assert 8 < sum(map(instrucciones.reservada, ids)) < 35


def test_un_lote_que_empeora_lo_reservado_no_vale():
    reservado = next(f"c{i}" for i in range(99) if instrucciones.reservada(f"c{i}"))
    libres = [f"c{i}" for i in range(99) if not instrucciones.reservada(f"c{i}")][:2]
    base = {reservado: _r(True), libres[0]: _r(False), libres[1]: _r(False)}
    trampa = {reservado: _r(False), libres[0]: _r(True), libres[1]: _r(True)}
    assert instrucciones.balance(base, trampa) == (2, 1)
    assert not instrucciones.vale_el_lote(base, trampa)
    assert instrucciones.vale_el_lote(base, {**trampa, reservado: _r(True)})


def test_los_ajustes_solo_cambian_la_descripcion(tmp_path):
    esquema = [{"type": "function", "function": {"name": "agenda", "description": "vieja",
                                                 "parameters": {"a": 1}}}]
    ruta = tmp_path / "a.json"
    ruta.write_text(json.dumps({"descripciones": {"agenda": "nueva", "no_existe": "x"}}), encoding="utf-8")
    (h,) = jacobo.aplicar_ajustes(esquema, str(ruta))
    assert h["function"] == {"name": "agenda", "description": "nueva", "parameters": {"a": 1}}
    assert esquema[0]["function"]["description"] == "vieja"
    assert jacobo.aplicar_ajustes(esquema, str(tmp_path / "no-hay.json")) == esquema


class _T:
    def __init__(self, nombre, hay=True):
        self.nombre, self.hay = nombre, hay

    def hay_trabajo(self):
        return self.hay


def test_los_de_turno_se_reparten_y_no_los_tapa_lo_preferente():
    preferentes, turnos = [_T("commits")], [_T("mutantes"), _T("instrucciones"), _T("mejora", False)]
    seguidas, siguiente, orden = 0, 0, []
    for _ in range(21):
        t, seguidas, siguiente = taller.elegir(preferentes, turnos, seguidas, siguiente)
        orden.append(t.nombre)
    assert orden.count("commits") == 18
    assert [o for o in orden if o != "commits"] == ["mutantes", "instrucciones", "mutantes"]
    preferentes[0].hay = False
    t, *_ = taller.elegir(preferentes, turnos, 0, 1)
    assert t.nombre == "instrucciones"
