"""Jarvis en un Echo: la lógica pura del skill de Alexa («Alexa, abre Jarvis»).

Aquí vive lo que no necesita red ni al resto del backend: comprobar que la petición la
firma Amazon, sacar de ella lo que se ha dicho y montar la respuesta. El enganche (el turno,
la espera y la confirmación) está en «JARVIS EN EL ECHO» de `main.py`. Ver `docs/ALEXA.md`.

La puerta `/alexa` es pública y sin token, porque Alexa no sabe mandar uno: quien la cierra
es la firma (`comprobar_firma`), la hora, el id del skill y la lista de Echo admitidos.
"""
import base64
import binascii
import functools
import html
import posixpath
import re
import warnings
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import certifi
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.verification import PolicyBuilder, Store, VerificationError

DOMINIO_FIRMA = "echo-api.amazon.com"
# Lo que exige Amazon: más allá de esto, la petición puede ser una grabada y repetida.
TOLERANCIA_S = 150
INTENT = "ConsultaIntent"
SLOT = "consulta"
MAX_DICHO = 2500          # caracteres: unos tres minutos hablando, y ya es demasiado


class PeticionInvalida(Exception):
    """La petición no es de Amazon, o no es para este skill. Se contesta 400."""


# ── La firma ──────────────────────────────────────────────────────────────────

def url_certificado(url: str) -> str:
    """La URL del certificado, normalizada, si es de las de Amazon. Si no, lanza: bajar lo
    que diga una cabecera sin mirarla sería dejar que cualquiera elija a dónde llamamos."""
    url = url or ""
    if len(url) > 500 or re.search(r"[\s\\%@\x00-\x1f]", url):
        raise PeticionInvalida("URL de certificado rara")
    try:
        p = urlsplit(url)
        puerto = p.port
    except ValueError as e:
        raise PeticionInvalida("URL de certificado ilegible") from e
    ruta = posixpath.normpath(p.path or "/")
    if (p.scheme.lower() != "https" or (p.hostname or "").lower() != "s3.amazonaws.com"
            or puerto not in (None, 443) or p.query or not ruta.startswith("/echo.api/")):
        raise PeticionInvalida("URL de certificado ajena")
    return f"https://s3.amazonaws.com{ruta}"


@functools.lru_cache(maxsize=1)
def _raices() -> Store:
    """Las raíces de certifi, una a una: alguna trae un número de serie que `cryptography`
    ya da por malo, y no puede tumbar a las demás."""
    with open(certifi.where(), "rb") as f:
        bloques = re.findall(rb"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----",
                             f.read(), re.S)
    buenas = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for bloque in bloques:
            try:
                buenas.append(x509.load_pem_x509_certificate(bloque))
            except ValueError:
                continue
    return Store(buenas)


def comprobar_cadena(pem: bytes, ahora: datetime, raices: Store | None = None) -> x509.Certificate:
    """El certificado con el que se firma, comprobado: vigente, para `echo-api.amazon.com` y
    con una cadena que llega a una raíz conocida."""
    try:
        cadena = x509.load_pem_x509_certificates(pem)
        (PolicyBuilder().store(raices or _raices()).time(ahora)
         .build_server_verifier(x509.DNSName(DOMINIO_FIRMA))
         .verify(cadena[0], cadena[1:]))
    except (ValueError, VerificationError) as e:
        raise PeticionInvalida("certificado no válido") from e
    return cadena[0]


def comprobar_firma(cuerpo: bytes, firma_b64: str, certificado: x509.Certificate) -> None:
    clave = certificado.public_key()
    if not isinstance(clave, rsa.RSAPublicKey):
        raise PeticionInvalida("certificado sin clave RSA")
    try:
        firma = base64.b64decode(firma_b64 or "", validate=True)
        clave.verify(firma, cuerpo, padding.PKCS1v15(), hashes.SHA256())
    except (binascii.Error, ValueError, InvalidSignature) as e:
        raise PeticionInvalida("firma no válida") from e


def comprobar_hora(marca, ahora: datetime) -> None:
    try:
        cuando = datetime.fromisoformat(str(marca).replace("Z", "+00:00"))
    except ValueError as e:
        raise PeticionInvalida("sin hora") from e
    if cuando.tzinfo is None:
        cuando = cuando.replace(tzinfo=timezone.utc)
    if abs(ahora - cuando) > timedelta(seconds=TOLERANCIA_S):
        raise PeticionInvalida("petición caducada")


# ── Lo que se ha dicho ────────────────────────────────────────────────────────

# `AMAZON.SearchQuery` obliga a que la frase suelta lleve una palabra de arranque, y esa
# palabra NO llega en el slot: «qué tengo mañana» llega como «tengo mañana». Un intent por
# arranque, y aquí se le devuelve. Tienen que ser los mismos que los del modelo
# (`alexa/interactionModels/custom/es-ES.json`): lo comprueba `test_alexa.py`.
ARRANQUES = {
    INTENT: "",
    "QueIntent": "qué", "CualIntent": "cuál", "CuantoIntent": "cuánto",
    "CuandoIntent": "cuándo", "ComoIntent": "cómo", "DondeIntent": "dónde",
    "QuienIntent": "quién", "PonIntent": "pon", "DimeIntent": "dime",
    "MandaIntent": "manda", "ApuntaIntent": "apunta", "RecuerdameIntent": "recuérdame",
    "EnciendeIntent": "enciende", "ApagaIntent": "apaga", "BuscaIntent": "busca",
    "TengoIntent": "tengo", "LeeIntent": "lee",
}


