"""La limpieza del disco de las pelis (`backend/limpieza.py`), con bibliotecas inventadas.

Lo que importa no es que sume bien los GB, sino las reglas que hacen que se pueda decir
que sí sin mirar:

- Nunca se propone lo que alguien tiene a medias, en favoritos o marcado para ver.
- Visto no basta: visto y no revisto en `meses` por NINGÚN perfil.
- Lo que nadie ha visto no se toca.
- Cada propuesta dice su porqué, y se ordenan por lo que liberan.
- Lo que no se puede borrar por la API se dice, pero no se ofrece.
"""
from datetime import datetime, timedelta, timezone

import limpieza

AHORA = datetime(2026, 12, 10, 21, 0, tzinfo=timezone.utc)
GB = limpieza.GB


def _hace(dias):
    return AHORA - timedelta(days=dias)


def _v(visto=False, ultima=None, en_curso=False, favorito=False, me_gusta=False):
    return {"visto": visto, "ultima": ultima, "en_curso": en_curso, "favorito": favorito,
            "me_gusta": me_gusta}


def _peli(clave, titulo, gb, vistas, res="2160p", minutos=120, tmdb=None, versiones=None):
    return {"clave": clave, "tmdb_id": tmdb or abs(hash(clave)) % 10000, "titulo": titulo,
            "bytes": int(gb * GB), "resolucion": res, "minutos": minutos, "vistas": vistas,
            "versiones": versiones or []}


def _prop(resultado, clave):
    return next((p for p in resultado["propuestas"] if p["clave"] == clave), None)


def _proponer(pelis=(), temporadas=(), cola=(), huerfanos=(), **kw):
    return limpieza.proponer(list(pelis), list(temporadas), list(cola), list(huerfanos),
                             AHORA, **kw)


class TestPeliculas:
    def test_vista_hace_mucho_por_varios_se_propone_con_su_porque(self):
        r = _proponer([_peli("p1", "Dune", 58, {
            "Mikel": _v(True, _hace(210)), "Asier": _v(True, _hace(220)),
            "Jon": _v(True, _hace(215)), "Saioa": _v(), "Marco": _v()})])
        p = _prop(r, "p1")
        assert p and p["borrable"]
        assert p["motivo"].startswith("vista por Asier, Jon y Mikel, la última hace 7 meses")
        assert "58 GB en 4K" in p["motivo"]
        assert r["bytes_borrables"] == 58 * GB

    def test_revista_hace_poco_por_uno_solo_no(self):
        # Mikel la vio hace un año, pero Jon la volvió a poner hace un mes.
        r = _proponer([_peli("p1", "Dune", 58, {
            "Mikel": _v(True, _hace(365)), "Jon": _v(True, _hace(30))})])
        assert r["propuestas"] == []

    def test_nadie_la_ha_visto_no_se_toca(self):
        r = _proponer([_peli("p1", "Harry Potter", 23, {"Mikel": _v(), "Jon": _v()})])
        assert r["propuestas"] == [] and r["bytes_borrables"] == 0

    def test_a_medias_favorita_o_para_ver_de_un_solo_perfil_la_protege(self):
        base = {"Mikel": _v(True, _hace(300))}
        for extra, porque in ((_v(en_curso=True), "a medias"), (_v(favorito=True), "favorita"),
                              (_v(me_gusta=True), "para ver")):
            r = _proponer([_peli("p1", "Dune", 58, {**base, "Asier": extra})])
            assert r["propuestas"] == []
            assert porque in r["protegidas"][0]["motivo"]
            assert "Asier" in r["protegidas"][0]["motivo"]

    def test_lista_de_quiero_ver(self):
        r = _proponer([_peli("p1", "Dune", 58, {"Mikel": _v(True, _hace(300))}, tmdb=438631)],
                      protegidas=frozenset({438631}))
        assert r["propuestas"] == []
        assert r["protegidas"][0]["motivo"] == "está en la lista de las que se quieren ver"

    def test_marcada_como_vista_sin_fecha_cuenta_como_vieja(self):
        r = _proponer([_peli("p1", "Memento", 8, {"Mikel": _v(True, None)}, res="1080p")])
        assert "marcada como vista, sin fecha" in _prop(r, "p1")["motivo"]

    def test_meses_es_configurable(self):
        pelis = [_peli("p1", "Dune", 58, {"Mikel": _v(True, _hace(100))})]
        assert _proponer(pelis, meses=6)["propuestas"] == []
        assert _proponer(pelis, meses=3)["propuestas"]

    def test_lo_mas_pesado_por_hora_se_dice(self):
        r = _proponer([_peli("p1", "Corta en 4K", 30, {"Mikel": _v(True, _hace(300))},
                             minutos=90)])
        assert "20 GB por hora" in _prop(r, "p1")["motivo"]
        assert _prop(r, "p1")["gb_por_hora"] == 20.0

    def test_mas_de_tres_perfiles_se_cuentan(self):
        vistas = {n: _v(True, _hace(400)) for n in ("A", "B", "C", "D", "E")}
        r = _proponer([_peli("p1", "X", 10, vistas)])
        assert _prop(r, "p1")["motivo"].startswith("vista por 5 perfiles")


