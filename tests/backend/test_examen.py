"""El examen de la búsqueda (vida/examen.py): preguntas fijas, nota que solo depende del índice."""
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))
sys.path.insert(0, os.path.dirname(__file__))

import cerebro  # noqa: E402
import examen  # noqa: E402
from test_cerebro import _indice  # noqa: E402

CONSULTAS = {"Roadmap para las prácticas en Microsoft.": "practicas microsoft",
             "Currículum de Mikel.": "curriculum",
             "Examen parcial de Machine Learning en Deusto.": "examen machine learning",
             "Apuntes de Machine Learning de Deusto.": "apuntes ml"}


class Qwen:
    def __init__(self):
        self.vistos = []

    def __call__(self, mensajes, max_tokens=0):
        texto = mensajes[-1]["content"]
        self.vistos.append(texto)
        if mensajes[0]["content"] == examen.PREGUNTAR:
            resumen = texto.split("Resumen: ", 1)[1]
            return f"PREGUNTA {resumen}"
        return "«" + CONSULTAS[texto.replace("PREGUNTA ", "")] + "»"


def test_la_pregunta_no_ve_los_sinonimos_ni_los_temas():
    assert examen._sin_ayudas("CV de Mikel. Se busca como: currículum. Temas: cv.") == "CV de Mikel."
    assert examen._sin_ayudas("Roadmap. Temas: prácticas.") == "Roadmap."


def test_nota_y_que_solo_se_pregunta_una_vez(tmp_path):
    vida = _indice()
    docs = cerebro.documentos(vida)
    q = Qwen()
    nota = examen.pasar(vida, docs, str(tmp_path), q)
    assert nota["n"] == 5 and len(q.vistos) == 10
    assert not any("Temas:" in v for v in q.vistos)
    # «curriculum» no está en «CV Mikel.docx» (su resumen dice «Currículum», que sí casa).
    assert nota["a10"] == 1.0 and 0 < nota["mrr"] <= 1
    assert json.loads((tmp_path / "examen.json").read_text(encoding="utf-8"))["n"] == 5
    q.vistos.clear()
    otra = examen.pasar(vida, docs, str(tmp_path), q)
    assert q.vistos == [] and otra["n"] == 5            # la segunda noche solo busca


def test_lo_que_no_encuentra_es_una_fallada(tmp_path):
    vida = _indice()
    docs = cerebro.documentos(vida)
    ex = examen.Examen(str(tmp_path / "examen.db"))
    ex.db.execute("insert into preguntas values ('od:2', 'Examen ML.pdf', '¿y mi nota?', "
                  "'calificaciones', datetime('now'))")
    ex.db.commit()
    nota = ex.corregir(examen.indice_de_solo_lectura(vida), {d["id"] for d in docs})
    assert nota["n"] == 1 and nota["a10"] == 0 and nota["falladas"][0]["consulta"] == "calificaciones"


def test_toca_de_madrugada_y_no_dos_veces(tmp_path):
    noche = datetime(2026, 12, 7, 2, 0, tzinfo=timezone.utc)       # las 3 en Madrid
    dia = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    assert examen.toca(str(tmp_path), noche) and not examen.toca(str(tmp_path), dia)
    (tmp_path / "examen.json").write_text(json.dumps({"fecha": "2026-12-07T01:30:00+00:00"}),
                                          encoding="utf-8")
    assert not examen.toca(str(tmp_path), noche)
