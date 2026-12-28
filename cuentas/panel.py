#!/usr/bin/env python3
"""El asistente para dar de alta una cuenta de Jarvis, con botones (docs/CUENTAS.md).

Una página que lleva de la mano los pasos: base de datos, dirección, Telegram, Claude, Outlook,
su PC, su índice, WhatsApp, la casa y el dashboard. Cada paso se pone en verde cuando de verdad
funciona, no cuando se ha rellenado. Todo lo que hace lo hace con `cuentas.py`, `desplegar.sh` y
Docker: quien prefiera la terminal llega al mismo sitio.

Corre en `caja` como servicio de usuario (`cuentas/instalar-panel.sh`), porque crea carpetas y
contenedores. Eso lo hace delicado, y de ahí sus reglas:

- **Solo escucha en 127.0.0.1**, y sale por `tailscale serve`: HTTPS, y solo en la tailnet.
- **Pide la contraseña del dashboard de la cuenta principal**, con espera creciente al fallar.
- **Ningún secreto vuelve al navegador**, salvo los dos que hay que darle a la persona
  (`SE_PUEDEN_VER`) y solo al pulsar «ver».
- **Nada de lo que llega se ejecuta**: las órdenes son listas fijas, y la cuenta tiene que existir.
- **Lo que se guarda pasa antes por `cuentas.comprobar`**: una llave de otra cuenta se rechaza ahí.

Solo biblioteca estándar.
"""
import hmac
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cuentas as c  # noqa: E402
import telefono  # noqa: E402

PUERTO      = int(os.environ.get("PANEL_PUERTO", "3360"))
JACOBO      = os.environ.get("PANEL_JACOBO", "jacobo")          # el nombre de `ssh`
CLAUDE_BIN  = os.environ.get("CLAUDE_BIN", str(Path.home() / ".local/bin/claude"))
SESION_S    = 12 * 3600
MAX_CUERPO  = 64 * 1024
SE_PUEDEN_VER = ("DASHBOARD_PASSWORD", "HEALTH_INGEST_TOKEN")


class Mal(Exception):
    """Lo que ha ido mal, dicho para quien está mirando la página."""


# ── Órdenes y trabajos ───────────────────────────────────────────────────────

def correr(args: list, espera: int = 30, env: dict = None, entrada: str = None) -> tuple:
    """(código, salida). Sin shell nunca."""
    try:
        r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=espera, env={**os.environ, **(env or {})}, input=entrada)
        return r.returncode, (r.stdout + r.stderr)
    except subprocess.TimeoutExpired:
        return 124, "ha tardado demasiado"
    except OSError as e:
        return 127, type(e).__name__


