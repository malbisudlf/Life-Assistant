"""El teléfono de una cuenta (docs/CUENTAS.md, «Su teléfono»).

Prepara `~/cuentas/<cuenta>/telefono/`: los puertos, las llaves, la extensión y lo que sabe de sí
mismo el Jarvis que descuelga. Las piezas son las de la principal (`telefono/claude-phone/`); lo
que cambia es de quién es la voz, a qué backend pregunta y **a quién le coge el teléfono**: solo a
la extensión de esa persona (`SOLO_LLAMAN`, parche 66).
"""
import json
import os
import re
import secrets
from pathlib import Path

import cuentas as c

EXTENSION_RE = re.compile(r"^[0-9]{2,8}$")
CREDENCIAL_RE = re.compile(r"^[A-Za-z0-9._@!%*+=:,;?~^-]{4,64}$")

# Lo que la voice-app usa de lo prestado: solo pasa si la cuenta lo tiene en su `backend.env`.
_DEL_BACKEND = ("OPENAI_API_KEY", "OIDO_URL", "OIDO_TOKEN", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION",
                "AZURE_SPEECH_VOICE", "VOZ_URL", "VOZ_TOKEN", "VOZ_VOZ", "FISH_AUDIO_API_KEY",
                "FISH_AUDIO_MODEL", "FISH_AUDIO_VOICE")
# Y lo que solo está en la voice-app de la principal: máquinas, no cuentas.
_DE_LA_MAQUINA = {"EXTERNAL_IP": "", "SIP_DOMAIN": "", "SIP_REGISTRAR": "", "SIP_REGISTRAR_PORT": "",
                  "SIP_TRUNK_HOST": "", "SIP_PROXY": "", "TTS_ORDEN": "voz", "VELOZ_URL": "oido"}

# Del RUNBOOK, lo que habla de la máquina, del repositorio o de una línea que esta cuenta no tiene.
_FUERA = ("Dónde estás", "La tele de la sala", "GitHub: solo mirar", "Llamada a tres",
          "Lo que conviene saber antes de diagnosticar", "Si el contexto trae AVERÍAS")


def claude_phone() -> Path:
    return Path(os.environ.get("CLAUDE_PHONE", Path.home() / ".claude-phone"))


def puertos(indice: int) -> dict:
    """Los de la cuenta número `indice` (0, 1…). Ninguno pisa los de la principal ni el RTP del SBC."""
    return {"HTTP_PORT": 3020 + indice, "WS_PORT": 3040 + indice, "PUENTE": 3420 + indice,
            "DRACHTIO_PORT": 9032 + indice, "DRACHTIO_SIP_PORT": 5170 + indice,
            "FREESWITCH_PORT": 8031 + indice, "FREESWITCH_SIP_PORT": 5190 + indice,
            "RTP_DESDE": 30200 + 100 * indice, "RTP_HASTA": 30298 + 100 * indice}


def runbook(texto: str, nombre: str) -> str:
    """El RUNBOOK de la principal, a nombre de otro y sin lo que no es suyo."""
    trozos = re.split(r"(?m)^(?=## )", texto)
    quedan = [t for t in trozos if not any(t.startswith(f"## {f}") for f in _FUERA)]
    quedan = [re.sub(r"\bMikel\b", nombre, t) for t in quedan]
    quedan[0] = (f"# Jarvis al teléfono\n\nEres Jarvis, el asistente de {nombre}. Estás **al teléfono**, "
                 "no en un terminal. Esto es lo que sabes y lo que puedes hacer.\n\n"
                 "Si este documento nombra una herramienta que no está en tu catálogo, es que esta "
                 "cuenta no la tiene: dilo en una frase, sin buscar otro camino.\n\n")
    return "".join(quedan)


def _escribir(ruta: Path, texto: str) -> None:
    tmp = ruta.with_name(ruta.name + ".tmp")
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8", newline="\n") as f:
        f.write(texto)
    os.replace(tmp, ruta)


def _env(d: dict) -> str:
    return "".join(f"{k}={v}\n" for k, v in d.items())