class TestVersiones:
    def test_duplicado_1080_y_4k_propone_la_peor_sin_ofrecerla(self):
        versiones = [{"bytes": 60 * GB, "resolucion": "2160p", "gestionada": True},
                     {"bytes": 12 * GB, "resolucion": "1080p", "gestionada": False}]
        r = _proponer([_peli("p1", "Dune", 60, {"Mikel": _v()}, versiones=versiones)])
        (p,) = r["propuestas"]
        assert p["clave"] == "p1:v1" and p["bytes"] == 12 * GB
        assert p["borrable"] is False and p["a_mano"]
        assert "repetida: ya está en 4K" in p["motivo"]
        assert r["bytes_borrables"] == 0 and r["bytes_a_mano"] == 12 * GB

    def test_version_de_idioma_sustituida(self):
        versiones = [{"bytes": 20 * GB, "resolucion": "2160p", "idioma": "castellano"},
                     {"bytes": 18 * GB, "resolucion": "2160p", "idioma": "inglés"}]
        r = _proponer([_peli("p1", "Dune", 38, {"Mikel": _v()}, versiones=versiones)])
        (p,) = r["propuestas"]
        assert "versión en inglés" in p["motivo"] and "sustituida por la de castellano" in p["motivo"]

    def test_duplicado_protegido_tampoco(self):
        versiones = [{"bytes": 60 * GB, "resolucion": "2160p"},
                     {"bytes": 12 * GB, "resolucion": "1080p"}]
        r = _proponer([_peli("p1", "Dune", 60, {"Mikel": _v(en_curso=True)},
                             versiones=versiones)])
        assert r["propuestas"] == [] and r["protegidas"]


class TestTemporadas:
    def _temp(self, episodios, favorita=False, gb=114):
        return {"clave": "t:1:1", "tvdb_id": 121361, "serie": "Juego de tronos",
                "temporada": 1, "bytes": gb * GB, "resolucion": "2160p",
                "episodios": episodios, "favorita": favorita}

    def test_vista_entera_se_propone(self):
        eps = [{"vistas": {"Mikel": _v(True, _hace(200 + i)), "Jon": _v()}} for i in range(10)]
        r = _proponer(temporadas=[self._temp(eps)])
        p = _prop(r, "t:1:1")
        assert p["borrable"] and p["tipo"] == "temporada"
        assert p["motivo"].startswith("vista entera por Mikel, el último capítulo hace 6 meses")

    def test_a_medias_no(self):
        eps = [{"vistas": {"Mikel": _v(True, _hace(200))}} for _ in range(9)]
        eps.append({"vistas": {"Mikel": _v()}})
        assert _proponer(temporadas=[self._temp(eps)])["propuestas"] == []

    def test_alguien_viendola_la_protege(self):
        eps = [{"vistas": {"Mikel": _v(True, _hace(200)), "Jon": _v()}} for _ in range(9)]
        eps.append({"vistas": {"Mikel": _v(True, _hace(200)), "Jon": _v(en_curso=True)}})
        r = _proponer(temporadas=[self._temp(eps)])
        assert r["propuestas"] == [] and "Jon" in r["protegidas"][0]["motivo"]

    def test_serie_favorita(self):
        eps = [{"vistas": {"Mikel": _v(True, _hace(200))}}]
        r = _proponer(temporadas=[self._temp(eps, favorita=True)])
        assert r["propuestas"] == [] and r["protegidas"]


