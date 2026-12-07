"""Claves y contraseñas fuera del catálogo y de `leer_documento` (2026-12-06).

La carpeta «Proyectos/API keys» de OneDrive estaba indexada y Qwen había copiado las claves
en sus resúmenes: ni el catálogo, ni la búsqueda, ni la lectura deben tocar algo así, y lo
olvidado tiene que irse con su resumen.
"""
import os
import sys

import pytest

import main
from conftest import FakeResponse

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

from indice import Indice  # noqa: E402


class TestEsSecreto:
    @pytest.mark.parametrize("ruta,nombre", [
        ("Documents/Documentos/Proyectos/API keys", "OpenAI.txt"),
        ("Varios/Contraseñas", "bancos.docx"),
        ("Proyectos/secrets", "x.txt"),
        ("Proyectos", "Life_Assistant_Github_Token.txt"),
        ("Proyectos", "HA long lived token Fly.io.txt"),
        ("Proyectos", "Gemini api key.txt"),
        ("Proyectos", "Client_secret_OpenCode.json"),
        ("Proyectos/app", ".env"),
        ("Proyectos/app", ".env.local"),
        ("Varios", "claves.kdbx"),
    ])
    def test_huele_a_claves(self, ruta, nombre):
        assert main._es_secreto(ruta, nombre)

    @pytest.mark.parametrize("ruta,nombre", [
        ("Universidad/NLP", "Tokenization.pdf"),
        ("Universidad/NLP", "Tokenizers y embeddings.pptx"),
        ("Mikel", "Mikel - trabajos becario y roadmap cv y github v2.pdf"),
        ("Documentos/Seguros", "Póliza coche.pdf"),
        ("Proyectos/env-tools", "README.md"),
    ])
    def test_lo_normal_no(self, ruta, nombre):
        assert not main._es_secreto(ruta, nombre)


class TestCatalogo:
    def test_ni_la_carpeta_ni_lo_que_cuelga_entran(self, monkeypatch):
        monkeypatch.setattr(main, "_od_carpetas", {"P": ("Proyectos", ""), "K": ("API keys", "P"),
                                                   "S": ("viejas", "K")})
        it = lambda nombre, padre: {"id": "X!" + nombre, "name": nombre, "size": 100, "file": {},
                                    "lastModifiedDateTime": "2026-01-01T00:00:00Z",
                                    "parentReference": {"id": padre}}
        assert main._vida_doc_archivo(it("OpenAI.txt", "K")) is None
        assert main._vida_doc_archivo(it("antigua.txt", "S")) is None
        assert main._vida_doc_archivo(it("Github_Token.txt", "P")) is None
        assert main._vida_doc_archivo(it("notas.txt", "P"))["extra"]["legible"]


@pytest.fixture
def encendido(monkeypatch, graph_token):
    monkeypatch.setattr(main, "ONEDRIVE", True)


class TestBuscarYLeer:
    def test_la_busqueda_no_los_devuelve(self, encendido, mock_requests):
        mock_requests.add("GET", "/root/search", FakeResponse({"value": [
            {"id": "F!1", "name": "OpenAI.txt", "file": {}, "size": 10,
             "parentReference": {"path": "/drive/root:/Documents/Documentos/Proyectos/API keys"}},
            {"id": "F!2", "name": "Mi token.txt", "file": {}, "size": 10},
            {"id": "F!3", "name": "Notas.txt", "file": {}, "size": 10},
        ]}))
        assert [d["id"] for d in main._j_buscar_documentos("openai")["documentos"]] == ["F!3"]

    def test_leer_uno_se_niega_sin_descargarlo(self, encendido, mock_requests):
        mock_requests.add("GET", "/items/F!1?", FakeResponse({
            "id": "F!1", "name": "OpenAI.txt", "size": 10, "file": {}, "webUrl": "https://od/x",
            "parentReference": {"path": "/drive/root:/Documents/Documentos/Proyectos/API keys"}}))
        r = main._j_leer_documento("od:F!1")
        assert "claves" in r["error"] and "texto" not in r
        assert mock_requests.called("GET", "/content") == []


class TestOlvidarEsEntero:
    def _con_resumen(self):
        i = Indice()
        i.guardar([{"id": "od:1", "fuente": "archivo", "fecha": "2026-01-01T00:00:00Z",
                    "titulo": "OpenAI.txt", "texto": "texto", "extra": {"version": "v1", "pasada": "P1"}},
                   {"id": "od:2", "fuente": "archivo", "fecha": "2026-01-01T00:00:00Z",
                    "titulo": "Notas.txt", "texto": "texto", "extra": {"version": "v1", "pasada": "P2"}}])
        i.resumir("od:1", "v1", "La clave es sk-loquesea")
        i.resumir("od:2", "v1", "Unas notas")
        return i

    def _resumenes(self, i):
        return {r[0] for r in i._db.execute("select id from resumenes")}

    def test_olvidar_se_lleva_el_resumen(self):
        i = self._con_resumen()
        assert i.olvidar(ids=["od:1"]) == 1
        assert self._resumenes(i) == {"od:2"}

    def test_podar_tambien(self):
        i = self._con_resumen()
        assert i.podar("archivo", "P2") == 1
        assert self._resumenes(i) == {"od:2"}


