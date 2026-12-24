"""Tests de Jarvis en el Echo (`POST /alexa`): la firma, quién entra y la conversación.

La firma se prueba con una cadena de certificados de verdad, hecha aquí con su propia raíz:
lo que hay que demostrar es que una petición sin firmar, con la firma de otro cuerpo o con
un certificado de otro dominio no llega a Jarvis.
"""
import base64
import json
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from cryptography.x509.verification import Store

import alexa
import main
from conftest import FakeResponse

SKILL = "amzn1.ask.skill.prueba"
ECHO = "amzn1.ask.device.CUARTO"
URL_CERT = "https://s3.amazonaws.com/echo.api/echo-api-cert.pem"
RAIZ = os.path.join(os.path.dirname(__file__), "..", "..")


def _certificar(sujeto, clave, emisor, clave_emisor, ca, dominio=None, dias=30):
    ahora = datetime.now(timezone.utc)
    c = (x509.CertificateBuilder().subject_name(sujeto).issuer_name(emisor)
         .public_key(clave.public_key()).serial_number(x509.random_serial_number())
         .not_valid_before(ahora - timedelta(days=60)).not_valid_after(ahora + timedelta(days=dias))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
         .add_extension(x509.SubjectKeyIdentifier.from_public_key(clave.public_key()), False)
         .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(
             clave_emisor.public_key()), False)
         .add_extension(x509.KeyUsage(not ca, False, False, False, False, ca, ca, False, False),
                        critical=True))
    if dominio:
        c = (c.add_extension(x509.SubjectAlternativeName([x509.DNSName(dominio)]), False)
             .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False))
    return c.sign(clave_emisor, hashes.SHA256())


@pytest.fixture(scope="module")
def amazon():
    """Una raíz de prueba y, firmados por ella, el certificado bueno, uno de otro dominio y
    uno caducado."""
    nombre = lambda t: x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, t)])   # noqa: E731
    clave_raiz, clave = (rsa.generate_private_key(65537, 2048) for _ in range(2))
    raiz = _certificar(nombre("raiz"), clave_raiz, nombre("raiz"), clave_raiz, True)
    def pem(dominio, dias=30):
        return _certificar(nombre(dominio), clave, raiz.subject, clave_raiz, False, dominio,
                           dias).public_bytes(serialization.Encoding.PEM)
    return {"raices": Store([raiz]), "clave": clave, "bueno": pem(alexa.DOMINIO_FIRMA),
            "ajeno": pem("otro.example.com"), "caducado": pem(alexa.DOMINIO_FIRMA, -1)}


@pytest.fixture
def skill(monkeypatch, mock_requests, amazon):
    monkeypatch.setattr(main, "ALEXA_SKILL_ID", SKILL)
    monkeypatch.setattr(main, "ALEXA_DEVICE_IDS", frozenset({ECHO}))
    monkeypatch.setattr(main, "ALEXA_PERSON_ID", "")
    monkeypatch.setattr(main, "ALEXA_ESPERA_S", 3.0)
    monkeypatch.setattr(alexa, "_raices", lambda: amazon["raices"])
    monkeypatch.setattr(main, "_alexa_trabajo", None)
    monkeypatch.setattr(main, "_alexa_pendiente", None)
    main._alexa_ventana.clear()
    main._alexa_vistas.clear()
    main._alexa_certificados.clear()
    main._rate_buckets.clear()
    mock_requests.add("GET", "s3.amazonaws.com/echo.api",
                      FakeResponse(content=amazon["bueno"]))
    mock_requests.add("POST", "amazonalexa.com/v1/directives", FakeResponse({}))
    return mock_requests


_n = iter(range(10_000))


