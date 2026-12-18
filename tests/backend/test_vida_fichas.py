"""Las fichas del buscador de la vida (vida/fichas.py): quién o qué es cada nombre.

El caso que lo trajo (2026-12-18): «ITUR» escribía en un grupo vendiendo entradas y Jarvis
lo dio por el local de la fiesta. Un remitente es una persona; lo demás, lo que diga el
cerebro; y lo que no sale en ninguno no tiene ficha.
"""
import os
import sqlite3
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

from fichas import abrir_cerebro, candidatos, fichas  # noqa: E402
from indice import Indice  # noqa: E402


def _doc(id_, texto, quien="", fuente="whatsapp", titulo=""):
    return {"id": id_, "fuente": fuente, "fecha": "2026-12-15T20:00:00Z", "texto": texto,
            "quien": quien, "titulo": titulo}


def _cerebro(tmp_path, filas):
    ruta = str(tmp_path / "cerebro.db")
    con = sqlite3.connect(ruta)
    con.execute("create table entidades (id text, tipo text, nombre text, clave text)")
    con.executemany("insert into entidades values (?, ?, ?, ?)", filas)
    con.commit()
    con.close()
    return abrir_cerebro(ruta)


def test_candidatos_nombres_propios_sin_relleno():
    r = [{"titulo": "el grupo «Entradas»", "quien": "[otro: Itur]",
          "fragmento": "Martes 22 Gala Deusto en «Bombón», hola Vale"}]
    assert candidatos(r) == ["Itur", "Entradas", "Gala Deusto", "Bombón"]


def test_un_remitente_es_una_persona_y_el_cerebro_dice_el_resto(tmp_path):
    ix = Indice()
    ix.guardar([_doc("w1", "MARTES 22 GALA DEUSTO", quien="otro: Itur"),
                _doc("w2", "quedan entradas", quien="otro: Itur")])
    cer = _cerebro(tmp_path, [("a1", "lugar", "Bombón", "bombon"), ("a2", "lugar", "Bombón", "bombon"),
                              ("a1", "organizacion", "Deusto", "deusto"),
                              ("a3", "organizacion", "Deusto", "deusto")])
    res = [{"id": "w1", "quien": "[otro: Itur]", "fragmento": "Gala en Bombón con Deusto"}]
    f = {x["nombre"]: x for x in ix.leer(fichas, res, cer)}
    assert f["Itur"]["es"].startswith("persona") and f["Itur"]["veces"] == 2
    assert f["Bombón"]["es"] == "lugar" and f["Bombón"]["veces"] == 2
    assert f["Bombón"]["suele_salir_con"] == ["Deusto"]
    assert "Gala" not in f            # sin remitente ni cerebro: sin ficha, nada de adivinar


def test_sin_cerebro_solo_los_remitentes(tmp_path):
    ix = Indice()
    ix.guardar([_doc("w1", "hola", quien="otro: Ane")])
    res = [{"id": "w1", "quien": "[otro: Ane]", "fragmento": "en Bilbao"}]
    assert ix.leer(fichas, res, None) == [
        {"nombre": "Ane", "es": "persona (le escribe por WhatsApp)", "veces": 1}]
    assert abrir_cerebro(str(tmp_path / "no-existe.db")) is None
    assert abrir_cerebro("") is None


def test_tu_no_tiene_ficha():
    ix = Indice()
    ix.guardar([_doc("w1", "salimos", quien="TÚ")])
    assert ix.leer(fichas, [{"id": "w1", "quien": "TÚ", "fragmento": "salimos"}], None) == []


def test_un_remitente_de_correo_o_un_trozo_de_nombre_no_es_una_persona():
    ix = Indice()
    ix.guardar([_doc("c1", "matrícula", quien="Universidad de Deusto", fuente="correo"),
                _doc("w1", "hola", quien="otro: Ane Deusto")])
    res = [{"id": "c1", "quien": "Universidad de Deusto", "fragmento": "Deusto y Ane Deusto"}]
    assert [f["nombre"] for f in ix.leer(fichas, res, None)] == ["Ane Deusto"]
