"""Los documentos que llegan por WhatsApp, con su texto, al buscador (2026-12-06)."""
import main
from conftest import FakeResponse

AGENDA = "34600000000@s.whatsapp.net"
EXTRANO = "34611111111@s.whatsapp.net"
GRUPO = "120363012345@g.us"


def _doc(id_, nombre, chat=AGENDA, tam=1000, mio=False, hora="2026-12-06T10:00:00Z"):
    return {"chat": chat, "id": id_, "hora": hora, "mio": mio, "autor": "Aimar", "nombre": nombre, "tam": tam}


class Puente:
    def __init__(self, monkeypatch, docs, contenidos):
        self.docs, self.contenidos, self.bajados, self.mandados = docs, contenidos, [], []
        monkeypatch.setattr(main, "WHATSAPP_PUENTE_URL", "http://puente:8090")
        monkeypatch.setattr(main, "WHATSAPP_PUENTE_TOKEN", "t" * 32)
        monkeypatch.setattr(main, "_vida_wa_docs_desde", None)
        monkeypatch.setattr(main, "_whatsapp", self._whatsapp)
        monkeypatch.setattr(main.http, "get", self._get)
        monkeypatch.setattr(main, "_vida_mandar", lambda docs: self.mandados.extend(docs) or len(docs))
        monkeypatch.setattr(main, "_texto_de_documento", lambda ext, datos: datos.decode())

    def _whatsapp(self, metodo, ruta, params=None, cuerpo=None):
        if ruta == "/documentos":
            return {"documentos": self.docs}
        if ruta == "/chats":
            return {"chats": [{"chat": AGENDA, "nombre": "Aimar", "en_agenda": True},
                              {"chat": EXTRANO, "nombre": "Spam", "en_agenda": False},
                              {"chat": GRUPO, "nombre": "Piso"}]}
        raise AssertionError(ruta)

    def _get(self, url, params=None, **kw):
        self.bajados.append(params["id"])
        contenido = self.contenidos.get(params["id"])
        if contenido is None:
            return FakeResponse({"error": "WhatsApp ya no lo tiene"}, status_code=410)
        return FakeResponse(content=contenido.encode())


def test_entra_lo_legible_de_la_agenda_y_los_grupos(monkeypatch):
    p = Puente(monkeypatch, [
        _doc("d1", "Contrato piso.pdf"),
        _doc("d2", "Bases.docx", chat=GRUPO, mio=True),
        _doc("d3", "Oferta.pdf", chat=EXTRANO),               # no está en tu agenda
        _doc("d4", "Video.mp4"),                              # no se sabe leer
        _doc("d5", "api keys.txt"),                           # nombre de claves
        _doc("d6", "Enorme.pdf", tam=main.ONEDRIVE_MAX_BYTES + 1),
        _doc("d7", "Caducado.pdf"),
    ], {"d1": "El alquiler es de 900 euros al mes desde el 1 de enero de 2027.",
        "d2": "Bases del concurso de fotografía."})
    assert main._vida_whatsapp_docs({}) == 2
    assert p.bajados == ["d1", "d2", "d7"]
    uno, dos = p.mandados
    assert uno["texto"].startswith("[documento: Contrato piso.pdf] El alquiler") and uno["titulo"] == "Aimar"
    assert uno["fuente"] == "whatsapp" and uno["id"].startswith("wd:") and uno["quien"] == "[otro: Aimar]"
    assert dos["quien"] == "TÚ" and "Piso" in dos["titulo"]
    assert main._vida_wa_docs_desde is not None            # la próxima vez, desde ahí


def test_un_documento_con_contrasena_no_entra(monkeypatch):
    p = Puente(monkeypatch, [_doc("d1", "Wifi.txt"), _doc("d2", "Acta.pdf")],
               {"d1": "Red: CASA. Contraseña: Casa_2024!",
                "d2": "Acta de la reunión del 12/03/2024: se cambia la clave del portal por seguridad."})
    assert main._vida_whatsapp_docs({}) == 1
    assert [d["extra"]["documento"] for d in p.mandados] == ["Acta.pdf"]


def test_un_puente_sin_documentos_no_rompe(monkeypatch):
    p = Puente(monkeypatch, [], {})

    def viejo(*a, **kw):
        raise main.WhatsappNoContesta("respondió 404")
    monkeypatch.setattr(main, "_whatsapp", viejo)
    assert main._vida_whatsapp_docs({}) == 0 and p.mandados == []


def test_texto_largo_con_secreto():
    assert main._texto_largo_con_secreto("usuario: mikel, contraseña: Hunter22")
    assert main._texto_largo_con_secreto("PIN: 4821")
    assert main._texto_largo_con_secreto("la clave sk-abcdefghijklmnopqrstuv")
    assert not main._texto_largo_con_secreto("Hay que cambiar la contraseña del router antes del 12/03/2024.")
    assert not main._texto_largo_con_secreto("El pin de la tarjeta lo tiene mamá.")