def preparar(cuenta: str, extension: str, auth: str, clave: str, suya: str) -> dict:
    """Escribe todo lo del teléfono y devuelve lo que tiene que saber su backend.

    `extension` es la de su Jarvis (con sus credenciales SIP) y `suya`, la de la persona."""
    carpeta = c.RAIZ / cuenta
    datos, env = c.leer_env(carpeta / "cuenta.env"), c.leer_env(carpeta / "backend.env")
    if not datos or not env:
        raise ValueError("No conozco esa cuenta")
    for x in (extension, suya):
        if not EXTENSION_RE.match(x):
            raise ValueError("Una extensión son solo números, como 11412")
    if extension == suya:
        raise ValueError("Son dos extensiones distintas: la de su Jarvis y la de la persona")
    if not (CREDENCIAL_RE.match(auth) and CREDENCIAL_RE.match(clave)):
        raise ValueError("Esas credenciales llevan algún signo raro: cópielas otra vez del 3CX")
    principal = c.leer_env(claude_phone() / ".env")
    if not principal.get("EXTERNAL_IP"):
        raise ValueError("No encuentro la centralita de la cuenta principal")
    ocupadas = {principal.get("SIP_EXTENSION")}
    for otra in c.cuentas():
        if otra != cuenta:
            v = c.leer_env(c.RAIZ / otra / "telefono" / "voice-app.env")
            ocupadas |= {v.get("SIP_EXTENSION"), v.get("SOLO_LLAMAN")}
    ocupadas |= set((principal.get("SOLO_LLAMAN") or "").split(","))
    if {extension, suya} & (ocupadas - {None, ""}):
        raise ValueError("Esa extensión ya es de otra cuenta")

    p = puertos(int(datos["PUERTO"]) - c.PUERTO_BASE)
    dir_ = carpeta / "telefono"
    viejo = c.leer_env(dir_ / "voice-app.env")
    llave = lambda k: viejo.get(k) or secrets.token_hex(24)
    mcp = env.get("JARVIS_MCP_TELEFONO_TOKEN") or secrets.token_hex(32)
    confirmar = env.get("TELEFONO_CONFIRMAR_TOKEN") or secrets.token_hex(32)
    backend = f"http://127.0.0.1:{datos['PUERTO']}"
    nombre = env.get("DUENO_NOMBRE", cuenta.capitalize())

    voz = {k: principal[k] for k, grupo in _DE_LA_MAQUINA.items()
           if principal.get(k) and (not grupo or env.get({"voz": "VOZ_URL", "oido": "OIDO_URL"}[grupo]))}
    voz |= {k: env[k] for k in _DEL_BACKEND if env.get(k)}
    voz |= {
        "DRACHTIO_HOST": "127.0.0.1", "DRACHTIO_PORT": p["DRACHTIO_PORT"],
        "DRACHTIO_SECRET": llave("DRACHTIO_SECRET"), "DRACHTIO_SIP_PORT": p["DRACHTIO_SIP_PORT"],
        # La contraseña de fábrica de la imagen; el puerto solo escucha en 127.0.0.1.
        "FREESWITCH_HOST": "127.0.0.1", "FREESWITCH_PORT": p["FREESWITCH_PORT"],
        "FREESWITCH_SECRET": principal.get("FREESWITCH_SECRET", ""),
        "SIP_EXTENSION": extension, "SIP_AUTH_ID": auth, "SIP_AUTH_USERNAME": auth, "SIP_AUTH_PASSWORD": clave,
        "SOLO_LLAMAN": suya,
        "CLAUDE_API_URL": f"http://127.0.0.1:{p['PUENTE']}", "LECTURA_URL": backend,
        "LECTURA_TOKEN": mcp, "CONFIRMAR_TOKEN": confirmar,
        "HTTP_PORT": p["HTTP_PORT"], "WS_PORT": p["WS_PORT"], "AUDIO_DIR": "/app/audio",
        "MAX_CONVERSATION_TURNS": 10, "OUTBOUND_RING_TIMEOUT": 30,
        # Ni se graban sus llamadas ni se guarda su voz para entrenar el oído de nadie.
        "GRABAR": 0, "CORPUS": 0,
    }
    for d in (dir_, dir_ / "config", dir_ / "audio"):
        d.mkdir(mode=0o700, exist_ok=True)
    _escribir(dir_ / "voice-app.env", _env(voz))
    _escribir(dir_ / "compose.env", _env({
        "CUENTA": cuenta, "DIR": carpeta.as_posix(),
        "EXTERNAL_IP": principal["EXTERNAL_IP"], "DRACHTIO_SECRET": voz["DRACHTIO_SECRET"],
        **{k: p[k] for k in ("DRACHTIO_PORT", "DRACHTIO_SIP_PORT", "FREESWITCH_PORT", "FREESWITCH_SIP_PORT",
                             "RTP_DESDE", "RTP_HASTA")}}))
    _escribir(dir_ / "puente.env", _env({
        "PORT": p["PUENTE"], "HOST": "127.0.0.1", "CONTEXTO_URL": backend,
        "PATH": f"{(Path.home() / '.local/bin').as_posix()}:/usr/local/bin:/usr/bin:/bin"}))
    _escribir(dir_ / "config" / "devices.json", json.dumps({extension: {
        "name": "Jarvis", "extension": extension, "authId": auth, "password": clave, "voiceId": "",
        "prompt": f"Eres Jarvis, el asistente de {nombre}. Respuestas de menos de 40 palabras."}}, ensure_ascii=False))
    _escribir(dir_ / ".mcp.json", json.dumps({"mcpServers": {"life-assistant-telefono": {
        "type": "http", "url": f"{backend}/mcp/telefono", "headers": {"Authorization": f"Bearer {mcp}"}}}}))
    texto = (c.REPO / "telefono" / "RUNBOOK.md").read_text(encoding="utf-8")
    _escribir(dir_ / "CLAUDE.md", runbook(texto, nombre))
    return {"TELEFONO_URL": f"http://172.17.0.1:{p['HTTP_PORT']}", "TELEFONO_EXTENSION": suya,
            "JARVIS_MCP_TELEFONO_TOKEN": mcp, "TELEFONO_CONFIRMAR_TOKEN": confirmar, "TERCEROS_LLAMADAS": "0"}
