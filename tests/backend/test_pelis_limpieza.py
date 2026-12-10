"""La limpieza del disco enganchada a Jarvis (`pelis_limpieza` y `pelis_limpiar`).

Las reglas de qué se propone están en `test_limpieza.py`; aquí, lo que las rodea, con
Jellyfin y Radarr/Sonarr simulados:

- Mirar no borra nada: solo GET.
- Sin Jellyfin no se propone nada («nadie la ha visto» y «no lo sé» no se parecen).
- Borrar lleva botón, y al aprobar se VUELVE A CALCULAR: lo que alguien ha empezado
  entretanto se queda.
- Lo que se borra es lo que enseña el botón (sus títulos).
"""
from datetime import datetime, timedelta, timezone

import pytest

import main

HACE_UN_ANIO = (datetime.now(timezone.utc) - timedelta(days=365)).strftime(
    "%Y-%m-%dT%H:%M:%S.0000000Z")
GB = 1_000_000_000


class Casa:
    """Jellyfin, Radarr y Sonarr de mentira. Apunta cada llamada."""

    def __init__(self):
        self.llamadas = []
        self.usuarios = [{"Id": "u1", "Name": "Mikel"}, {"Id": "u2", "Name": "Jon"},
                         {"Id": "u3", "Name": "Baja", "Policy": {"IsDisabled": True}}]
        # usuario → lista de elementos de Jellyfin
        self.items = {"u1": [], "u2": [], "u3": []}
        self.radarr = []
        self.sonarr = []
        self.cola = {"radarr": [], "sonarr": []}

    def peli(self, tmdb, titulo, gb, vista_por=(), a_medias_de=()):
        self.radarr.append({"id": tmdb, "tmdbId": tmdb, "title": titulo, "hasFile": True,
                            "sizeOnDisk": int(gb * GB), "runtime": 120,
                            "movieFile": {"relativePath": f"{titulo}.2160p.mkv",
                                          "quality": {"quality": {"resolution": 2160}}}})
        for uid in ("u1", "u2", "u3"):
            datos = {}
            if uid in vista_por:
                datos = {"Played": True, "LastPlayedDate": HACE_UN_ANIO}
            if uid in a_medias_de:
                datos = {"Played": False, "PlaybackPositionTicks": 12345}
            self.items[uid].append({"Type": "Movie", "Id": f"m{tmdb}",
                                    "ProviderIds": {"Tmdb": str(tmdb)}, "UserData": datos,
                                    "MediaSources": [{"Path": f"/pelis/{titulo}.2160p.mkv",
                                                      "Size": int(gb * GB)}]})

    def jellyfin(self, metodo, ruta, params=None):
        self.llamadas.append(("jellyfin", metodo, ruta))
        if ruta == "/Users":
            return self.usuarios
        if ruta == "/Items":
            return {"Items": self.items[params["userId"]]}
        raise AssertionError(ruta)

    def arr(self, servicio, metodo, ruta, params=None, cuerpo=None, **_):
        self.llamadas.append((servicio, metodo, ruta, cuerpo))
        if metodo != "GET":
            return {}
        if ruta == "/movie":
            return self.radarr
        if ruta == "/series":
            return self.sonarr
        if ruta == "/queue":
            return {"records": self.cola[servicio]}
        if ruta == "/rootfolder":
            return [{"path": "/x", "unmappedFolders": []}]
        raise AssertionError(ruta)

    def escrituras(self):
        return [c for c in self.llamadas if c[1] != "GET"]


@pytest.fixture
def casa(monkeypatch):
    c = Casa()
    monkeypatch.setattr(main, "_jellyfin", c.jellyfin)
    monkeypatch.setattr(main, "_arr", c.arr)
    monkeypatch.setattr(main, "_sonarr_configurado", lambda: True)
    borradas = []
    monkeypatch.setattr(main, "_j_pelis_borrar",
                        lambda tmdb_id, titulo: borradas.append((tmdb_id, titulo))
                        or {"ok": True, "borrada": titulo})
    monkeypatch.setattr(main, "_j_series_borrar",
                        lambda tvdb_id, titulo, temporada=None:
                        borradas.append((tvdb_id, titulo, temporada)) or {"ok": True})
    c.borradas = borradas
    return c


