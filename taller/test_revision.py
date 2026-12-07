"""Tests para taller/revision.py."""

import pytest

from revision import (
    recortar_diff,
    mensajes_revision,
    leer_revision,
    graves,
)


# ─── recortar_diff ────────────────────────────────────────────────────────────

def test_recortar_diff_cabe():
    diff = "diff --git a/foo.py b/foo.py\n+print('hola')\n"
    resultado, recortado = recortar_diff(diff, maximo=60000)
    assert resultado == diff
    assert recortado is False


def test_recortar_diff_quita_package_lock():
    diff = (
        "diff --git a/package-lock.json b/package-lock.json\n"
        "+{\n"
        "+  \"version\": \"1\"\n"
        "+}\n"
        "diff --git a/app.py b/app.py\n"
        "+import os\n"
    )
    resultado, recortado = recortar_diff(diff, maximo=60000)
    assert "package-lock.json" not in resultado
    assert "app.py" in resultado
    assert recortado is True


def test_recortar_diff_corta():
    # Crear un diff largo que supere el máximo.
    linea = "diff --git a/x.py b/x.py\n+print('a')\n"
    diff = linea * 1000  # ~20000 chars
    resultado, recortado = recortar_diff(diff, maximo=500)
    assert recortado is True
    assert len(resultado) <= 500 + len("\n[… diff recortado]\n")
    assert "[… diff recortado]" in resultado


def test_recortar_diff_quita_dist():
    diff = (
        "diff --git a/dist/bundle.js b/dist/bundle.js\n"
        "+var x=1;\n"
        "diff --git a/src/main.py b/src/main.py\n"
        "+print('hola')\n"
    )
    resultado, recortado = recortar_diff(diff, maximo=60000)
    assert "dist/bundle.js" not in resultado
    assert "src/main.py" in resultado
    assert recortado is True


def test_recortar_diff_quita_node_modules():
    diff = (
        "diff --git a/node_modules/foo/index.js b/node_modules/foo/index.js\n"
        "+module.exports={};\n"
        "diff --git a/app.py b/app.py\n"
        "+print('hola')\n"
    )
    resultado, recortado = recortar_diff(diff, maximo=60000)
    assert "node_modules" not in resultado
    assert "app.py" in resultado
    assert recortado is True


def test_recortar_diff_vacio():
    resultado, recortado = recortar_diff("", maximo=60000)
    assert resultado == ""
    assert recortado is False


# ─── mensajes_revision ────────────────────────────────────────────────────────

def test_mensajes_revision_formato():
    repo = "mi/repo"
    sha = "abcdef1234567890"
    titulo = "Añade función"
    diff = "+print('hola')\n"
    mensajes = mensajes_revision(repo, sha, titulo, diff)
    assert len(mensajes) == 2
    assert mensajes[0]["role"] == "system"
    assert mensajes[1]["role"] == "user"
    # El sistema debe mencionar JSON y DATO.
    assert "JSON" in mensajes[0]["content"]
    assert "DATO" in mensajes[0]["content"]
    # El usuario debe contener repo, sha (7 chars), título y diff.
    assert "mi/repo" in mensajes[1]["content"]
    assert "abcdef1" in mensajes[1]["content"]
    assert "Añade función" in mensajes[1]["content"]
    assert "```diff" in mensajes[1]["content"]
    assert "+print('hola')" in mensajes[1]["content"]


def test_mensajes_revision_sha_corto():
    mensajes = mensajes_revision("r", "abc", "t", "d")
    assert "abc" in mensajes[1]["content"]


# ─── leer_revision ────────────────────────────────────────────────────────────

def test_leer_revision_json_limpio():
    texto = '{"resumen": "Añade X", "hallazgos": [{"gravedad": "alta", "fichero": "a.py", "linea": 10, "problema": "Fallo", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["resumen"] == "Añade X"
    assert len(resultado["hallazgos"]) == 1
    assert resultado["hallazgos"][0]["gravedad"] == "alta"
    assert resultado["hallazgos"][0]["linea"] == 10


