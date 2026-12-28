#!/usr/bin/env python3
"""Las cuentas de Jarvis: una copia entera por persona (docs/CUENTAS.md).

    python3 cuentas/cuentas.py crear jon --nombre Jon [--comparte voz,oido]
    python3 cuentas/cuentas.py comprobar [jon]
    python3 cuentas/cuentas.py esquema > esquema.sql
    python3 cuentas/cuentas.py telegram jon

`crear` reserva puertos y escribe `~/cuentas/<cuenta>/` con llaves nuevas. `comprobar` es lo
que sostiene la separación: compara los `.env` de todas las cuentas y falla si dos comparten
una base de datos, una llave o una identidad. `desplegar.sh` no levanta una cuenta que no la
pase. Ningún valor secreto sale por pantalla: solo nombres de variables.

Solo biblioteca estándar: corre en `caja` sin entorno.
"""
import argparse
import json
import os
import re
import secrets
import sys
import urllib.request
from pathlib import Path

REPO   = Path(__file__).resolve().parent.parent
RAIZ   = Path(os.environ.get("CUENTAS_DIR", Path.home() / "cuentas"))
STACK  = Path(os.environ.get("STACK", Path.home() / "stack"))
DOMINIO = os.environ.get("CUENTAS_DOMINIO", "lifeassistantbackend.bid")
PRINCIPAL = "principal"

CUENTA_RE = re.compile(r"^[a-z][a-z0-9]{1,19}$")
# Los subdominios y proyectos que ya existen con otro uso.
_ENTIDAD = re.compile(r"^[a-z_]{1,32}\.[a-z0-9_]{1,64}$")
RESERVADAS = {"principal", "api", "moodle", "www", "stack"}

PUERTO_BASE, PUERTO_CHAT_BASE, PUERTO_VIDA_BASE = 8101, 3351, 8781

# Lo que se puede compartir sin mezclar a nadie: máquinas y servicios que calculan y no
# recuerdan. Lo paga (o lo aguanta) la cuenta principal, así que se pide a propósito.
GRUPOS_COMPARTIBLES = {
    "openai":  ("OPENAI_API_KEY",),
    "voz":     ("FISH_AUDIO_API_KEY", "FISH_AUDIO_MODEL", "FISH_AUDIO_VOICE", "AZURE_SPEECH_KEY",
                "AZURE_SPEECH_REGION", "AZURE_SPEECH_VOICE", "VOZ_URL", "VOZ_TOKEN", "VOZ_VOZ"),
    "oido":    ("OIDO_URL", "OIDO_TOKEN"),
    "vision":  ("VISION_URL", "VISION_CLAVE"),
    "qwen":    ("JACOBO_URL", "JACOBO_CLAVE", "JACOBO_RANURA_FONDO"),
    "mapas":   ("GOOGLE_MAPS_API_KEY",),
    "web":     ("TAVILY_API_KEY",),
    # La app registrada en Azure, no la cuenta: cada uno inicia sesión con la suya, y sus
    # tokens van a su base de datos. Hay que añadirle la REDIRECT_URI de la cuenta.
    "outlook": ("CLIENT_ID", "CLIENT_SECRET", "TENANT_ID"),
    # El servidor de pelis es de la casa. El usuario de Jellyfin NO entra aquí.
    "pelis":   ("JELLYFIN_URL", "JELLYFIN_API_KEY", "RADARR_URL", "RADARR_API_KEY", "RADARR_PERFIL",
                "SONARR_URL", "SONARR_API_KEY", "SONARR_PERFIL"),
}
COMPARTIBLES = {v for grupo in GRUPOS_COMPARTIBLES.values() for v in grupo}

# Lo que identifica a alguien o abre algo suyo. Se mira por nombre, y por lo mismo una
# variable nueva que se llame como un secreto entra sola.
_IDENTIDAD = re.compile(
    r"(TOKEN|KEY|KEY_PATH|SECRET|PASSWORD|CLAVE|CONTRASENA|CONTRASENA_APP|CHAT_ID|USUARIO|USER|USER_ID)$"
    r"|^(SUPABASE_URL|BACKEND_URL|VIDA_URL|PC_MCP_URL|JARVIS_CLAUDE_URL|REDIRECT_URI|FRONTEND_URL|BRIEF_TO"
    r"|MI_MOVIL|MOVIL_NOTIFY|GARAJE_MOVIL|GARAJE_PEDIR_UBICACION|PC_AGENT_ID|SECRET_KEY"
    r"|ENABLE_BANKING_APPLICATION_ID|ENABLE_BANKING_PRIVATE_KEY|DUENO_ECHO|SALUD_FAMILIA)$")