class TestColaYHuerfanos:
    def test_descarga_parada_se_propone_la_que_avanza_no(self):
        cola = [{"clave": "cola:radarr:1", "titulo": "Parada", "bytes_bajados": 3 * GB,
                 "progreso": 0.12, "estado": "downloading", "desde": _hace(9)},
                {"clave": "cola:radarr:2", "titulo": "Reciente", "bytes_bajados": 1 * GB,
                 "progreso": 0.5, "estado": "downloading", "desde": _hace(1)}]
        r = _proponer(cola=cola)
        assert [p["clave"] for p in r["propuestas"]] == ["cola:radarr:1"]
        assert "parada al 12 %" in r["propuestas"][0]["motivo"]

    def test_descarga_rota(self):
        cola = [{"clave": "cola:sonarr:7", "titulo": "Rota", "bytes_bajados": 2 * GB,
                 "progreso": 1, "estado": "importBlocked", "desde": _hace(1)}]
        assert "con un problema" in _proponer(cola=cola)["propuestas"][0]["motivo"]

    def test_huerfano_se_dice_pero_no_se_ofrece(self):
        r = _proponer(huerfanos=[{"nombre": "Pelicula.Vieja.2019", "bytes": 9 * GB},
                                 {"nombre": "vacia", "bytes": 0}])
        (p,) = r["propuestas"]
        assert p["borrable"] is False and p["tipo"] == "huerfano"


class TestOrdenYEleccion:
    def _biblioteca(self):
        return _proponer(
            [_peli("p1", "Pequeña", 5, {"Mikel": _v(True, _hace(400))}, res="1080p"),
             _peli("p2", "Grande", 50, {"Mikel": _v(True, _hace(400))}),
             _peli("p3", "Mediana", 20, {"Mikel": _v(True, _hace(400))})],
            huerfanos=[{"nombre": "suelta", "bytes": 30 * GB}])

    def test_ordenadas_por_lo_que_liberan(self):
        r = self._biblioteca()
        assert [p["titulo"] for p in r["propuestas"]] == ["Grande", "suelta", "Mediana", "Pequeña"]
        assert r["bytes_borrables"] == 75 * GB

    def test_elegir_todo_o_una_parte(self):
        props = self._biblioteca()["propuestas"]
        todas, perdidas = limpieza.elegir(props, None)
        assert {p["clave"] for p in todas} == {"p1", "p2", "p3"} and perdidas == []
        parte, perdidas = limpieza.elegir(props, ["p3", "p3", "huerfano:suelta", "p9"])
        assert [p["clave"] for p in parte] == ["p3"]
        assert perdidas == ["huerfano:suelta", "p9"]

    def test_frase(self):
        props = self._biblioteca()["propuestas"]
        elegidas, _ = limpieza.elegir(props, ["p2", "p1"])
        assert limpieza.frase(elegidas) == (
            "Borrar 2 cosas con sus ficheros (no hay papelera) y liberar 55 GB: "
            "«Grande» (50 GB), «Pequeña» (5,0 GB).")
        assert limpieza.frase([]) == "No hay nada que borrar."


def test_hace_txt():
    assert limpieza.hace_txt(_hace(210), AHORA) == "hace 7 meses"
    assert limpieza.hace_txt(_hace(20), AHORA) == "hace 2 semanas"
    assert limpieza.hace_txt(_hace(5), AHORA) == "hace 5 días"
    assert limpieza.hace_txt(_hace(1), AHORA) == "ayer"
    assert limpieza.hace_txt(None, AHORA) == "sin fecha"