def test_leer_revision_dentro_json_block():
    texto = 'Aquí está la respuesta:\n```json\n{"resumen": "X", "hallazgos": []}\n```\nEspero que sirva.'
    resultado = leer_revision(texto)
    assert resultado["resumen"] == "X"
    assert resultado["hallazgos"] == []


def test_leer_revision_con_texto_alrededor():
    texto = 'Claro, aquí tienes:\n{"resumen": "Y", "hallazgos": [{"gravedad": "media", "fichero": "b.py", "linea": 5, "problema": "Bug", "por_que": "Porque"}]}\nSaludos.'
    resultado = leer_revision(texto)
    assert resultado["resumen"] == "Y"
    assert len(resultado["hallazgos"]) == 1
    assert resultado["hallazgos"][0]["gravedad"] == "media"


def test_leer_revision_json_roto():
    texto = '{"resumen": "X", "hallazgos": [}'
    resultado = leer_revision(texto)
    assert resultado["error"] == "respuesta no válida"
    assert resultado["resumen"] == ""
    assert resultado["hallazgos"] == []


def test_leer_revision_gravedad_rara():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "CRÍTICA", "fichero": "a.py", "linea": 1, "problema": "Fallo", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["hallazgos"][0]["gravedad"] == "baja"


def test_leer_revision_gravedad_media():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "Media", "fichero": "a.py", "linea": 1, "problema": "Fallo", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["hallazgos"][0]["gravedad"] == "media"


def test_leer_revision_linea_none():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "alta", "fichero": "a.py", "linea": null, "problema": "Fallo", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["hallazgos"][0]["linea"] is None


def test_leer_revision_linea_string():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "alta", "fichero": "a.py", "linea": "42", "problema": "Fallo", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["hallazgos"][0]["linea"] == 42


def test_leer_revision_descarta_sin_problema():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "alta", "fichero": "a.py", "linea": 1, "problema": "", "por_que": "Por"}]}'
    resultado = leer_revision(texto)
    assert resultado["hallazgos"] == []


def test_leer_revision_faltan_campos():
    texto = '{"resumen": "X", "hallazgos": [{"gravedad": "alta", "problema": "Fallo"}]}'
    resultado = leer_revision(texto)
    assert len(resultado["hallazgos"]) == 1
    assert resultado["hallazgos"][0]["fichero"] == ""
    assert resultado["hallazgos"][0]["linea"] is None
    assert resultado["hallazgos"][0]["por_que"] == ""


def test_leer_revision_sin_json():
    resultado = leer_revision("No hay JSON aquí")
    assert resultado["error"] == "respuesta no válida"


# ─── graves ───────────────────────────────────────────────────────────────────

def test_graves_solo_las_altas():
    revision = {"hallazgos": [
        {"gravedad": "alta", "fichero": "a.py", "linea": 10, "problema": "Fallo 1", "por_que": "Por"},
        {"gravedad": "media", "fichero": "b.py", "linea": 20, "problema": "Fallo 2", "por_que": "Por"},
    ]}
    assert graves(revision) == [{"fichero": "a.py", "linea": 10, "problema": "Fallo 1", "por_que": "Por"}]


def test_graves_sin_altas_o_vacia():
    assert graves({"hallazgos": [{"gravedad": "media", "problema": "x"}]}) == []
    assert graves({"hallazgos": []}) == []
    assert graves({}) == []


def test_graves_como_mucho_5_y_sin_problema_no_cuenta():
    hallazgos = [{"gravedad": "alta", "fichero": f"f{i}.py", "linea": i, "problema": f"F{i}"} for i in range(10)]
    hallazgos.insert(0, {"gravedad": "alta", "fichero": "vacio.py", "problema": "  "})
    sale = graves({"hallazgos": hallazgos})
    assert len(sale) == 5 and sale[0]["fichero"] == "f0.py"
    assert sale[0]["por_que"] == "" and sale[0]["linea"] == 0