def _peticion(tipo="IntentRequest", texto=None, intent=alexa.INTENT, sesion="s1", echo=ECHO,
              skill_id=SKILL, hora=None, persona=None):
    pet = {"type": tipo, "requestId": f"req-{next(_n)}",
           "timestamp": (hora or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")}
    if tipo == "IntentRequest":
        pet["intent"] = {"name": intent, "slots": {"consulta": {"name": "consulta",
                                                               "value": texto}}}
    sistema = {"application": {"applicationId": skill_id}, "device": {"deviceId": echo},
               "apiEndpoint": "https://api.eu.amazonalexa.com", "apiAccessToken": "tok"}
    if persona:
        sistema["person"] = {"personId": persona}
    return {"version": "1.0", "session": {"sessionId": sesion}, "context": {"System": sistema},
            "request": pet}


def _mandar(client, amazon, cuerpo, *, firmado=None, url=URL_CERT):
    crudo = json.dumps(cuerpo).encode()
    firma = amazon["clave"].sign(crudo if firmado is None else firmado, padding.PKCS1v15(),
                                 hashes.SHA256())
    return client.post("/alexa", content=crudo, headers={
        "Content-Type": "application/json", "SignatureCertChainUrl": url,
        "Signature-256": base64.b64encode(firma).decode()})


def _dice(r):
    assert r.status_code == 200, r.text
    return r.json()["response"].get("outputSpeech", {}).get("ssml", "")


def _abierto(r):
    return r.json()["response"].get("shouldEndSession") is False


@pytest.fixture
def cerebro(monkeypatch):
    """Sustituye el turno de Jarvis: apunta lo que le llega y contesta lo que se le diga."""
    c = {"turnos": [], "fin": {"respuesta": "Tiene pádel a las siete, señor."}, "antes": []}
    def turno(body):
        c["turnos"].append(body)
        c["boca"] = main._boca_actual.get()
        yield from c["antes"]
        if c.get("espera"):
            c["espera"].wait(10)
        yield ("fin", c["fin"])
    monkeypatch.setattr(main, "_jarvis_turno_voz", turno)
    return c


# ── La firma ──────────────────────────────────────────────────────────────────

class TestFirma:
    def test_sin_skill_configurado_no_existe(self, client, skill, amazon, monkeypatch):
        monkeypatch.setattr(main, "ALEXA_SKILL_ID", "")
        assert _mandar(client, amazon, _peticion("LaunchRequest")).status_code == 404

    def test_sin_firma_no_entra(self, client, skill, cerebro):
        assert client.post("/alexa", json=_peticion(texto="hola")).status_code == 400
        assert cerebro["turnos"] == []

    def test_la_firma_de_otro_cuerpo_no_vale(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion(texto="hola"), firmado=b"otra cosa")
        assert r.status_code == 400 and cerebro["turnos"] == []

    @pytest.mark.parametrize("cual", ["ajeno", "caducado"])
    def test_certificado_que_no_vale(self, client, skill, amazon, cerebro, cual):
        skill.routes.clear()
        skill.add("GET", "s3.amazonaws.com/echo.api", FakeResponse(content=amazon[cual]))
        assert _mandar(client, amazon, _peticion(texto="hola")).status_code == 400
        assert cerebro["turnos"] == []

    def test_una_cadena_que_no_llega_a_una_raiz_conocida(self, amazon):
        with pytest.raises(alexa.PeticionInvalida):
            alexa.comprobar_cadena(amazon["bueno"], datetime.now(timezone.utc))

    @pytest.mark.parametrize("url", [
        "", "http://s3.amazonaws.com/echo.api/c.pem", "https://notamazon.com/echo.api/c.pem",
        "https://s3.amazonaws.com/EcHo.aPi/c.pem", "https://s3.amazonaws.com:563/echo.api/c.pem",
        "https://s3.amazonaws.com/echo.api/../otro/c.pem", "https://s3.amazonaws.com/invalido/c.pem",
        "https://s3.amazonaws.com\\@malo.com/echo.api/c.pem",
        "https://s3.amazonaws.com@malo.com/echo.api/c.pem",
        "https://s3.amazonaws.com/echo.api/%2e%2e/otro/c.pem", "https://s3.amazonaws.com:x/echo.api/c"])
    def test_url_de_certificado_ajena(self, url):
        with pytest.raises(alexa.PeticionInvalida):
            alexa.url_certificado(url)

    def test_url_de_certificado_buena_se_normaliza(self):
        for url in (URL_CERT, "https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem",
                    "https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem"):
            assert alexa.url_certificado(url) == URL_CERT

    def test_peticion_vieja(self, client, skill, amazon, cerebro):
        vieja = datetime.now(timezone.utc) - timedelta(seconds=200)
        assert _mandar(client, amazon, _peticion(texto="hola", hora=vieja)).status_code == 400

    def test_peticion_repetida(self, client, skill, amazon, cerebro):
        p = _peticion(texto="apaga la luz")
        assert _mandar(client, amazon, p).status_code == 200
        assert _mandar(client, amazon, p).status_code == 400
        assert len(cerebro["turnos"]) == 1

    def test_otro_skill(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion(texto="hola", skill_id="amzn1.ask.skill.otro"))
        assert r.status_code == 400 and cerebro["turnos"] == []


# ── Quién entra ───────────────────────────────────────────────────────────────

class TestQuienEntra:
    def test_otro_echo_de_la_casa_no(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion(texto="hola", echo="amzn1.ask.device.COCINA"))
        assert "no está autorizado" in _dice(r) and not _abierto(r)
        assert cerebro["turnos"] == []

    def test_sin_lista_no_entra_ninguno(self, client, skill, amazon, cerebro, monkeypatch):
        monkeypatch.setattr(main, "ALEXA_DEVICE_IDS", frozenset())
        assert "no está autorizado" in _dice(_mandar(client, amazon, _peticion(texto="hola")))
        r = _mandar(client, amazon, _peticion(texto="hola", echo=""))
        assert "no está autorizado" in _dice(r) and cerebro["turnos"] == []

    def test_con_voz_configurada_solo_la_suya(self, client, skill, amazon, cerebro, monkeypatch):
        monkeypatch.setattr(main, "ALEXA_PERSON_ID", "amzn1.ask.person.MIKEL")
        for otra in (None, "amzn1.ask.person.OTRA"):
            assert "No reconozco" in _dice(_mandar(client, amazon,
                                                   _peticion(texto="hola", persona=otra)))
        assert cerebro["turnos"] == []
        assert "pádel" in _dice(_mandar(client, amazon, _peticion(
            texto="hola", persona="amzn1.ask.person.MIKEL")))


# ── La conversación ───────────────────────────────────────────────────────────

class TestConversacion:
    def test_abrir_deja_el_micro_abierto(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion("LaunchRequest"))
        assert "Dígame" in _dice(r) and _abierto(r)
        d = r.json()["response"]["directives"][0]
        assert d["type"] == "Dialog.ElicitSlot" and d["slotToElicit"] == "consulta"
        assert d["updatedIntent"]["name"] == alexa.INTENT

    def test_un_turno_y_el_siguiente_con_memoria(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion(texto="agenda de mañana"))
        assert "pádel a las siete" in _dice(r) and _abierto(r)
        assert cerebro["boca"] == "alexa"
        _mandar(client, amazon, _peticion(texto="y el viernes"))
        ultimo = cerebro["turnos"][-1]
        assert ultimo.voz and ultimo.mensaje == "y el viernes"
        assert [t.texto for t in ultimo.historial] == ["agenda de mañana",
                                                       "Tiene pádel a las siete, señor."]

    def test_la_palabra_de_arranque_se_devuelve(self, client, skill, amazon, cerebro):
        _mandar(client, amazon, _peticion(texto="tengo mañana", intent="QueIntent"))
        assert cerebro["turnos"][0].mensaje == "qué tengo mañana"

    @pytest.mark.parametrize("p", [{"texto": "gracias"}, {"texto": "Nada más, Jarvis"},
                                   {"intent": "AMAZON.StopIntent"}])
    def test_despedirse_cierra(self, client, skill, amazon, cerebro, p):
        r = _mandar(client, amazon, _peticion(**p))
        assert "A su disposición" in _dice(r) and not _abierto(r)
        assert cerebro["turnos"] == []

    def test_un_si_a_una_pregunta_del_modelo_le_llega(self, client, skill, amazon, cerebro):
        _mandar(client, amazon, _peticion(intent="AMAZON.YesIntent"))
        assert cerebro["turnos"][0].mensaje == "sí"

    def test_lo_que_no_se_entiende(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion(intent="AMAZON.FallbackIntent"))
        assert "No le he entendido" in _dice(r) and _abierto(r) and cerebro["turnos"] == []

    def test_cerrar_la_sesion_no_dice_nada(self, client, skill, amazon, cerebro):
        r = _mandar(client, amazon, _peticion("SessionEndedRequest"))
        assert r.status_code == 200 and "outputSpeech" not in r.json()["response"]

    def test_el_marcado_del_modelo_no_cuela(self, client, skill, amazon, cerebro):
        cerebro["fin"] = {"respuesta": 'Hola <audio src="https://malo.example/x.mp3"/> & fin'}
        dicho = _dice(_mandar(client, amazon, _peticion(texto="hola")))
        assert "<audio" not in dicho and "&amp;" in dicho
        assert dicho.startswith('<speak><voice name="Enrique">')

    def test_el_relleno_mientras_usa_una_herramienta(self, client, skill, amazon, cerebro):
        cerebro["antes"] = [("herramienta", {"nombre": "agenda", "decir": "Miro la agenda."})] * 2
        _mandar(client, amazon, _peticion(texto="agenda"))
        rellenos = [k["json"] for m, u, k in skill.calls if "v1/directives" in u]
        assert len(rellenos) == 1 and "Miro la agenda." in rellenos[0]["directive"]["speech"]

    def test_el_token_de_alexa_solo_viaja_a_alexa(self):
        assert alexa.api_de_alexa("https://api.eu.amazonalexa.com/")
        for url in ("https://api.amazonalexa.com.malo.com", "http://api.amazonalexa.com",
                    "https://malo.com/api.amazonalexa.com", ""):
            assert alexa.api_de_alexa(url) == ""

    def test_si_el_turno_revienta_se_dice(self, client, skill, amazon, monkeypatch):
        def roto(body):
            raise RuntimeError("bum")
            yield
        monkeypatch.setattr(main, "_jarvis_turno_voz", roto)
        r = _mandar(client, amazon, _peticion(texto="hola"))
        assert "Me he liado" in _dice(r) and "bum" not in r.text


class TestTurnoLargo:
    def test_dice_que_sigue_y_la_siguiente_frase_lo_recoge(self, client, skill, amazon, cerebro,
                                                           monkeypatch):
        monkeypatch.setattr(main, "ALEXA_ESPERA_S", 0.3)
        cerebro["espera"] = threading.Event()
        inicio = time.monotonic()
        r = _mandar(client, amazon, _peticion(texto="investiga esto"))
        assert "Sigo en ello" in _dice(r) and _abierto(r)
        assert time.monotonic() - inicio < 2
        monkeypatch.setattr(main, "ALEXA_ESPERA_S", 3.0)
        cerebro["espera"].set()
        assert "pádel" in _dice(_mandar(client, amazon, _peticion(texto="y bien")))
        assert len(cerebro["turnos"]) == 1

    def test_si_se_cerro_la_sesion_lo_cuenta_al_volver(self, client, skill, amazon, cerebro,
                                                       monkeypatch):
        monkeypatch.setattr(main, "ALEXA_ESPERA_S", 0.3)
        cerebro["espera"] = threading.Event()
        _mandar(client, amazon, _peticion(texto="investiga esto"))
        _mandar(client, amazon, _peticion("SessionEndedRequest"))
        monkeypatch.setattr(main, "ALEXA_ESPERA_S", 3.0)
        cerebro["espera"].set()
        dicho = _dice(_mandar(client, amazon, _peticion("LaunchRequest", sesion="s2")))
        assert "Lo que me pidió" in dicho and "pádel" in dicho
        assert "Dígame" in _dice(_mandar(client, amazon, _peticion("LaunchRequest", sesion="s3")))


class TestConfirmar:
    @pytest.fixture
    def propuesta(self, cerebro, monkeypatch):
        hechas = []
        cerebro["fin"] = {"respuesta": "Lo dejo preparado.", "pendiente": {
            "herramienta": "borrar_evento", "argumentos": {"event_id": "e1"}}}
        monkeypatch.setattr(main, "_telegram_describir",
                            lambda n, a: {"texto": "Borrar «Dentista»."})
        monkeypatch.setattr(main, "_jarvis_ejecutar_confirmado",
                            lambda n, a: hechas.append((n, a)) or {"ok": True})
        return hechas

    def test_pregunta_el_backend_y_un_si_lo_hace_una_vez(self, client, skill, amazon, cerebro,
                                                         propuesta):
        dicho = _dice(_mandar(client, amazon, _peticion(texto="borra lo del dentista")))
        assert "¿Borro «Dentista»?" in dicho and "Lo dejo preparado" not in dicho
        assert propuesta == []
        assert "Hecho" in _dice(_mandar(client, amazon, _peticion(texto="sí, bórralo")))
        assert propuesta == [("borrar_evento", {"event_id": "e1"})]
        cerebro["fin"] = {"respuesta": "Dígame."}
        _mandar(client, amazon, _peticion(intent="AMAZON.YesIntent"))
        assert len(propuesta) == 1

    @pytest.mark.parametrize("p", [{"texto": "no"}, {"intent": "AMAZON.NoIntent"},
                                   {"intent": "AMAZON.CancelIntent"}])
    def test_un_no_no_lo_hace(self, client, skill, amazon, propuesta, p):
        _mandar(client, amazon, _peticion(texto="borra lo del dentista"))
        assert "no lo hago" in _dice(_mandar(client, amazon, _peticion(**p)))
        assert propuesta == []

    def test_un_si_tardio_o_de_otra_sesion_no_vale(self, client, skill, amazon, cerebro,
                                                   propuesta, monkeypatch):
        _mandar(client, amazon, _peticion(texto="borra lo del dentista"))
        cerebro["fin"] = {"respuesta": "Hace sol."}
        _mandar(client, amazon, _peticion(texto="qué tiempo hace"))
        _mandar(client, amazon, _peticion(texto="sí"))
        assert propuesta == []
        cerebro["fin"] = {"pendiente": {"herramienta": "borrar_evento", "argumentos": {}}}
        _mandar(client, amazon, _peticion(texto="borra lo del dentista"))
        _mandar(client, amazon, _peticion(texto="sí", sesion="otra"))
        assert propuesta == []


# ── El paquete del skill ──────────────────────────────────────────────────────

class TestPaquete:
    def _modelo(self):
        with open(os.path.join(RAIZ, "alexa", "interactionModels", "custom", "es-ES.json"),
                  encoding="utf-8") as f:
            return json.load(f)["interactionModel"]

    def test_los_arranques_son_los_mismos_en_los_dos_sitios(self):
        intents = {i["name"]: i for i in self._modelo()["languageModel"]["intents"]
                   if not i["name"].startswith("AMAZON.")}
        assert set(intents) == set(alexa.ARRANQUES)
        for nombre, arranque in alexa.ARRANQUES.items():
            if arranque:
                assert intents[nombre]["samples"] == [f"{arranque} {{consulta}}"]

    def test_una_frase_suelta_lleva_siempre_arranque(self):
        """Lo exige `AMAZON.SearchQuery`: sin él la consola no construye el modelo."""
        vistos = []
        for i in self._modelo()["languageModel"]["intents"]:
            for s in i["samples"]:
                assert s.strip() != "{consulta}" and s.count("{") == 1
                vistos.append(s)
        assert len(vistos) == len(set(vistos))

    def test_el_dialogo_pide_la_consulta(self):
        m = self._modelo()
        d = m["dialog"]["intents"][0]
        assert d["name"] == alexa.INTENT and d["slots"][0]["name"] == alexa.SLOT
        assert d["slots"][0]["prompts"]["elicitation"] in {p["id"] for p in m["prompts"]}

    def test_el_manifiesto_no_lleva_datos(self):
        with open(os.path.join(RAIZ, "alexa", "skill.json"), encoding="utf-8") as f:
            m = json.load(f)["manifest"]
        assert m["apis"]["custom"]["endpoint"]["uri"] == "https://<TU-BACKEND>/alexa"