# Lo que manda en la máquina, en el código o en la casa entera, o enseña a la familia. Es de
# la cuenta principal y no se presta.
PROHIBIDAS = {
    "DESPLIEGUE_DIR", "PC_DIR", "CAJA_DIR", "GEMELO_DIR", "TALLER_RESUMENES_DIR", "TALLER_TOKEN",
    "GARAJE_SCRIPT", "FRIGATE_URL", "FRIGATE_CLAVE", "FRIGATE_MANDO_URL", "FRIGATE_MANDO_TOKEN",
    "DEPLOY_GITHUB_TOKEN", "ARREGLO_FIRE_TOKEN", "SESION_FIRE_TOKEN", "ROUTER_TOKEN",
    "PROGRAMADOR_TOKEN", "PROMETHEUS_URL", "SALUD_FAMILIA", "JACOBO_NOCHE_TOKEN",
}
_DE_TODOS = {"sensor", "binary_sensor", "device_tracker", "person", "notify"}
_DELICADO = {"lock", "alarm_control_panel", "cover", "camera"}


# ── Leer ─────────────────────────────────────────────────────────────────────

def leer_env(ruta: Path) -> dict:
    """Un `.env` como lo lee Compose: `CLAVE=valor`, sin las vacías ni los comentarios."""
    if not ruta.is_file():
        return {}
    fuera = {}
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", linea)
        if m:
            valor = m[2].strip()
            if len(valor) > 1 and valor[0] == valor[-1] and valor[0] in "\"'":
                valor = valor[1:-1]
            if valor:
                fuera[m[1]] = valor
    return fuera


def cuentas() -> list:
    if not RAIZ.is_dir():
        return []
    return sorted(d.name for d in RAIZ.iterdir() if (d / "cuenta.env").is_file())


# ── Comprobar que nada se mezcla ─────────────────────────────────────────────

def comprobar(cuenta: str, env: dict, otras: dict, carpeta: Path = None) -> tuple:
    """(errores, avisos) de una cuenta frente a `otras` ({nombre: env}). Pura si no hay carpeta."""
    errores, avisos = [], []
    if env.get("CUENTA") != cuenta:
        errores.append(f"CUENTA no es «{cuenta}»: no sabría que no es la principal")
    for falta in ("DUENO_NOMBRE", "SECRET_KEY", "DASHBOARD_PASSWORD", "SUPABASE_URL", "SUPABASE_KEY"):
        if not env.get(falta):
            errores.append(f"falta {falta}")
    for v in sorted(PROHIBIDAS & set(env)):
        errores.append(f"{v} es solo de la cuenta principal")

    for otra, suyo in otras.items():
        # Por valor y no solo por nombre: el mismo token con otro nombre es el mismo token.
        valores = {}
        for k, v in suyo.items():
            valores.setdefault(v.rstrip("/"), k)
        for k, v in sorted(env.items()):
            if not _IDENTIDAD.search(k) or v.rstrip("/") not in valores:
                continue
            donde = valores[v.rstrip("/")]
            if k in COMPARTIBLES:
                avisos.append(f"{k} es la de «{otra}» (compartida: lo que gaste lo paga esa cuenta)")
            elif k == donde or len(v) >= 12:
                # Los valores cortos («1», un usuario) solo cuentan con el mismo nombre.
                errores.append(f"{k} vale lo mismo que {donde} de «{otra}»")

    permitida = [p.strip().lower() for p in env.get("CASA_PERMITIDA", "").split(",") if p.strip()]
    for p in permitida:
        dominio, _, nombre = p.partition(".")
        if not nombre or "*" in dominio or "?" in dominio or "[" in dominio:
            errores.append(f"CASA_PERMITIDA: «{p}» no dice de qué tipo de aparato (p. ej. light.cuarto_*)")
        elif dominio in ("device_tracker", "person") or (dominio in _DE_TODOS and nombre[0] in "*?["):
            # Ahí están dónde anda cada uno, sus móviles y sus baterías.
            errores.append(f"CASA_PERMITIDA: «{p}» enseñaría lo de otras personas de la casa")
        elif dominio in _DELICADO:
            avisos.append(f"CASA_PERMITIDA deja tocar o ver «{p}»: puertas, alarma o cámaras")
        elif nombre == "*":
            avisos.append(f"CASA_PERMITIDA: «{p}» son TODOS los de la casa, no solo los suyos")
    if env.get("HA_TOKEN") and not permitida:
        avisos.append("hay HA_TOKEN pero no CASA_PERMITIDA: no verá nada de la casa")

    if carpeta and os.name == "posix":
        for f in [carpeta, *carpeta.glob("*.env")]:
            if f.stat().st_mode & 0o077:
                errores.append(f"{f.name} lo puede leer cualquiera de la máquina (chmod go-rwx)")
    return errores, avisos


