"""Tests de lo que el taller manda fuera (taller/taller.py): qué hallazgos van a la zona dev
y cómo se reintentan. Antes iba cada uno a Telegram y saturaba (2026-12-02)."""
import io
import urllib.error
from datetime import datetime, timezone

import taller


def _estado(tmp_path, cola):
    e = taller.Estado(tmp_path / "estado.json")
    e.d["por_subir"] = list(cola)
    return e


def _http(codigo):
    return urllib.error.HTTPError("http://backend/taller/revision", codigo, "x", {}, io.BytesIO())


def test_reciente():
    ahora = datetime(2026, 12, 2, 22, 0, tzinfo=timezone.utc)
    assert taller.reciente("2026-12-01T10:00:00Z", 3, ahora)
    assert not taller.reciente("2026-11-20T10:00:00Z", 3, ahora)   # el atraso no
    assert not taller.reciente(None, 3, ahora)
    assert not taller.reciente("ayer", 3, ahora)


def test_sube_toda_la_cola(tmp_path):
    e = _estado(tmp_path, [{"sha": "a"}, {"sha": "b"}])
    enviados = []
    assert taller.subir_hallazgos(e, enviados.append) == 2
    assert [c["sha"] for c in enviados] == ["a", "b"] and e.d["por_subir"] == []


def test_backend_sin_desplegar_o_caido_lo_deja_en_la_cola(tmp_path):
    for fallo in (_http(404), _http(503), _http(401), OSError("sin red")):
        e = _estado(tmp_path, [{"sha": "a"}, {"sha": "b"}])

        def enviar(_c, fallo=fallo):
            raise fallo
        assert taller.subir_hallazgos(e, enviar) == 0
        assert len(e.d["por_subir"]) == 2


def test_mal_formado_se_tira_y_sigue(tmp_path):
    e = _estado(tmp_path, [{"sha": "malo"}, {"sha": "b"}])
    enviados = []

    def enviar(c):
        if c["sha"] == "malo":
            raise _http(422)
        enviados.append(c)
    assert taller.subir_hallazgos(e, enviar) == 1
    assert enviados == [{"sha": "b"}] and e.d["por_subir"] == []
