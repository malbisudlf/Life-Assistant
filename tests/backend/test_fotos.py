"""Las fotos de OneDrive descritas por el modelo de visión de jacobo (2026-12-06)."""
import os
import sys

import main
from conftest import FakeResponse

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

from indice import Indice  # noqa: E402


def _foto(id_, titulo, donde="OneDrive/Imagenes/Tailandia", od="OD1"):
    return {"id": id_, "fuente": "archivo", "fecha": "2025-04-12T10:00:00Z", "titulo": titulo,
            "texto": titulo, "quien": "", "extra": {"donde": donde, "od": od, "version": "v1",
                                                    "legible": False}}


class Montaje:
    def __init__(self, monkeypatch, vision="Una playa con palmeras y dos personas. Etiquetas: playa."):
        self.indice = Indice()
        self.vision, self.miniaturas, self.pedidos = vision, [], []
        monkeypatch.setattr(main, "VISION_URL", "http://jacobo:8097/v1")
        monkeypatch.setattr(main, "_drive_token", lambda: "t")
        monkeypatch.setattr(main, "_vida", self._vida)
        monkeypatch.setattr(main.http, "get", self._get)
        monkeypatch.setattr(main.requests, "post", self._post)

    def _vida(self, ruta, cuerpo=None):
        if ruta == "/pendientes":
            return self.indice.pendientes(cuerpo["fuentes"], cuerpo["limite"], fotos=cuerpo.get("fotos"))
        if ruta == "/resumir":
            return self.indice.resumir(cuerpo["id"], cuerpo["version"], cuerpo["resumen"])
        raise AssertionError(ruta)

    def _get(self, url, **kw):
        self.miniaturas.append(url)
        return FakeResponse(content=b"\xff\xd8jpeg")

    def _post(self, url, json=None, **kw):
        self.pedidos.append(json)
        return FakeResponse({"choices": [{"message": {"content": self.vision}}]})


def test_describe_y_se_encuentra_por_lo_que_se_ve(monkeypatch):
    m = Montaje(monkeypatch)
    m.indice.guardar([_foto("od:1", "IMG_4512.jpg"),
                      _foto("od:2", "Apuntes.pdf"),                       # no es foto
                      _foto("od:3", "tile.png", donde="OneDrive/Juegos/mod/textures")])
    assert main._fotos_tanda() == 2
    assert len(m.miniaturas) == 1 and "/items/OD1/thumbnails/0/large/content" in m.miniaturas[0]
    imagen = m.pedidos[0]["messages"][0]["content"][1]["image_url"]["url"]
    assert imagen.startswith("data:image/jpeg;base64,")
    assert m.pedidos[0]["chat_template_kwargs"] == {"enable_thinking": False}
    assert "Tailandia" in m.pedidos[0]["messages"][0]["content"][0]["text"]
    r = m.indice.buscar("playa palmeras")
    assert [x["titulo"] for x in r["resultados"]] == ["IMG_4512.jpg"]
    assert main._fotos_tanda() == 0                      # la del juego no vuelve a salir


def test_lo_que_parece_una_clave_no_se_guarda(monkeypatch):
    m = Montaje(monkeypatch, vision="Captura de una nota con la contraseña: Hunter_2024!")
    m.indice.guardar([_foto("od:1", "Screenshot_1.png")])
    assert main._fotos_tanda() == 1
    assert m.indice.buscar("hunter")["resultados"] == []
    assert m.indice.pendientes(["archivo"], fotos=True)["total"] == 0


def test_si_la_vision_no_contesta_no_se_marca(monkeypatch):
    m = Montaje(monkeypatch)
    m.indice.guardar([_foto("od:1", "IMG_1.jpg")])

    def caido(*a, **kw):
        raise main.requests.ConnectionError()
    monkeypatch.setattr(main.requests, "post", caido)
    assert main._fotos_tanda() == 0
    assert m.indice.pendientes(["archivo"], fotos=True)["total"] == 1     # se reintenta luego


def test_sin_vision_no_se_lanza(monkeypatch):
    monkeypatch.setattr(main, "VISION_URL", "")
    monkeypatch.setattr(main, "_fotos_ultima", 0.0)
    main._fotos_lanzar()
    assert not main._fotos_corriendo