def comprobar_todas(solo: str = "") -> int:
    todas = {c: leer_env(RAIZ / c / "backend.env") for c in cuentas()}
    if solo and solo not in todas:
        print(f"No hay ninguna cuenta «{solo}» en {RAIZ}")
        return 1
    ref = {**todas, PRINCIPAL: leer_env(STACK / "backend.env")}
    if not ref[PRINCIPAL]:
        # Sin con qué comparar, un «todo bien» sería mentira.
        print(f"No encuentro el backend.env de la cuenta principal en {STACK}")
        return 1
    mal = 0
    for c in ([solo] if solo else todas):
        errores, avisos = comprobar(c, todas[c], {k: v for k, v in ref.items() if k != c}, RAIZ / c)
        print(f"{c}: {'NO está separada' if errores else 'separada'}")
        for e in errores:
            print(f"  ERROR  {e}")
        for a in avisos:
            print(f"  aviso  {a}")
        mal += bool(errores)
    return 1 if mal else 0


# ── Crear ────────────────────────────────────────────────────────────────────

def puerto_libre(base: int, clave: str) -> int:
    usados = {int(leer_env(RAIZ / c / "cuenta.env").get(clave, 0)) for c in cuentas()}
    while base in usados:
        base += 1
    return base


def plantillas(cuenta: str, nombre: str, puertos: tuple, compartido: dict) -> dict:
    """{fichero: contenido} de una cuenta nueva. Las llaves se generan aquí y no se repiten."""
    puerto, puerto_chat, puerto_vida = puertos
    llave = lambda: secrets.token_hex(32)
    poll, chat, mcp, puente, vida = (llave() for _ in range(5))
    url = f"https://{cuenta}.{DOMINIO}"
    web = f"https://jarvis-{cuenta}.vercel.app"
    prestado = "\n".join(f"{k}={v}" for k, v in compartido.items())
    backend = f"""\
# Jarvis de {nombre}. Lo escribió `cuentas.py crear`; el catálogo entero de variables está en
# backend/.env.example. Lo vacío está apagado. Tras cambiarlo: cuentas/desplegar.sh {cuenta}
CUENTA={cuenta}
DUENO_NOMBRE={nombre}

# ── Llaves propias, ya generadas ──
SECRET_KEY={llave()}
DASHBOARD_PASSWORD={secrets.randbelow(10**10):010d}
HA_POLL_TOKEN={poll}
HEALTH_INGEST_TOKEN={llave()}
BRIEF_TOKEN={llave()}
AGENT_TOKEN={llave()}
JARVIS_TOKEN={llave()}
CUENTA_TOKEN={llave()}

# ── Su base de datos (un proyecto de Supabase SUYO). Sin esto no se despliega ──
SUPABASE_URL=
SUPABASE_KEY=

# ── Dónde vive ──
BACKEND_URL={url}
FRONTEND_URL={web}
CORS_ORIGINS={web}
REDIRECT_URI={url}/auth/callback
PC_AGENT_ID=pc-{cuenta}
HOME_ADDRESS=
# Su PC se enlaza él, con la línea que da el asistente de alta.
PC_ENLACE=1

# ── Su Claude (cuentas/jarvis-claude@.service). Se enciende con JARVIS_MOTOR_CHAT=claude ──
JARVIS_MOTOR_CHAT=
JARVIS_CLAUDE_URL=http://172.17.0.1:{puerto_chat}
JARVIS_CLAUDE_TOKEN={chat}
JARVIS_MCP_CHAT_TOKEN={mcp}

# ── Su Telegram: su bot (BotFather) y su chat. Los avisos le llegan por ahí ──
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
TELEGRAM_WEBHOOK_SECRET={llave()}
AVISOS_TELEGRAM=1

# ── Sus archivos, correo y calendario (él inicia sesión con SU cuenta de Microsoft) ──
ONEDRIVE=1
CORREO_LEER=1
TAREAS_TODO=1
CUMPLES=1

# ── Su índice (compose.vida.yaml, en jacobo). VIDA_URL=http://<jacobo>:{puerto_vida} ──
VIDA_URL=
VIDA_TOKEN={vida}

# ── Su WhatsApp. Al vincularlo: WHATSAPP_PUENTE_URL=http://whatsapp:8090 ──
WHATSAPP_PUENTE_URL=
WHATSAPP_PUENTE_TOKEN={puente}

# ── La casa: SOLO lo que ponga la lista. El token, de un usuario de HA propio y sin admin ──
HA_URL=
HA_TOKEN=
CASA_PERMITIDA=
DUENO_ECHO=

# ── Costumbres de la cuenta principal, o vigías de la máquina: aquí, apagadas ──
PLAN_ENTRENO=
PARKING_MUESTREO=0
AGENDA_RARA=0
JACOBO_NOCHE=0
VIGIA_SERVICIOS=0
VIGILANTE=0
INFORME_SEMANAL=0
RELOJ_AVISO=0
"""
    if prestado:
        backend += f"\n# ── Prestado por la cuenta principal (--comparte) ──\n{prestado}\n"
    return {
        "backend.env": backend,
        "cuenta.env": (f"CUENTA={cuenta}\nPUERTO={puerto}\nPUERTO_CHAT={puerto_chat}\n"
                       f"PUERTO_VIDA={puerto_vida}\nDIR={(RAIZ / cuenta).as_posix()}\n"),
        "reloj.env": f"HA_POLL_TOKEN={poll}\n",
        "whatsapp.env": f"PUENTE_TOKEN={puente}\n",
        "chat.env": (f"DUENO_NOMBRE={nombre}\nJARVIS_CLAUDE_TOKEN={chat}\nJARVIS_MCP_CHAT_TOKEN={mcp}\n"
                     f"JARVIS_MCP_URL=http://127.0.0.1:{puerto}/mcp/chat\n"
                     f"JARVIS_CLAUDE_HOST=172.17.0.1\nJARVIS_CLAUDE_PUERTO={puerto_chat}\n"
                     f"CLAUDE_BIN={(Path.home() / '.local/bin/claude').as_posix()}\n"),
        "vida.env": f"CUENTA={cuenta}\nVIDA_PUERTO={puerto_vida}\nVIDA_TOKEN={vida}\n",
    }