def _dict(x) -> dict:
    return x if isinstance(x, dict) else {}


def leer(peticion: dict) -> dict:
    """Lo que importa de la petición. Nada de aquí se fía de que los campos estén."""
    pet = _dict(peticion.get("request"))
    sistema = _dict(_dict(peticion.get("context")).get("System"))
    sesion = _dict(peticion.get("session"))
    app = (_dict(sistema.get("application")).get("applicationId")
           or _dict(sesion.get("application")).get("applicationId") or "")
    intent = _dict(pet.get("intent"))
    nombre = str(intent.get("name") or "")
    valor = _dict(_dict(intent.get("slots")).get(SLOT)).get("value")
    texto = str(valor or "").strip()
    if texto and ARRANQUES.get(nombre):
        texto = f"{ARRANQUES[nombre]} {texto}"
    return {
        "tipo": str(pet.get("type") or ""), "id": str(pet.get("requestId") or ""),
        "hora": pet.get("timestamp"), "intent": nombre, "texto": texto,
        "skill": str(app), "sesion": str(sesion.get("sessionId") or ""),
        "aparato": str(_dict(sistema.get("device")).get("deviceId") or ""),
        "persona": str(_dict(sistema.get("person")).get("personId") or ""),
        "api": str(sistema.get("apiEndpoint") or ""),
        "token": str(sistema.get("apiAccessToken") or ""),
    }


def _llano(texto: str) -> str:
    t = (texto or "").lower().translate(str.maketrans("áéíóúü", "aeiouu"))
    t = re.sub(r"[^\w\s]", " ", t)
    return " ".join(re.sub(r"\b(jarvis|senor|por favor)\b", " ", t).split())


_ADIOS = frozenset((
    "adios", "hasta luego", "hasta manana", "gracias", "muchas gracias", "nada", "nada mas",
    "eso es todo", "ya esta", "no gracias", "nada gracias", "nada mas gracias",
    "eso es todo gracias", "no nada", "no nada mas", "cierra", "sal", "callate", "buenas noches"))


def se_despide(texto: str) -> bool:
    return _llano(texto) in _ADIOS


# ── La respuesta ──────────────────────────────────────────────────────────────

def recortar(texto: str, tope: int = MAX_DICHO) -> str:
    texto = " ".join((texto or "").split())
    if len(texto) <= tope:
        return texto
    corte = texto[:tope]
    fin = max(corte.rfind(s) for s in (". ", "? ", "! "))
    return corte[:fin + 1] if fin > tope // 2 else corte.rsplit(" ", 1)[0] + "…"


def ssml(texto: str, voz: str = "") -> str:
    """ESCAPADO, como en `_ssml` de main.py: lo escribe el modelo, y un `<audio src=…>`
    colado haría sonar en el Echo lo que hubiera en una URL ajena."""
    dentro = html.escape(recortar(texto), quote=False)
    if voz:
        dentro = f'<voice name="{html.escape(voz, quote=True)}">{dentro}</voice>'
    return f"<speak>{dentro}</speak>"


def _habla(texto: str, voz: str) -> dict:
    return {"type": "SSML", "ssml": ssml(texto, voz)}


def seguir(texto: str, voz: str = "", insistir: str = "¿Algo más, señor?") -> dict:
    """Dice `texto` y deja el micro abierto. `Dialog.ElicitSlot` es lo que permite que lo
    siguiente sea una frase cualquiera, sin palabra de arranque; `updatedIntent` lo lleva
    siempre a `ConsultaIntent` con el slot vacío, venga de donde venga."""
    return {"version": "1.0", "response": {
        "outputSpeech": _habla(texto, voz),
        "reprompt": {"outputSpeech": _habla(insistir, voz)},
        "shouldEndSession": False,
        "directives": [{
            "type": "Dialog.ElicitSlot", "slotToElicit": SLOT,
            "updatedIntent": {"name": INTENT, "confirmationStatus": "NONE", "slots": {
                SLOT: {"name": SLOT, "confirmationStatus": "NONE"}}}}]}}


def terminar(texto: str = "", voz: str = "") -> dict:
    respuesta: dict = {"shouldEndSession": True}
    if texto:
        respuesta["outputSpeech"] = _habla(texto, voz)
    return {"version": "1.0", "response": respuesta}


VACIA = {"version": "1.0", "response": {}}      # a un SessionEndedRequest no se le habla


def api_de_alexa(url: str) -> str:
    """La base de la API de Alexa que trae la petición, si es suya. `""` si no."""
    url = (url or "").rstrip("/")
    return url if re.fullmatch(r"https://api(\.[a-z]{2})?\.amazonalexa\.com", url) else ""


def progresiva(id_peticion: str, texto: str, voz: str = "") -> dict:
    """«Miro la agenda», mientras la respuesta de verdad se piensa."""
    return {"header": {"requestId": id_peticion},
            "directive": {"type": "VoicePlayer.Speak", "speech": ssml(texto, voz)}}
