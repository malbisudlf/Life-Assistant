"""El corpus del oído (`telefono/oido/corpus/`): la cuenta de errores y la recogida."""
import importlib.util
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2] / "telefono" / "oido" / "corpus"
_spec = importlib.util.spec_from_file_location("medir_oido", RAIZ / "medir.py")
medir = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(medir)


def _frase(d, nombre, **x):
    (d / f"{nombre}.json").write_text(json.dumps({"segundos": 30, **x}), encoding="utf-8")
    (d / f"{nombre}.wav").write_bytes(b"RIFF")


def test_el_error_por_palabras():
    assert medir.alinear(["llama", "a", "arantzazu"], ["llama", "a", "arantxa"]) == (1, ["arantzazu"])
    assert medir.alinear(["si"], []) == (1, ["si"])
    assert medir.alinear(["si"], ["si", "claro"]) == (1, [])
    assert medir.palabras("¿Mañana, a las 6?") == ["mañana", "a", "las", "6"]


def test_solo_las_repetidas_miden_y_todas_suman_minutos(tmp_path):
    _frase(tmp_path, "a", tipo="leida", texto="Llama a Arantzazu", oido="llama a arantxa")
    _frase(tmp_path, "b", tipo="leida", texto="Sí", oido="Sí.")
    _frase(tmp_path, "c", tipo="turno", texto="qué hora es")
    (tmp_path / "d.json").write_text('{"tipo": "turno", "segundos": 999}', encoding="utf-8")   # sin su wav
    r = medir.medir(tmp_path)
    assert (r["minutos"], r["leidas"], r["wer"]) == (1.5, 2, 0.25)
    assert r["peores"] == [("arantzazu", 1, 1)]


def test_la_recogida_no_borra_lo_que_no_ha_llegado():
    sh = (RAIZ / "recoger.sh").read_text(encoding="utf-8")
    assert "set -euo pipefail" in sh and "rm -rf" not in sh
    # Borrar es lo último, y detrás de comprobar los tamaños al otro lado.
    assert sh.index('[ "$alli" = "$bytes" ]') < sh.index("rm -f -- <")