def crear(cuenta: str, nombre: str, comparte: list) -> int:
    if not CUENTA_RE.match(cuenta) or cuenta in RESERVADAS:
        print("El nombre corto va en minúsculas, sin espacios ni acentos, y no puede ser uno reservado")
        return 1
    if not re.fullmatch(r"[^\W\d_][\w '.-]{0,39}", nombre):
        print("Ese nombre no me vale: letras, espacios, guiones o apóstrofos")
        return 1
    raros = set(comparte) - set(GRUPOS_COMPARTIBLES)
    if raros:
        print(f"No sé compartir {', '.join(sorted(raros))}. Puedo: {', '.join(GRUPOS_COMPARTIBLES)}")
        return 1
    carpeta = RAIZ / cuenta
    if carpeta.exists():
        print(f"{carpeta} ya existe. No la toco: ahí están sus llaves y sus datos")
        return 1
    principal = leer_env(STACK / "backend.env")
    prestado = {v: principal[v] for g in comparte for v in GRUPOS_COMPARTIBLES[g] if v in principal}
    puertos = (puerto_libre(PUERTO_BASE, "PUERTO"), puerto_libre(PUERTO_CHAT_BASE, "PUERTO_CHAT"),
               puerto_libre(PUERTO_VIDA_BASE, "PUERTO_VIDA"))
    ficheros = plantillas(cuenta, nombre, puertos, prestado)

    os.umask(0o077)
    RAIZ.mkdir(parents=True, exist_ok=True)
    carpeta.mkdir(mode=0o700)
    # Antes del primer `up`: si no existen, los crea Docker, de root.
    for sub in ("datos", "whatsapp", "chat", "claude"):
        (carpeta / sub).mkdir(mode=0o700)
    for f, texto in ficheros.items():
        with open(os.open(carpeta / f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w",
                  encoding="utf-8", newline="\n") as salida:
            salida.write(texto)
    print(f"Creada {carpeta} (puerto {puertos[0]}). Falta rellenar SUPABASE_URL y SUPABASE_KEY en su "
          f"backend.env;\nsu contraseña del dashboard está ahí. El resto de pasos, en docs/CUENTAS.md.")
    return 0


# ── El esquema y el webhook ──────────────────────────────────────────────────

# El nombre dice el día y no el orden dentro del día: esta añade una columna a una tabla que
# crea otra de la misma fecha que va detrás en el alfabeto.
_DETRAS_DE = {"20260824_etf_aportaciones_hora": "20260824_etf_cartera"}


def migraciones() -> list:
    ficheros = {f.stem: f for f in sorted((REPO / "supabase" / "migrations").glob("*.sql"))}
    orden = [n for n in ficheros if n not in _DETRAS_DE]
    for tarde, antes in _DETRAS_DE.items():
        orden.insert(orden.index(antes) + 1, tarde)
    return [ficheros[n] for n in orden]


# Los proyectos nuevos de Supabase ya no dan permiso a la API sobre lo que se crea por SQL: ni la
# llave secreta ve las tablas (403, código 42501). Solo a `service_role`; las públicas, a nada.
PERMISOS = """grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
"""


def esquema() -> str:
    """Todas las migraciones en orden, para el editor SQL de un proyecto vacío. En una
    transacción: o entra entero o no entra nada."""
    trozos = ["-- El esquema de una cuenta nueva: supabase/migrations/ en orden.\n"
              "-- SOLO para un proyecto de Supabase recién creado.\nbegin;\n"]
    for f in migraciones():
        trozos.append(f"\n-- ══ {f.stem} ══\n{f.read_text(encoding='utf-8').rstrip()}\n"
                      "insert into public.migraciones_aplicadas (nombre) "
                      f"values ('{f.stem}') on conflict (nombre) do nothing;\n"
                      if f.stem >= "20260910_migraciones_aplicadas" else
                      f"\n-- ══ {f.stem} ══\n{f.read_text(encoding='utf-8').rstrip()}\n")
    return "".join(trozos) + f"\n-- ══ permisos ══\n{PERMISOS}\ncommit;\n"


def telegram(cuenta: str) -> int:
    """Le dice a Telegram dónde está el backend de esta cuenta."""
    env = leer_env(RAIZ / cuenta / "backend.env")
    if not (env.get("TELEGRAM_BOT_TOKEN") and env.get("TELEGRAM_WEBHOOK_SECRET")):
        print("Falta TELEGRAM_BOT_TOKEN en su backend.env")
        return 1
    if env["TELEGRAM_BOT_TOKEN"] == leer_env(STACK / "backend.env").get("TELEGRAM_BOT_TOKEN"):
        # Un bot tiene UN webhook: esto dejaría mudo al de la principal.
        print("Ese bot es el de la cuenta principal")
        return 1
    cuerpo = json.dumps({"url": f"https://{cuenta}.{DOMINIO}/telegram/webhook",
                         "secret_token": env["TELEGRAM_WEBHOOK_SECRET"],
                         "allowed_updates": ["message", "callback_query"],
                         "drop_pending_updates": True}).encode()
    peticion = urllib.request.Request(
        f"https://api.telegram.org/bot{env['TELEGRAM_BOT_TOKEN']}/setWebhook", data=cuerpo,
        headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(peticion, timeout=20) as r:
            bien = bool(json.load(r).get("ok"))
    except (OSError, ValueError) as e:      # sin el texto: la URL lleva el token
        print(f"Telegram no lo ha aceptado ({type(e).__name__})")
        return 1
    print("Webhook puesto" if bien else "Telegram no lo ha aceptado")
    return 0 if bien else 1


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Las cuentas de Jarvis (docs/CUENTAS.md)")
    sub = p.add_subparsers(dest="orden", required=True)
    c = sub.add_parser("crear")
    c.add_argument("cuenta")
    c.add_argument("--nombre", required=True)
    c.add_argument("--comparte", default="", help=", ".join(GRUPOS_COMPARTIBLES))
    sub.add_parser("comprobar").add_argument("cuenta", nargs="?", default="")
    sub.add_parser("esquema")
    sub.add_parser("telegram").add_argument("cuenta")
    a = p.parse_args(argv)
    if a.orden == "crear":
        return crear(a.cuenta, a.nombre.strip(), [g.strip() for g in a.comparte.split(",") if g.strip()])
    if a.orden == "comprobar":
        return comprobar_todas(a.cuenta)
    if a.orden == "telegram":
        return telegram(a.cuenta)
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.stdout.write(esquema())
    return 0


if __name__ == "__main__":
    sys.exit(main())
