"""Los widgets que cada uno le pide a Jarvis (backend/widgets.py, docs/WIDGETS.md)."""
import os
import re

import pytest

import main
import widgets as w

HOY = "2026-12-28T18:00:00+01:00"
RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _uno(**extra):
    return w.guardar(w.vacio(), HOY, **{"clave": "gol", "titulo": "Goles", "codigo": "<b>3</b>", **extra})[0]


class TestLogica:
    def test_crear_cambiar_y_deshacer(self):
        d, nuevo = w.guardar(w.vacio(), HOY, "gol", "Goles", "<b>3</b>", ["agenda"])
        assert nuevo and w.para_el_dashboard(d)["widgets"][0]["lee"] == ["agenda"]
        d2, nuevo = w.guardar(d, HOY, "gol", codigo="<b>4</b>")
        assert not nuevo and d2["widgets"]["gol"]["titulo"] == "Goles" and d["widgets"]["gol"]["codigo"] == "<b>3</b>"
        d3, _ = w.recuperar(d2, HOY, "gol")
        assert w.ver(d3, "gol")["codigo"] == "<b>3</b>"

    def test_borrar_se_puede_recuperar(self):
        d = w.borrar(_uno(), HOY, "gol")
        assert w.para_el_dashboard(d)["widgets"] == [] and w.lista(d)[0]["borrado"]
        assert len(w.para_el_dashboard(w.recuperar(d, HOY, "gol")[0])["widgets"]) == 1

    @pytest.mark.parametrize("extra,trozo", [
        ({"clave": "Mi Widget"}, "clave"), ({"clave": "../x"}, "clave"), ({"titulo": " "}, "titulo"),
        ({"codigo": ""}, "codigo"), ({"codigo": "x" * 50_000}, "más corto"), ({"lee": ["correo"]}, "No existe la fuente"),
        ({"lee": "agenda"}, "lista"), ({"lee": ["salud"], "internet": True}, "no las dos cosas")])
    def test_lo_que_no_vale(self, extra, trozo):
        with pytest.raises(w.WidgetMal, match=trozo):
            _uno(**extra)

    def test_tampoco_por_partes(self):
        """Encender internet después, en un widget que ya lee datos suyos."""
        with pytest.raises(w.WidgetMal, match="no las dos cosas"):
            w.guardar(_uno(lee=["salud"]), HOY, "gol", internet=True)

    def test_los_datos_no_cambian_la_version_y_el_codigo_si(self):
        d = _uno()
        con = w.poner_datos(d, "gol", {"n": 1})
        assert w.para_el_dashboard(con)["version"] == w.para_el_dashboard(d)["version"]
        assert w.para_el_dashboard(con)["widgets"][0]["datos"] == {"n": 1}
        assert w.para_el_dashboard(w.guardar(d, HOY, "gol", codigo="x")[0])["version"] != w.para_el_dashboard(d)["version"]
        with pytest.raises(w.WidgetMal):
            w.poner_datos(d, "gol", {"n": "x" * 30_000})

    def test_colores(self):
        d = w.aspecto(w.vacio(), {"acento": "#3388FF"})
        assert w.para_el_dashboard(d)["aspecto"] == {"--accent": "#3388ff"}
        assert w.para_el_dashboard(w.aspecto(d, {"acento": ""}))["aspecto"] == {}
        for malo in ({"acento": "red;}body{"}, {"--bg": "#000000"}, {}, None):
            with pytest.raises(w.WidgetMal):
                w.aspecto(d, malo)

    def test_un_fichero_roto_no_tumba_nada(self):
        for roto in (None, [], {"widgets": []}, {"aspecto": 3}):
            assert w.para_el_dashboard(roto)["widgets"] == []

    def test_las_fuentes_son_las_del_dashboard(self):
        js = open(os.path.join(RAIZ, "src", "lib", "widgetsPropios.js"), encoding="utf-8").read()
        bloque = re.search(r"export const FUENTES = \{(.*?)\};", js, re.S)[1]
        rutas = dict(re.findall(r"(\w+):\s*\"(/[^\"]+)\"", bloque))
        assert set(rutas) == set(w.FUENTES)
        reales = {r.path for r in main.app.routes if "GET" in (getattr(r, "methods", None) or ())}
        assert set(rutas.values()) <= reales


class TestConElBackend:
    @pytest.fixture(autouse=True)
    def fichero(self, tmp_path, monkeypatch):
        monkeypatch.setattr(main, "WIDGETS_FICHERO", str(tmp_path / "widgets.json"))

    def test_lo_crea_jarvis_y_sale_en_el_dashboard(self, client, auth_headers):
        assert main._j_widgets_propios()["guia"]
        assert main._j_widget_guardar("gol", "Goles", "<b>3</b>")["ok"]
        r = client.get("/widgets", headers=auth_headers).json()
        assert [x["clave"] for x in r["widgets"]] == ["gol"]
        assert client.put("/widgets/gol/datos", json={"datos": {"n": 2}}, headers=auth_headers).status_code == 200
        assert client.get("/widgets", headers=auth_headers).json()["widgets"][0]["datos"] == {"n": 2}
        assert client.put("/widgets/otro/datos", json={"datos": {}}, headers=auth_headers).status_code == 422
        assert main._j_widget_borrar("gol")["ok"] and main._j_widget_recuperar("gol")["ok"]
        assert main._j_dashboard_colores({"acento": "#112233"})["colores"] == {"acento": "#112233"}

    def test_los_errores_vuelven_como_motivo(self):
        for r in (main._j_widget_guardar("gol"), main._j_widget_ver("nada"), main._j_widget_borrar("nada"),
                  main._j_widget_recuperar("nada"), main._j_dashboard_colores({"x": "y"})):
            assert r["ok"] is False and r["motivo"]

    def test_sin_disco_lo_dice(self, monkeypatch):
        monkeypatch.setattr(main, "WIDGETS_FICHERO", "/no/existe/widgets.json")
        assert "disco" in main._j_widget_guardar("gol", "Goles", "x")["motivo"]

    def test_tras_leer_algo_ajeno_solo_si_lo_pide_el(self):
        fuentes = {"leer_pagina"}
        assert main._ajeno_bloquea("widget_guardar", fuentes, False, main._ajeno_pedidas("mira qué dice esto"))
        assert not main._ajeno_bloquea("widget_guardar", fuentes, False,
                                       main._ajeno_pedidas("busca la API y hazme un widget con el tiempo"))