class Trabajo:
    """Lo largo (construir, desplegar), de uno en uno y con lo que va diciendo a la vista."""

    def __init__(self):
        self._cerrojo = threading.Lock()
        self.titulo, self.lineas, self.activo, self.bien = "", [], False, None

    def lanzar(self, titulo: str, fn) -> None:
        with self._cerrojo:
            if self.activo:
                raise Mal(f"Espere a que acabe: {self.titulo.lower()}")
            self.titulo, self.lineas, self.activo, self.bien = titulo, [], True, None

        def _hilo():
            try:
                fn(self.di)
                self.bien = True
            except Mal as e:
                self.di(str(e))
                self.bien = False
            except Exception as e:   # noqa: BLE001 — solo el tipo: el texto podría llevar una llave
                self.di(f"Ha fallado ({type(e).__name__})")
                self.bien = False
            finally:
                self.activo = False
        threading.Thread(target=_hilo, daemon=True, name="trabajo").start()

    def di(self, linea: str) -> None:
        # Compose pinta con colores y retrocesos; la página solo quiere el texto.
        self.lineas = (self.lineas + [re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", linea).rstrip()[:300]])[-200:]

    def paso(self, args: list, env: dict = None) -> None:
        """Una orden dentro de un trabajo, contando lo que dice. Lanza si no acaba bien."""
        p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             encoding="utf-8", errors="replace", env={**os.environ, **(env or {})})
        for linea in p.stdout:
            if linea.strip():
                self.di(linea)
        if p.wait() != 0:
            raise Mal("No ha terminado bien: el motivo está justo encima")

    def ver(self) -> dict:
        return {"titulo": self.titulo, "activo": self.activo, "bien": self.bien, "lineas": self.lineas[-60:]}


trabajo = Trabajo()


def pedir(url: str, cabeceras: dict = None, cuerpo=None, espera: int = 12, metodo: str = None) -> tuple:
    """(código, JSON o None). 0 = no contesta. Nunca saca el texto de un error: puede llevar la
    URL, y la de Telegram lleva el token."""
    datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
    r = urllib.request.Request(url, data=datos, method=metodo or ("POST" if datos is not None else "GET"),
                               headers={"User-Agent": "jarvis-cuentas", **(cabeceras or {}),
                                        **({"Content-Type": "application/json"} if datos is not None else {})})
    try:
        with urllib.request.urlopen(r, timeout=espera) as x:
            codigo, texto = x.status, x.read(4 * 1024 * 1024)
    except urllib.error.HTTPError as e:
        codigo, texto = e.code, e.read(64 * 1024)
    except (OSError, ValueError):
        return 0, None
    try:
        return codigo, json.loads(texto)
    except ValueError:
        return codigo, None


# ── La cuenta y su `.env` ────────────────────────────────────────────────────

def carpeta(cuenta: str) -> Path:
    if cuenta not in c.cuentas():
        raise Mal("No conozco esa cuenta")
    return c.RAIZ / cuenta


def principal() -> dict:
    env = c.leer_env(c.STACK / "backend.env")
    if not env:
        raise Mal(f"No encuentro el backend.env de la cuenta principal en {c.STACK}")
    return env


# La casa entera (250 aparatos) son unos 9.000 caracteres.
_LARGO_MAX = 40_000
# Una dirección y los perfiles de calidad de Radarr y Sonarr («4K o 1080p»).
_CON_ESPACIOS = {"HOME_ADDRESS", "RADARR_PERFIL", "SONARR_PERFIL"}


def guardar(cuenta: str, cambios: dict) -> None:
    """Escribe variables en su `backend.env`, si con ellas la cuenta sigue siendo solo suya."""
    ruta = carpeta(cuenta) / "backend.env"
    for k, v in cambios.items():
        # `$` y `#` los interpreta Compose; las comillas y los saltos, cualquiera.
        prohibido = r"[\"'$#\\`\r\n]" if k in _CON_ESPACIOS else r"[\s\"'$#\\`]"
        if re.search(prohibido, v):
            raise Mal("Eso lleva un espacio o un signo que no puede ser. ¿Se ha pegado algo de más?")
        if len(v) > _LARGO_MAX:
            raise Mal("Son demasiados aparatos para guardarlos de una vez: quite alguno" if k == "CASA_PERMITIDA"
                      else "Eso es demasiado largo. ¿Se ha pegado algo de más?")
    otras = {x: c.leer_env(c.RAIZ / x / "backend.env") for x in c.cuentas() if x != cuenta}
    nuevo = {k: v for k, v in {**c.leer_env(ruta), **cambios}.items() if v}
    for e in c.comprobar(cuenta, nuevo, {**otras, c.PRINCIPAL: principal()})[0]:
        if e.split()[0].rstrip(":") in cambios:
            raise Mal(f"No lo guardo, porque mezclaría dos cuentas: {e}")
    texto = ruta.read_text(encoding="utf-8")
    for k, v in cambios.items():
        linea = f"{k}={v}"
        texto, veces = re.subn(rf"^{re.escape(k)}=.*$", lambda _: linea, texto, count=1, flags=re.M)
        if not veces:
            texto = texto.rstrip("\n") + f"\n{linea}\n"
    tmp = ruta.with_suffix(".tmp")
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8", newline="\n") as f:
        f.write(texto)
    os.replace(tmp, ruta)


def _su_jellyfin(cuenta: str, suyo: dict) -> dict:
    """Su usuario de Jellyfin, por el nombre: la biblioteca es la misma, lo que lleva visto no.
    Sin él, su Jarvis no puede ni mirar qué hay."""
    url, clave = suyo.get("JELLYFIN_URL", ""), suyo.get("JELLYFIN_API_KEY", "")
    if not (url and clave):
        return {}
    nombre = c.leer_env(carpeta(cuenta) / "backend.env").get("DUENO_NOMBRE", "")
    codigo, r = pedir(f"{url.rstrip('/')}/Users", {"Authorization": f'MediaBrowser Token="{clave}"'})
    if codigo != 200 or not isinstance(r, list):
        raise Mal("Jellyfin no contesta ahora mismo")
    ids = [str(u.get("Id") or "") for u in r if str(u.get("Name") or "").casefold() == nombre.casefold()]
    if len(ids) != 1:
        raise Mal(f"Cree antes en Jellyfin un usuario que se llame {nombre}, y vuelva a pulsar")
    return {"JELLYFIN_USER_ID": ids[0]}


def prestar(cuenta: str, grupo: str) -> None:
    if grupo not in c.GRUPOS_COMPARTIBLES:
        raise Mal("Eso no se puede compartir")
    suyo = principal()
    prestado = {k: suyo[k] for k in c.GRUPOS_COMPARTIBLES[grupo] if k in suyo}
    if not prestado:
        raise Mal("La cuenta principal no lo tiene configurado")
    if grupo == "pelis":
        prestado.update(_su_jellyfin(cuenta, suyo))
    guardar(cuenta, prestado)


def contenedor(nombre: str) -> dict:
    """{estado, desde} de un contenedor, o vacío si no existe."""
    formato = "{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.State.StartedAt}}"
    codigo, salida = correr(["docker", "inspect", "-f", formato, nombre])
    if codigo != 0:
        return {}
    estado, salud, desde = (salida.strip().splitlines() or ["||"])[-1].split("|")
    m = re.match(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)", desde)
    import calendar
    return {"estado": salud or estado,
            "desde": calendar.timegm(time.strptime(m[1], "%Y-%m-%dT%H:%M:%S")) if m else 0}


# ── Mirar cada paso ──────────────────────────────────────────────────────────

def mirar_supabase(url: str, llave: str) -> dict:
    """{ok, motivo, faltan}: si es su base, si la llave manda y si tiene todas las tablas."""
    if not (url and llave):
        return {"ok": False, "motivo": ""}
    codigo, filas = pedir(f"{url.rstrip('/')}/rest/v1/migraciones_aplicadas?select=nombre&limit=1000",
                          {"apikey": llave, "Authorization": f"Bearer {llave}"})
    if codigo == 0:
        return {"ok": False, "motivo": "Supabase no contesta en esa dirección"}
    if codigo in (401, 403) and isinstance(filas, dict) and filas.get("code") == "42501":
        # La llave entra, pero no puede leer la tabla: es la pública, o faltan los permisos.
        if llave.startswith("sb_publishable_"):
            return {"ok": False, "motivo": "Esa es la llave pública: hace falta la secreta (sb_secret_…)"}
        return {"ok": False, "permisos": c.PERMISOS,
                "motivo": "La llave vale, pero a la base le faltan los permisos: cópielos, péguelos "
                          "en SQL Editor, pulse Run y vuelva a comprobar"}
    if codigo in (401, 403):
        return {"ok": False, "motivo": "Supabase no acepta esa llave"}
    if codigo == 404:
        return {"ok": False, "motivo": "La base está vacía: falta pegar el esquema"}
    if codigo != 200 or not isinstance(filas, list):
        return {"ok": False, "motivo": f"Supabase ha contestado un error ({codigo})"}
    if not filas:
        # Con RLS, la llave pública no ve ninguna fila y tampoco da error.
        return {"ok": False, "motivo": "Con esa llave no se ve nada: tiene que ser la secreta "
                                       "(sb_secret_…, o la «service_role» antigua), no la pública"}
    faltan = {f.stem for f in c.migraciones()} - {str(x.get("nombre")) for x in filas}
    if faltan:
        return {"ok": False, "faltan": len(faltan), "motivo": f"Faltan {len(faltan)} migraciones por aplicar"}
    return {"ok": True, "motivo": ""}


def tunel_config() -> Path:
    return c.STACK / "cloudflared" / "config.yml"


def tunel_id() -> str:
    try:
        m = re.search(r"^tunnel:\s*([0-9a-f-]{36})\s*$", tunel_config().read_text(encoding="utf-8"), re.M)
    except OSError:
        return ""
    return m[1] if m else ""


def poner_ruta(texto: str, host: str, puerto: int) -> str:
    """El `config.yml` del túnel con la ruta de esta cuenta, delante de la regla final. Pura."""
    if re.search(rf"^\s*- hostname:\s*{re.escape(host)}\s*$", texto, re.M):
        return texto
    final = re.search(r"^(\s*)- service:\s*http_status:404\s*$", texto, re.M)
    if not final:
        raise Mal("No encuentro la regla final del túnel, y sin ella no lo toco")
    # Los comentarios de justo encima son de la regla final: se quedan con ella.
    antes = texto[:final.start()].splitlines(keepends=True)
    cola = []
    while antes and antes[-1].lstrip().startswith("#"):
        cola.insert(0, antes.pop())
    s = final[1]
    return ("".join(antes) + f"{s}- hostname: {host}\n{s}  service: http://host.docker.internal:{puerto}\n\n"
            + "".join(cola) + texto[final.start():])


def ruta_puesta(host: str) -> bool:
    try:
        return bool(re.search(rf"^\s*- hostname:\s*{re.escape(host)}\s*$",
                              tunel_config().read_text(encoding="utf-8"), re.M))
    except OSError:
        return False


_QR = re.compile(r"^[ \u2580\u2584\u2588]{20,}$")


def leer_qr(registro: str) -> tuple:
    """(estado, dibujo) según lo último que ha dicho el puente. Pura."""
    estado, dibujo = "", []
    for linea in registro.splitlines():
        if "Escanea este QR" in linea:
            estado, dibujo = "esperando", []
        elif re.search(r"\bvinculado\b", linea):
            estado, dibujo = "vinculado", []
        elif "QR:" in linea:
            estado, dibujo = "caducado", []
        elif estado == "esperando" and _QR.match(linea):
            dibujo.append(linea)
    return estado, "\n".join(dibujo)


class LoginClaude:
    """`claude auth login` esperando el código. Uno por cuenta, y muere solo a los diez minutos."""

    def __init__(self, cuenta: str):
        self.url, self.fin = "", threading.Event()
        self.p = subprocess.Popen(
            [CLAUDE_BIN, "auth", "login", "--claudeai"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, env=entorno_claude(cuenta), cwd=str(carpeta(cuenta) / "chat"))
        threading.Thread(target=self._leer, daemon=True).start()
        self.reloj = threading.Timer(600, self.matar)
        self.reloj.daemon = True
        self.reloj.start()

    def _leer(self) -> None:
        crudo = b""
        # A trozos y no a líneas: «Paste code here» no acaba en salto.
        while trozo := self.p.stdout.read1(4096):
            crudo = (crudo + trozo)[-20000:]
            if not self.url and (m := re.search(rb"https://claude\.(?:ai|com)/\S+(?=\s)", crudo)):
                self.url = m[0].decode()
        self.fin.set()

    def codigo(self, texto: str) -> None:
        self.p.stdin.write(texto.encode() + b"\n")
        self.p.stdin.flush()
        self.fin.wait(40)

    def matar(self) -> None:
        if self.p.poll() is None:
            self.p.kill()


_logins: dict = {}


def entorno_claude(cuenta: str) -> dict:
    return {**os.environ, "CLAUDE_CONFIG_DIR": str(carpeta(cuenta) / "claude")}


def mirar_claude(cuenta: str = "") -> dict:
    """{dentro, correo} de su sesión de Claude; sin cuenta, la de la principal."""
    codigo, salida = correr([CLAUDE_BIN, "auth", "status"],
                            env={"CLAUDE_CONFIG_DIR": str(carpeta(cuenta) / "claude")} if cuenta else None)
    try:
        d = json.loads(salida[salida.index("{"):salida.rindex("}") + 1])
    except ValueError:
        return {"dentro": False, "correo": ""}
    return {"dentro": bool(d.get("loggedIn")), "correo": str(d.get("email") or "")[:120]}


def backend(cuenta: str, ruta: str, cabeceras: dict = None, cuerpo=None, espera: int = 15) -> tuple:
    puerto = c.leer_env(carpeta(cuenta) / "cuenta.env")["PUERTO"]
    return pedir(f"http://127.0.0.1:{int(puerto)}{ruta}", cabeceras, cuerpo, espera)


def mirar_telefono(cuenta: str) -> dict:
    """Si su extensión está registrada en la centralita: lo dice la voice-app en su registro."""
    v = c.leer_env(carpeta(cuenta) / "telefono" / "voice-app.env")
    if not v:
        return {"hecho": False, "puesto": False}
    codigo, registro = correr(["docker", "logs", "--tail", "400", f"voice-app-{cuenta}"])
    # `multi-registrar.js`: «… SUCCESS - Registered», «… FAILED: 403», «… sin respuesta al REGISTER».
    lineas = [x for x in registro.splitlines() if "[MULTI-REGISTRAR]" in x] if codigo == 0 else []
    ultima = next((x for x in reversed(lineas) if re.search(r" SUCCESS | FAILED: |sin respuesta|request error", x)), "")
    bien = " SUCCESS " in ultima
    vivo = pedir(f"{v['CLAUDE_API_URL']}/health", espera=4)[0] == 200
    return {"hecho": bien and vivo, "puesto": True, "registrada": bien, "piensa": vivo,
            "jarvis": v.get("SIP_EXTENSION", ""), "suya": v.get("SOLO_LLAMAN", "")}


def estado(cuenta: str) -> dict:
    """Cómo está cada paso, mirándolo de verdad. Sin un solo secreto."""
    dir_ = carpeta(cuenta)
    env, datos = c.leer_env(dir_ / "backend.env"), c.leer_env(dir_ / "cuenta.env")
    host = f"{cuenta}.{c.DOMINIO}"
    cont = contenedor(f"backend-{cuenta}")
    vivo = cont.get("estado") == "healthy"
    suyo = {}
    if vivo and env.get("CUENTA_TOKEN"):
        codigo, r = backend(cuenta, "/cuenta/estado", {"X-Auth-Token": env["CUENTA_TOKEN"]}, espera=25)
        suyo = r if codigo == 200 and isinstance(r, dict) else {}
    fuera, _ = pedir(f"https://{host}/", espera=8)
    bd = mirar_supabase(env.get("SUPABASE_URL", ""), env.get("SUPABASE_KEY", ""))
    outlook, wa = suyo.get("outlook") or {}, (suyo.get("whatsapp") or {}).get("estado", "")
    mia = principal()
    web = env.get("FRONTEND_URL", "")
    errores, avisos = c.comprobar(cuenta, env, {
        **{x: c.leer_env(c.RAIZ / x / "backend.env") for x in c.cuentas() if x != cuenta}, c.PRINCIPAL: mia}, dir_)
    return {
        "cuenta": cuenta, "nombre": env.get("DUENO_NOMBRE", ""), "host": host,
        "sin_aplicar": bool(cont) and (dir_ / "backend.env").stat().st_mtime > cont["desde"],
        "separada": not errores, "errores": errores, "avisos": avisos,
        "compartido": [g for g, vs in c.GRUPOS_COMPARTIBLES.items() if any(env.get(v) and env.get(v) == mia.get(v) for v in vs)],
        "pasos": {
            "base":      {"hecho": bd["ok"], "motivo": bd["motivo"], "puesta": bool(env.get("SUPABASE_URL")),
                          "permisos": bd.get("permisos", "")},
            "arrancar":  {"hecho": vivo, "estado": cont.get("estado", "")},
            "direccion": {"hecho": fuera == 200, "ruta": ruta_puesta(host), "destino": f"{tunel_id()}.cfargotunnel.com",
                          "nombre": cuenta},
            "telegram":  {"hecho": bool(env.get("TELEGRAM_BOT_TOKEN") and env.get("TELEGRAM_CHAT_ID")),
                          "bot": bool(env.get("TELEGRAM_BOT_TOKEN"))},
            "claude":    {"hecho": env.get("JARVIS_MOTOR_CHAT") == "claude", "openai": bool(env.get("OPENAI_API_KEY"))},
            "outlook":   {"hecho": bool(outlook.get("conectado")), "correo": outlook.get("correo", ""),
                          "app": bool(env.get("CLIENT_ID")), "vuelta": env.get("REDIRECT_URI", ""),
                          "azure": env.get("CLIENT_ID", "") if re.fullmatch(r"[0-9a-f-]{36}", env.get("CLIENT_ID", "")) else "",
                          "casa": env.get("HOME_ADDRESS", "")},
            "pc":        {"hecho": bool((suyo.get("pc") or {}).get("conectado")), **(suyo.get("pc") or {})},
            "indice":    {"hecho": bool(env.get("VIDA_URL"))},
            "whatsapp":  {"hecho": wa == "conectado", "estado": wa, "puesto": bool(env.get("WHATSAPP_PUENTE_URL"))},
            "casa":      {"hecho": bool(env.get("HA_TOKEN") and env.get("CASA_PERMITIDA")), "token": bool(env.get("HA_TOKEN")),
                          "permitida": [x for x in env.get("CASA_PERMITIDA", "").split(",") if x], "echo": env.get("DUENO_ECHO", "")},
            "telefono":  mirar_telefono(cuenta),
            "salud":     {"hecho": bool((suyo.get("salud") or {}).get("ultimo")), **(suyo.get("salud") or {})},
            "web":       {"hecho": web.startswith("https://") and pedir(web, espera=6)[0] == 200, "url": web,
                          "variables": {"VITE_DUENO": env.get("DUENO_NOMBRE", ""), "VITE_API_URL": f"https://{host}",
                                        "VITE_AGENT_ID": f"pc-{cuenta}"}},
        },
        "puerto": int(datos.get("PUERTO", 0)),
    }


# ── Hacer cada paso ──────────────────────────────────────────────────────────

def _dato(datos: dict, clave: str, patron: str, si_no: str) -> str:
    v = str(datos.get(clave) or "").strip()
    if not re.fullmatch(patron, v):
        raise Mal(si_no)
    return v


def _desplegar(cuenta: str) -> None:
    carpeta(cuenta)      # sin nombre, `desplegar.sh` las desplegaría todas
    trabajo.lanzar(f"Arrancando el Jarvis de {cuenta}",
                   lambda _: trabajo.paso(["bash", str(c.REPO / "cuentas" / "desplegar.sh"), cuenta]))


def p_base(cuenta, d):
    url = _dato(d, "url", r"https://[a-z0-9-]+\.supabase\.co/?", "La dirección es como https://abcd1234.supabase.co").rstrip("/")
    llave = _dato(d, "llave", r"[A-Za-z0-9._-]{30,}", "Eso no parece la llave secreta (sb_secret_…)")
    # Se guarda antes de mirarla: que rechace la base de otra cuenta sin haberla tocado.
    guardar(cuenta, {"SUPABASE_URL": url, "SUPABASE_KEY": llave})
    r = mirar_supabase(url, llave)
    return {"ok": r["ok"], "mensaje": r["motivo"] or "Conectada, y con todas las tablas"}


def p_aplicar(cuenta, d):
    _desplegar(cuenta)
    return {"ok": True, "trabajo": True}


def p_direccion(cuenta, d):
    """La ruta en el túnel. Reinicia cloudflared, que es también la puerta de la principal."""
    host, puerto = f"{cuenta}.{c.DOMINIO}", int(c.leer_env(carpeta(cuenta) / "cuenta.env")["PUERTO"])
    config = tunel_config()
    antes = config.read_text(encoding="utf-8")
    despues = poner_ruta(antes, host, puerto)
    if despues == antes:
        return {"ok": True, "mensaje": "La ruta ya estaba"}
    copia = c.RAIZ / "copias"
    copia.mkdir(mode=0o700, exist_ok=True)
    shutil.copy2(config, copia / f"cloudflared-{time.strftime('%Y%m%d-%H%M%S')}.yml")
    # Encima y no con un `replace`: está montado como fichero, y otro inodo no lo vería.
    config.write_text(despues, encoding="utf-8")
    codigo, _ = correr(["docker", "exec", "cloudflared", "cloudflared", "tunnel", "--config",
                        "/etc/cloudflared/config.yml", "ingress", "validate"])
    if codigo != 0:
        config.write_text(antes, encoding="utf-8")
        raise Mal("El túnel no acepta la ruta nueva: lo he dejado como estaba")
    if correr(["docker", "restart", "cloudflared"], 60)[0] != 0:
        raise Mal("La ruta está puesta, pero el túnel no se ha reiniciado: docker restart cloudflared")
    return {"ok": True, "mensaje": "Ruta puesta en el túnel"}


def _tg(token: str, metodo: str, cuerpo: dict = None):
    codigo, r = pedir(f"https://api.telegram.org/bot{token}/{metodo}", cuerpo=cuerpo or {})
    if codigo == 401 or codigo == 404:
        raise Mal("Telegram no conoce ese bot: revise el token")
    if not (isinstance(r, dict) and r.get("ok")):
        raise Mal("Telegram no contesta ahora mismo")
    return r["result"]


def p_telegram_bot(cuenta, d):
    token = _dato(d, "token", r"\d{6,}:[A-Za-z0-9_-]{30,}", "El token es como 123456789:AAH… (se lo da BotFather)")
    bot = _tg(token, "getMe")
    guardar(cuenta, {"TELEGRAM_BOT_TOKEN": token})
    return {"ok": True, "usuario": str(bot.get("username") or ""), "mensaje": f"Es @{bot.get('username')}"}


def p_telegram_buscar(cuenta, d):
    """Quién le ha escrito al bot. Se elige a mano: el nombre lo pone cada uno."""
    token = c.leer_env(carpeta(cuenta) / "backend.env").get("TELEGRAM_BOT_TOKEN", "")
    if not token:
        raise Mal("Primero, el token del bot")
    if _tg(token, "getWebhookInfo").get("url"):
        _tg(token, "deleteWebhook")      # con webhook, Telegram no deja mirar; se vuelve a poner
    quienes = {}
    for u in _tg(token, "getUpdates", {"allowed_updates": ["message"]}):
        chat = (u.get("message") or {}).get("chat") or {}
        if chat.get("type") == "private" and isinstance(chat.get("id"), int):
            nombre = " ".join(filter(None, [chat.get("first_name"), chat.get("last_name")]))
            quienes[chat["id"]] = f"{nombre or 'sin nombre'}" + (f" (@{chat['username']})" if chat.get("username") else "")
    return {"ok": bool(quienes), "quienes": [{"id": str(k), "nombre": v[:80]} for k, v in quienes.items()],
            "mensaje": "" if quienes else "Todavía no le ha escrito nadie"}


def p_telegram_elegir(cuenta, d):
    guardar(cuenta, {"TELEGRAM_CHAT_ID": _dato(d, "id", r"\d{4,15}", "Elija a quién")})
    if c.telegram(cuenta) != 0:
        raise Mal("Guardado, pero Telegram no acepta el webhook. ¿Está hecho el paso de la dirección?")
    return {"ok": True, "mensaje": "Enlazado. Falta aplicar los cambios"}


def p_claude_empezar(cuenta, d):
    if anterior := _logins.pop(cuenta, None):
        anterior.matar()
    login = _logins[cuenta] = LoginClaude(cuenta)
    for _ in range(100):
        if login.url or login.fin.is_set():
            break
        time.sleep(0.2)
    if not login.url:
        raise Mal("Claude Code no ha dado el enlace")
    return {"ok": True, "url": login.url}


def p_claude_codigo(cuenta, d):
    login = _logins.pop(cuenta, None)
    if not login or login.p.poll() is not None:
        raise Mal("Ese enlace ha caducado: pida otro")
    login.codigo(_dato(d, "codigo", r"[A-Za-z0-9_#.~-]{10,}", "Ese código no parece entero"))
    login.matar()
    quien = mirar_claude(cuenta)
    if not quien["dentro"]:
        raise Mal("Claude no ha aceptado el código: pida otro enlace")
    mia = mirar_claude()["correo"]
    if mia and quien["correo"] == mia:
        correr([CLAUDE_BIN, "auth", "logout"], env={"CLAUDE_CONFIG_DIR": str(carpeta(cuenta) / "claude")})
        raise Mal(f"Esa es la cuenta de la principal ({mia}). La he cerrado aquí: abra el enlace en una ventana privada")
    unidades = Path.home() / ".config/systemd/user"
    unidades.mkdir(parents=True, exist_ok=True)
    shutil.copy2(c.REPO / "cuentas" / "jarvis-claude@.service", unidades / "jarvis-claude@.service")
    for orden in (["daemon-reload"], ["enable", "--now", f"jarvis-claude@{cuenta}"]):
        if correr(["systemctl", "--user", *orden])[0] != 0:
            raise Mal("Ha iniciado sesión, pero su servicio de chat no arranca")
    guardar(cuenta, {"JARVIS_MOTOR_CHAT": "claude"})
    return {"ok": True, "mensaje": f"Dentro como {quien['correo'] or 'su cuenta'}. Falta aplicar los cambios"}


def p_openai(cuenta, d):
    guardar(cuenta, {"OPENAI_API_KEY": _dato(d, "llave", r"sk-[A-Za-z0-9_-]{20,}", "La llave empieza por sk-")})
    return {"ok": True, "mensaje": "Guardada. Falta aplicar los cambios"}


def p_prestar(cuenta, d):
    prestar(cuenta, str(d.get("grupo") or ""))
    return {"ok": True, "mensaje": "Prestado por la cuenta principal. Falta aplicar los cambios"}


def p_casa_direccion(cuenta, d):
    guardar(cuenta, {"HOME_ADDRESS": _dato(d, "direccion", r"[^\r\n]{5,150}", "Escriba la dirección entera")})
    return {"ok": True, "mensaje": "Guardada. Falta aplicar los cambios"}


def p_outlook(cuenta, d):
    """El enlace de Microsoft, que caduca a los diez minutos."""
    clave = c.leer_env(carpeta(cuenta) / "backend.env").get("DASHBOARD_PASSWORD", "")
    codigo, r = backend(cuenta, "/auth/password", cuerpo={"password": clave})
    token = next((v for v in (r or {}).values() if isinstance(v, str) and v.count(".") == 2), "") if codigo == 200 else ""
    if not token:
        raise Mal("Su Jarvis no está en marcha, o tiene cambios sin aplicar")
    codigo, r = backend(cuenta, "/auth/login", {"Authorization": f"Bearer {token}"})
    url = str((r or {}).get("auth_url") or "")
    if codigo != 200 or not url.startswith("https://login.microsoftonline.com/"):
        raise Mal("Su Jarvis no ha dado el enlace: ¿están aplicados los cambios?")
    return {"ok": True, "url": url}


def p_indice(cuenta, d):
    """Su buscador, en jacobo."""
    dir_ = carpeta(cuenta)
    donde = urllib.parse.urlsplit(principal().get("VIDA_URL", "")).hostname
    if not donde:
        raise Mal("La cuenta principal no tiene buscador del que copiar la dirección")
    puerto = int(c.leer_env(dir_ / "cuenta.env")["PUERTO_VIDA"])
    sitio = f"cuentas/{cuenta}"

    def _hacer(di):
        di("Preparando su carpeta en jacobo")
        trabajo.paso(["ssh", "-o", "BatchMode=yes", JACOBO, f"umask 077 && mkdir -p {sitio}/vida"])
        trabajo.paso(["scp", "-q", "-o", "BatchMode=yes", str(c.REPO / "cuentas/compose.vida.yaml"),
                      str(dir_ / "vida.env"), f"{JACOBO}:{sitio}/"])
        trabajo.paso(["ssh", "-o", "BatchMode=yes", JACOBO,
                      f"cd {sitio} && chmod 600 vida.env && docker compose --env-file vida.env -f compose.vida.yaml up -d"])
        for _ in range(20):
            if pedir(f"http://{donde}:{puerto}/vivo", espera=4)[0] == 200:
                break
            time.sleep(2)
        else:
            raise Mal("El buscador no contesta")
        guardar(cuenta, {"VIDA_URL": f"http://{donde}:{puerto}"})
        di("En marcha. Falta aplicar los cambios")
    trabajo.lanzar("Montando su buscador", _hacer)
    return {"ok": True, "trabajo": True}


def _compose(cuenta: str) -> tuple:
    return (["docker", "compose", "--env-file", str(carpeta(cuenta) / "cuenta.env"), "-f",
             str(c.REPO / "cuentas" / "compose.yaml"), "--profile", "whatsapp"],
            {"REPO": str(c.REPO), "WHATSAPP_CODIGO": str(c.STACK / "whatsapp")})


def p_whatsapp(cuenta, d):
    guardar(cuenta, {"WHATSAPP_PUENTE_URL": "http://whatsapp:8090"})
    orden, env = _compose(cuenta)
    trabajo.lanzar("Preparando su WhatsApp",
                   lambda _: trabajo.paso([*orden, "up", "-d", "--build", "--force-recreate", "whatsapp"], env))
    return {"ok": True, "trabajo": True}


def p_whatsapp_qr(cuenta, d):
    carpeta(cuenta)
    codigo, registro = correr(["docker", "logs", "--tail", "150", f"whatsapp-{cuenta}"])
    situacion, dibujo = leer_qr(registro) if codigo == 0 else ("", "")
    return {"ok": True, "estado": situacion, "qr": dibujo}


_CASA_TIPOS = ("light", "switch", "climate", "fan", "media_player", "scene", "humidifier", "vacuum", "cover", "notify")


def p_casa_lista(cuenta, d):
    """Lo que hay en casa, para elegir. Lo lee con el token de la principal: el de la cuenta
    todavía puede no existir. `notify.*`, solo los Echo: lo demás son los móviles de la familia."""
    mia = principal()
    codigo, filas = pedir(f"{mia.get('HA_URL', '').rstrip('/')}/api/states",
                          {"Authorization": f"Bearer {mia.get('HA_TOKEN', '')}"})
    if codigo != 200 or not isinstance(filas, list):
        raise Mal("Home Assistant no contesta")
    cosas = []
    for x in filas:
        eid = str(x.get("entity_id") or "")
        tipo = eid.split(".")[0]
        if tipo in _CASA_TIPOS and c._ENTIDAD.match(eid) and (tipo != "notify" or eid.endswith("_hablar")):
            cosas.append({"id": eid, "tipo": tipo, "nombre": str((x.get("attributes") or {}).get("friendly_name") or eid)[:80]})
    return {"ok": True, "cosas": sorted(cosas, key=lambda x: (_CASA_TIPOS.index(x["tipo"]), x["nombre"].lower()))}


def p_casa(cuenta, d):
    ids = d.get("ids")
    if not isinstance(ids, list) or not ids or not all(isinstance(x, str) and c._ENTIDAD.match(x) for x in ids):
        raise Mal("Elija al menos un aparato")
    cambios = {"CASA_PERMITIDA": ",".join(dict.fromkeys(ids)), "HA_URL": principal().get("HA_URL", "")}
    eco = str(d.get("echo") or "")
    if eco:
        cambios["DUENO_ECHO"] = _dato(d, "echo", r"[a-z0-9_]{1,40}", "Ese Echo no vale")
        if f"notify.{eco}_hablar" not in ids:
            cambios["CASA_PERMITIDA"] += f",notify.{eco}_hablar"
    if d.get("token"):
        token = _dato(d, "token", r"[A-Za-z0-9._-]{50,}", "Eso no parece un token de Home Assistant")
        if pedir(f"{cambios['HA_URL'].rstrip('/')}/api/", {"Authorization": f"Bearer {token}"})[0] != 200:
            raise Mal("Home Assistant no acepta ese token")
        cambios["HA_TOKEN"] = token
    guardar(cuenta, cambios)
    return {"ok": True, "mensaje": "Guardado. Falta aplicar los cambios"}


def p_telefono(cuenta, d):
    """Su centralita aparte, con su Claude. Ver `telefono.py`."""
    dir_ = carpeta(cuenta)
    if not mirar_claude(cuenta)["dentro"]:
        raise Mal("Antes, que inicie sesión en su Claude: es quien contesta al teléfono")
    if trabajo.activo:
        raise Mal(f"Espere a que acabe: {trabajo.titulo.lower()}")
    try:
        cambios = telefono.preparar(cuenta, *(str(d.get(k) or "").strip() for k in ("extension", "auth", "clave", "suya")))
    except ValueError as e:
        raise Mal(str(e))
    guardar(cuenta, cambios)
    unidades = Path.home() / ".config/systemd/user"
    unidades.mkdir(parents=True, exist_ok=True)
    shutil.copy2(c.REPO / "cuentas" / "jarvis-telefono@.service", unidades / "jarvis-telefono@.service")

    def _hacer(di):
        for orden in (["daemon-reload"], ["enable", f"jarvis-telefono@{cuenta}"]):
            if correr(["systemctl", "--user", *orden])[0] != 0:
                raise Mal("Su servicio de llamadas no arranca")
        di("Levantando su centralita: la primera vez tarda un par de minutos")
        trabajo.paso(["bash", str(c.REPO / "cuentas" / "desplegar.sh"), cuenta])
    trabajo.lanzar(f"Montando el teléfono de {cuenta}", _hacer)
    return {"ok": True, "trabajo": True}


def p_web(cuenta, d):
    url = _dato(d, "url", r"https://[a-z0-9.-]+/?", "La dirección es como https://jarvis-jon.vercel.app").rstrip("/")
    guardar(cuenta, {"FRONTEND_URL": url, "CORS_ORIGINS": url})
    return {"ok": True, "mensaje": "Guardada. Falta aplicar los cambios"}


def p_clave(cuenta, d):
    """La contraseña de su dashboard, que es también la del Jarvis de escritorio. Solo cifras: la
    pantalla de entrada (`Dashboard.jsx`) pone teclado numérico y no deja enviar letras."""
    nueva = _dato(d, "clave", r"[0-9]{8,30}", "Tiene que ser de 8 cifras o más, y solo cifras")
    if nueva != str(d.get("otra") or "").strip():
        raise Mal("Las dos no coinciden")
    if len(set(nueva)) < 3 or nueva in "01234567890123456789" or nueva in "98765432109876543210":
        raise Mal("Esa se adivina a la primera: elija otra")
    if trabajo.activo:                   # antes de guardarla: si no, quedaría escrita y sin aplicar
        raise Mal(f"Espere a que acabe: {trabajo.titulo.lower()}")
    guardar(cuenta, {"DASHBOARD_PASSWORD": nueva})
    _desplegar(cuenta)
    return {"ok": True, "trabajo": True}


def p_ver(cuenta, d):
    """Lo que hay que darle a la persona. Los demás secretos no salen por aquí."""
    if d.get("que") not in SE_PUEDEN_VER:
        raise Mal("Eso no se enseña")
    return {"ok": True, "valor": c.leer_env(carpeta(cuenta) / "backend.env").get(d["que"], "")}


PASOS = {k[2:]: f for k, f in list(globals().items()) if k.startswith("p_") and callable(f)}


def crear(d: dict) -> dict:
    corto, nombre = str(d.get("cuenta") or "").strip(), str(d.get("nombre") or "").strip()
    grupos = [str(g) for g in d.get("comparte") or []]
    principal()      # sin ella no hay con qué comparar después
    if corto in c.cuentas():
        raise Mal("Ya hay una cuenta con ese nombre")
    if c.crear(corto, nombre, grupos) != 0:
        raise Mal("El nombre corto va en minúsculas, sin espacios ni acentos (jon, ane…), y no puede estar en uso")
    return {"ok": True, "cuenta": corto}


# ── La puerta ────────────────────────────────────────────────────────────────

class Puerta:
    """La contraseña del dashboard principal, y cada cinco fallos el doble de espera."""

    def __init__(self):
        self._cerrojo, self._sesiones = threading.Lock(), {}
        self.fallos, self.hasta = 0, 0.0

    def entrar(self, clave: str, ahora: float = None) -> str:
        ahora = ahora or time.time()
        with self._cerrojo:
            if ahora < self.hasta:
                raise Mal(f"Demasiados intentos: espere {int(self.hasta - ahora) + 1} s")
            buena = principal().get("DASHBOARD_PASSWORD", "")
            if not buena or not hmac.compare_digest(clave.encode(), buena.encode()):
                self.fallos += 1
                if self.fallos % 5 == 0:
                    self.hasta = ahora + 300 * 2 ** (self.fallos // 5 - 1)
                raise Mal("Esa no es")
            self.fallos = 0
            sesion = secrets.token_urlsafe(32)
            self._sesiones = {s: t for s, t in self._sesiones.items() if t > ahora}
            self._sesiones[sesion] = ahora + SESION_S
            return sesion

    def vale(self, sesion: str) -> bool:
        return self._sesiones.get(sesion, 0) > time.time()


puerta = Puerta()


def host_bueno(host: str) -> bool:
    """Contra el DNS rebinding: solo los nombres por los que se llega de verdad."""
    solo = re.sub(r":\d+$", "", str(host or "")).lower()
    return solo in ("127.0.0.1", "localhost") or solo.endswith(".ts.net")


class Manejador(BaseHTTPRequestHandler):
    server_version, sys_version = "jarvis-cuentas", ""

    def log_message(self, *_):      # ni rutas ni cuentas en el registro
        pass

    def _mandar(self, codigo: int, cuerpo: bytes, tipo: str, extra: dict = None) -> None:
        self.send_response(codigo)
        for k, v in {"Content-Type": tipo, "Content-Length": str(len(cuerpo)), "Cache-Control": "no-store",
                     "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
                                                "connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'",
                     **(extra or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(cuerpo)

    def _json(self, dato, codigo: int = 200, extra: dict = None) -> None:
        self._mandar(codigo, json.dumps(dato, ensure_ascii=False).encode(), "application/json; charset=utf-8", extra)

    def _sesion(self) -> bool:
        m = re.search(r"(?:^|;\s*)panel=([A-Za-z0-9_-]{20,})", self.headers.get("Cookie") or "")
        return bool(m) and puerta.vale(m[1])

    def do_GET(self):
        if not host_bueno(self.headers.get("Host")):
            return self._json({"error": "?"}, 403)
        ruta, _, consulta = self.path.partition("?")
        if ruta == "/":
            return self._mandar(200, Path(__file__).with_name("panel.html").read_bytes(), "text/html; charset=utf-8")
        if not self._sesion():
            return self._json({"error": "sin sesión"}, 401)
        self._atender(ruta, dict(urllib.parse.parse_qsl(consulta)))

    def _atender(self, ruta: str, q: dict) -> None:
        try:
            if ruta == "/api/cuentas":
                return self._json({"cuentas": [{"cuenta": x, "nombre": c.leer_env(c.RAIZ / x / "backend.env").get("DUENO_NOMBRE", x)}
                                               for x in c.cuentas()], "grupos": list(c.GRUPOS_COMPARTIBLES)})
            if ruta == "/api/estado":
                return self._json(estado(q.get("cuenta", "")))
            if ruta == "/api/trabajo":
                return self._json(trabajo.ver())
            if ruta == "/api/esquema":
                return self._mandar(200, c.esquema().encode(), "text/plain; charset=utf-8")
            self._json({"error": "No existe"}, 404)
        except Mal as e:
            self._json({"error": str(e)}, 400)
        except Exception as e:   # noqa: BLE001 — solo el tipo, que el texto puede llevar una llave
            print(f"panel: {ruta} ha fallado ({type(e).__name__})", file=sys.stderr, flush=True)
            self._json({"error": f"Ha fallado algo aquí dentro ({type(e).__name__})"}, 500)

    def do_POST(self):
        # Un formulario de otra web no puede mandar JSON con esta cabecera sin permiso (CORS), y
        # la cookie es SameSite=Strict.
        if not host_bueno(self.headers.get("Host")) or self.headers.get("X-Panel") != "1":
            return self._json({"error": "?"}, 403)
        try:
            largo = int(self.headers.get("Content-Length") or 0)
            if not 0 < largo <= MAX_CUERPO:
                raise ValueError
            d = json.loads(self.rfile.read(largo))
            if not isinstance(d, dict):
                raise ValueError
        except ValueError:
            return self._json({"error": "No entiendo la petición"}, 400)
        try:
            if self.path == "/api/entrar":
                sesion = puerta.entrar(str(d.get("clave") or ""))
                seguro = "" if re.match(r"(127\.0\.0\.1|localhost)", self.headers.get("Host") or "") else "; Secure"
                return self._json({"ok": True}, extra={
                    "Set-Cookie": f"panel={sesion}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESION_S}{seguro}"})
            if not self._sesion():
                return self._json({"error": "sin sesión"}, 401)
            if self.path == "/api/crear":
                return self._json(crear(d))
            if self.path == "/api/paso" and d.get("paso") in PASOS:
                datos = d.get("datos")
                return self._json(PASOS[d["paso"]](str(d.get("cuenta") or ""), datos if isinstance(datos, dict) else {}))
            self._json({"error": "No existe"}, 404)
        except Mal as e:
            self._json({"error": str(e)}, 400)
        except Exception as e:   # noqa: BLE001
            print(f"panel: {d.get('paso') or self.path} ha fallado ({type(e).__name__})", file=sys.stderr, flush=True)
            self._json({"error": f"Ha fallado algo aquí dentro ({type(e).__name__})"}, 500)


def main() -> None:
    os.umask(0o077)
    servidor = ThreadingHTTPServer(("127.0.0.1", PUERTO), Manejador)
    servidor.daemon_threads = True
    print(f"panel: en 127.0.0.1:{PUERTO}", flush=True)
    servidor.serve_forever()


if __name__ == "__main__":
    main()
