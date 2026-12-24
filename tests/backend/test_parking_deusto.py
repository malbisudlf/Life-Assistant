"""«¿Puedo aparcar en Deusto?»: `parking_deusto` lee el marcador público de la universidad.

Lo que se protege: que se lean bien las cifras-imagen (la casilla en blanco no es un
dígito), que el General sea el de la respuesta, que una web caída o cambiada diga lo que
pasa en vez de inventarse un número, y que pueda usarse por teléfono y tras leer texto
ajeno (solo vuelven dos números).
"""
import pytest

import main
from conftest import FakeResponse


def _html(general: str, dbs: str) -> str:
    def celdas(cifras):
        return "".join(f'<td><img src="images/number{c}.png" /></td>' for c in cifras)
    return (f'<div id="UpdatePanel2"><table><tr>{celdas(dbs)}</tr></table>\n</div>'
            f'<div id="UpdatePanel1"><table><tr>{celdas(general)}</tr></table>\n</div>')


@pytest.fixture(autouse=True)
def _sin_cache(monkeypatch):
    monkeypatch.setattr(main, "_parking_deusto_cache", {})


def _web(mock_requests, html, status=200):
    pedidas = []

    def _get(url, **kw):
        pedidas.append(url)
        return FakeResponse(text=html, status_code=status)
    mock_requests.get = _get
    main.http.get = _get
    return pedidas


def test_lee_las_dos_cifras_y_la_casilla_en_blanco_no_cuenta(mock_requests):
    # Lo que enseñaba el 2026-12-21: DBS «_38» (number57 es la casilla vacía), General «021».
    _web(mock_requests, _html(["0", "2", "1"], ["57", "3", "8"]))
    r = main._j_parking_deusto()
    assert (r["ok"], r["general"], r["dbs"]) == (True, 21, 38)
    assert r["frase"] == "Quedan 21 plazas en el parking general de Deusto."


@pytest.mark.parametrize("cifras,frase", [
    (["0", "0", "0"], "El parking general de Deusto está lleno."),
    (["0", "0", "1"], "Queda una plaza en el parking general de Deusto. Va justo."),
    (["0", "0", "4"], "Quedan 4 plazas en el parking general de Deusto. Va justo."),
    (["1", "2", "0"], "Quedan 120 plazas en el parking general de Deusto."),
])
def test_la_frase_segun_lo_que_quede(mock_requests, cifras, frase):
    _web(mock_requests, _html(cifras, ["0", "0", "0"]))
    assert main._j_parking_deusto()["frase"] == frase


def test_dos_preguntas_seguidas_son_una_peticion(mock_requests):
    pedidas = _web(mock_requests, _html(["0", "2", "1"], ["0", "3", "8"]))
    main._j_parking_deusto()
    main._j_parking_deusto()
    assert len(pedidas) == 1


def test_web_caida_o_cambiada_no_se_inventa_nada(mock_requests):
    _web(mock_requests, "", status=503)
    assert main._j_parking_deusto() == {"ok": False, "error": "La web del parking de Deusto da error 503."}
    _web(mock_requests, "<html>otra cosa</html>")
    r = main._j_parking_deusto()
    assert r["ok"] is False and "ha cambiado" in r["error"]


def test_el_error_no_se_guarda_en_la_cache(mock_requests):
    _web(mock_requests, "", status=503)
    main._j_parking_deusto()
    _web(mock_requests, _html(["0", "0", "9"], ["0", "0", "0"]))
    assert main._j_parking_deusto()["general"] == 9


def test_esta_donde_tiene_que_estar():
    h = main._JARVIS_HERRAMIENTAS["parking_deusto"]
    assert h["confirmar"] is False and list(h["parametros"]) == ["hora"]
    assert "parking_deusto" in main._MCP_SERVIDOR_SOLO_LECTURA      # por teléfono
    assert "parking_deusto" in main._TRAS_AJENO_SE_PUEDE            # tras leer un WhatsApp
    assert "parking_deusto" in main._MISION_LEER
    assert "parking_deusto" not in main._HERRAMIENTAS_AJENAS
    assert "parking_deusto" in main._JARVIS_RELLENOS