def test_mirar_no_borra_y_ordena_por_gb(casa):
    casa.peli(1, "Pequeña", 5, vista_por=("u1",))
    casa.peli(2, "Grande", 50, vista_por=("u1", "u2"))
    casa.peli(3, "Sin ver", 30)
    r = main._j_pelis_limpieza()
    assert r["ok"] and r["perfiles_mirados"] == 2   # el deshabilitado no cuenta
    assert [p["titulo"] for p in r["propuestas"]] == ["Grande", "Pequeña"]
    assert r["gb_que_libera"] == 55.0
    assert "vista por Jon y Mikel" in r["propuestas"][0]["motivo"]
    assert "siguiente_paso" in r
    assert casa.escrituras() == [] and casa.borradas == []


def test_a_medias_de_otro_perfil_no_se_propone(casa):
    casa.peli(2, "Grande", 50, vista_por=("u1",), a_medias_de=("u2",))
    r = main._j_pelis_limpieza()
    assert r["propuestas"] == []
    assert "Jon la tiene a medias" in r["protegidas"][0]["motivo"]
    assert r["dile_al_usuario_literalmente"].startswith("No hay nada que pueda borrar")


def test_un_usuario_deshabilitado_no_protege_ni_cuenta(casa):
    casa.peli(2, "Grande", 50, vista_por=("u1",), a_medias_de=("u3",))
    assert [p["titulo"] for p in main._j_pelis_limpieza()["propuestas"]] == ["Grande"]


def test_sin_jellyfin_no_se_propone_nada(casa, monkeypatch):
    def caido(*a, **k):
        raise main.JellyfinNoContesta("Jellyfin no contesta.")
    monkeypatch.setattr(main, "_jellyfin", caido)
    casa.peli(2, "Grande", 50, vista_por=("u1",))
    r = main._j_pelis_limpieza()
    assert r["ok"] is False and "Sin eso no le propongo borrar nada" in r["dile_al_usuario_literalmente"]


def test_describir_y_borrar_lo_aprobado(casa):
    casa.peli(1, "Pequeña", 5, vista_por=("u1",))
    casa.peli(2, "Grande", 50, vista_por=("u1",))
    herr = main._JARVIS_HERRAMIENTAS["pelis_limpiar"]
    args = {"claves": ["peli:2"], "titulos": ["Grande"]}
    d = herr["describir"](args)
    assert d["texto"].startswith("Borrar 1 cosa") and "«Grande» (50 GB)" in d["texto"]
    r = herr["fn"](**args)
    assert r["ok"] and casa.borradas == [(2, "Grande")]
    assert r["gb_liberados"] == 50.0 and "«Grande»" in r["dile_al_usuario_literalmente"]
    assert main._lo_hecho("pelis_limpiar", args, r) == r["dile_al_usuario_literalmente"]


def test_si_alguien_la_empieza_antes_del_si_se_queda(casa):
    casa.peli(2, "Grande", 50, vista_por=("u1",))
    assert main._j_pelis_limpieza()["propuestas"]
    # Entre proponer y aprobar, Jon la pone.
    casa.items["u2"][0]["UserData"] = {"PlaybackPositionTicks": 999}
    args = {"claves": ["peli:2"], "titulos": ["Grande"]}
    assert "error" in main._JARVIS_HERRAMIENTAS["pelis_limpiar"]["describir"](args)
    r = main._j_pelis_limpiar(**args)
    assert r["ok"] is False and casa.borradas == []
    assert "ya no se podían borrar" in r["dile_al_usuario_literalmente"]


def test_solo_lo_que_dice_el_boton(casa):
    casa.peli(1, "Pequeña", 5, vista_por=("u1",))
    casa.peli(2, "Grande", 50, vista_por=("u1",))
    # Claves de las dos, pero el botón solo enseña «Pequeña».
    r = main._j_pelis_limpiar(claves=["peli:1", "peli:2"], titulos=["Pequeña"])
    assert casa.borradas == [(1, "Pequeña")]
    assert "1 ya no se podían borrar" in r["dile_al_usuario_literalmente"]