class TestCorreos:
    @pytest.mark.parametrize("asunto", ["Contraseña AWS", "Contraseña keypass CAF", "Mi password",
                                        "API key de Gemini", "Credenciales del servidor"])
    def test_un_correo_de_contrasenas_no_entra(self, asunto):
        m = {"id": "M1", "subject": asunto, "receivedDateTime": "2026-04-14T10:00:00Z",
             "bodyPreview": "la de siempre", "toRecipients": []}
        assert main._vida_doc_correo(m, "correo_enviado") is None

    def test_uno_normal_si(self):
        m = {"id": "M1", "subject": "Billetes a Bangkok", "receivedDateTime": "2026-04-14T10:00:00Z",
             "bodyPreview": "adjunto", "from": {"emailAddress": {"name": "Thai"}}}
        assert main._vida_doc_correo(m, "correo")["titulo"] == "Billetes a Bangkok"


class TestBuscarConCatalogo:
    def _catalogo(self, monkeypatch, resultados):
        monkeypatch.setattr(main, "_vida_configurada", lambda: True)
        pedidos = []
        monkeypatch.setattr(main, "_vida", lambda ruta, cuerpo=None: pedidos.append((ruta, cuerpo))
                            or {"resultados": resultados})
        return pedidos

    def test_lo_del_catalogo_primero_y_sin_repetir(self, encendido, mock_requests, monkeypatch):
        pedidos = self._catalogo(monkeypatch, [
            {"id": "od:F!9", "fuente": "archivo", "fecha": "2026-09-08T18:52:00Z", "titulo": "Mikel_Albisu_CV.pdf",
             "fragmento": "estudiante de Ingeniería…",
             "extra": {"od": "F!9", "donde": "OneDrive/Documents/Documentos/CV", "kb": 345, "url": "https://od/cv"}},
            {"id": "od:K", "fuente": "archivo", "fecha": "2026-09-08T18:52:00Z", "titulo": "OpenAI.txt",
             "extra": {"od": "K", "donde": "OneDrive/Proyectos/API keys"}}])
        mock_requests.add("GET", "/root/search", FakeResponse({"value": [
            {"id": "F!9", "name": "Mikel_Albisu_CV.pdf", "file": {}, "size": 10},
            {"id": "J!1", "name": "CV.js", "file": {}, "size": 10,
             "parentReference": {"path": "/drive/root:/Proyectos/app/node_modules/caniuse-lite"}},
            {"id": "F!2", "name": "CV_latex.pdf", "file": {}, "size": 10,
             "parentReference": {"path": "/drive/root:/Documents/Mis%20cosas/CV"}}]}))
        r = main._j_buscar_documentos("cv")
        assert [d["id"] for d in r["documentos"]] == ["F!9", "F!2"]
        assert r["documentos"][0]["carpeta"] == "Documents/Documentos/CV"
        assert r["documentos"][0]["que_dice"].startswith("estudiante")
        assert r["documentos"][1]["carpeta"] == "Documents/Mis cosas/CV"
        assert pedidos[0][1]["fuentes"] == ["archivo"]

    def test_si_onedrive_falla_queda_el_catalogo(self, encendido, mock_requests, monkeypatch):
        self._catalogo(monkeypatch, [
            {"id": "od:F!9", "fuente": "archivo", "fecha": "2026-09-08T18:52:00Z", "titulo": "Mikel_Albisu_CV.pdf",
             "extra": {"od": "F!9", "donde": "OneDrive/Documents/Documentos/CV"}}])
        mock_requests.add("GET", "/root/search", FakeResponse({}, status_code=503))
        assert [d["id"] for d in main._j_buscar_documentos("cv")["documentos"]] == ["F!9"]


class TestTextoConSecreto:
    @pytest.mark.parametrize("texto", [
        "la contraseña del wifi es Casa_2024!", "Pin: 4821a9", "password: hunter22",
        "toma la clave sk-abcdefghijklmnopqrstuv", "el token ghp_abcdefghijklmnopqrstuvwxyz12",
        "clave de la puerta 7781#A"])
    def test_fuera(self, texto):
        assert main._texto_con_secreto(texto)

    @pytest.mark.parametrize("texto", [
        "no me acuerdo de la contraseña, luego te la paso", "la clave es llegar pronto.", "Contraseña cambiada, ya puedes entrar.",
        "quedamos a las 18:30 en el bar", "el pin de la tarjeta lo tiene mamá", ""])
    def test_dentro(self, texto):
        assert not main._texto_con_secreto(texto)