def test_temporada_vista_entera_y_descarga_parada(casa):
    casa.sonarr = [{"id": 5, "tvdbId": 121361, "title": "Juego de tronos",
                    "seasons": [{"seasonNumber": 0, "statistics": {"episodeFileCount": 1}},
                                {"seasonNumber": 1, "statistics": {"episodeFileCount": 2,
                                                                   "sizeOnDisk": 20 * GB}}]}]
    for uid in ("u1", "u2"):
        casa.items[uid] += [{"Type": "Series", "Id": "s1", "ProviderIds": {"Tvdb": "121361"},
                             "UserData": {}}]
        casa.items[uid] += [{"Type": "Episode", "Id": f"e{n}", "SeriesId": "s1",
                             "ParentIndexNumber": 1,
                             "UserData": {"Played": uid == "u1",
                                          "LastPlayedDate": HACE_UN_ANIO if uid == "u1" else None}}
                            for n in (1, 2)]
    hace_10 = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat()
    casa.cola["radarr"] = [{"id": 70, "downloadId": "abc", "size": 10 * GB, "sizeleft": 8 * GB,
                            "status": "downloading", "added": hace_10,
                            "movie": {"title": "Atascada"}},
                           {"id": 71, "downloadId": "abc", "size": 10 * GB, "sizeleft": 8 * GB,
                            "status": "downloading", "added": hace_10,
                            "movie": {"title": "Atascada"}}]
    props = main._j_pelis_limpieza()["propuestas"]
    claves = [p["clave"] for p in props]
    assert claves == ["temporada:121361:1", "cola:radarr:70"]
    r = main._j_pelis_limpiar(claves=claves,
                              titulos=[p["titulo"] for p in props])
    assert casa.borradas == [(121361, "Juego de tronos", 1)]
    assert ("radarr", "DELETE", "/queue/bulk", {"ids": [70, 71]}) in casa.llamadas
    assert r["ok"]


def test_frontera_del_boton():
    assert "pelis_limpiar" in main.PREGUNTAS_ACCIONES
    assert "pelis_limpiar" in main.PREGUNTAS_HABLADAS
    assert main._JARVIS_HERRAMIENTAS["pelis_limpiar"]["confirmar"] is True
    assert main._JARVIS_HERRAMIENTAS["pelis_limpieza"]["confirmar"] is False
    # Mirar se puede desde cualquier lado; borrar, nunca sin el botón.
    assert "pelis_limpieza" in main._MCP_SERVIDOR_SOLO_LECTURA
    assert "pelis_limpiar" not in main._MCP_SERVIDOR_SOLO_LECTURA
    assert "pelis_limpieza" in main._TRAS_AJENO_SE_PUEDE
    assert "pelis_limpiar" not in main._TRAS_AJENO_SE_PUEDE
    assert "pelis_limpiar" not in main._MISION_LEER


@pytest.fixture
def configurado(monkeypatch):
    monkeypatch.setattr(main, "_radarr_configurado", lambda: True)
    monkeypatch.setattr(main, "_jellyfin_configurado", lambda: True)


class TestPanel:
    """El panel «Disco» de la zona dev: los mismos dos pasos, por HTTP."""

    def test_sin_sesion_nada(self, client, casa, configurado):
        assert client.get("/pelis/limpieza").status_code in (401, 403)
        assert client.post("/pelis/limpiar", json={"claves": ["peli:2"],
                                                   "titulos": ["Grande"]}).status_code in (401, 403)

    def test_sin_radarr_o_jellyfin_503(self, client, auth_headers, monkeypatch):
        monkeypatch.setattr(main, "_radarr_configurado", lambda: False)
        assert client.get("/pelis/limpieza", headers=auth_headers).status_code == 503

    def test_mirar_y_borrar(self, client, auth_headers, casa, configurado):
        casa.peli(2, "Grande", 50, vista_por=("u1",))
        r = client.get("/pelis/limpieza?meses=6", headers=auth_headers)
        assert r.status_code == 200 and r.json()["propuestas"][0]["clave"] == "peli:2"
        assert casa.borradas == []
        r = client.post("/pelis/limpiar", headers=auth_headers,
                        json={"claves": ["peli:2"], "titulos": ["Grande"]})
        assert r.status_code == 200 and r.json()["gb_liberados"] == 50.0
        assert casa.borradas == [(2, "Grande")]

    def test_sin_titulos_no_se_borra(self, client, auth_headers, casa, configurado):
        casa.peli(2, "Grande", 50, vista_por=("u1",))
        r = client.post("/pelis/limpiar", headers=auth_headers, json={"claves": ["peli:2"]})
        assert r.status_code == 400 and casa.borradas == []
