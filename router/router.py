#!/usr/bin/env python3
"""El router de la sección Router de Life Assistant. Corre en `caja`, fuera de Docker.

Cada petición es un TRABAJO que vive aquí, no en la conexión: un encargo de Opus con la
cuadrilla puede tardar media hora, y el móvil se bloquea antes. El backend crea el
trabajo (`POST /trabajos`) y luego lee sus eventos (`GET /trabajos/<id>/eventos?desde=N`),
desde donde se quedó, tantas veces como haga falta.

Quién lo hace lo decide Haiku (`claude -p`, con la suscripción con la que está iniciada la
CLI en esta máquina, igual que el chat de Jarvis):

- qwen → el Qwen de jacobo contesta directamente (ranura QWEN_RANURA).
- opus → Opus pensando, de jefe, con la cuadrilla (MCP) en la carpeta del proyecto.

Lo que no se negocia, y por eso los argumentos de `claude` se montan AQUÍ (`logica.py`) y
no los manda el backend: el jefe no tiene terminal (solo git de lectura), ni web, ni push,
ni más MCP que la cuadrilla, y nada le pregunta permisos (`dontAsk`).

Sin dependencias: biblioteca estándar de Python. Ver docs/ROUTER.md.
"""
import hmac
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import logica  # noqa: E402

TOKEN        = os.environ.get("ROUTER_TOKEN", "")
HOST         = os.environ.get("ROUTER_HOST", "127.0.0.1")
PUERTO       = int(os.environ.get("ROUTER_PUERTO", "3342"))
CLAUDE_BIN   = os.environ.get("CLAUDE_BIN", "claude")
DECIDE_MOD   = os.environ.get("ROUTER_DECIDE_MODELO", "haiku")
JEFE_MOD     = os.environ.get("ROUTER_JEFE_MODELO", "claude-opus-5-5")
JEFE_ESFUERZO = os.environ.get("ROUTER_JEFE_ESFUERZO", "high")
JEFE_TIMEOUT = int(os.environ.get("ROUTER_JEFE_TIMEOUT", "3600"))
PROYECTOS    = os.path.expanduser(os.environ.get("ROUTER_PROYECTOS", "~/claude"))
ESPACIO      = os.path.expanduser(os.environ.get("ROUTER_ESPACIO", "~/router/espacio"))
DATOS        = os.path.expanduser(os.environ.get("ROUTER_DATOS", "~/router/trabajos"))
QWEN_URL     = os.environ.get("QWEN_URL", "").rstrip("/")
QWEN_CLAVE   = os.path.expanduser(os.environ.get("QWEN_CLAVE_ARCHIVO", "~/.config/opencode/jacobo-qwen.key"))
QWEN_MODELO  = os.environ.get("QWEN_MODELO", "qwen3.8-27b")
QWEN_RANURA  = int(os.environ.get("QWEN_RANURA", "2"))
CUADRILLA_PY = os.path.expanduser(os.environ.get("ROUTER_CUADRILLA_PYTHON", "~/.cuadrilla/venv/bin/python"))
CUADRILLA    = os.path.expanduser(os.environ.get("ROUTER_CUADRILLA_SCRIPT", "~/claude/Cuadrilla/cuadrilla.py"))
# Un trabajo de Opus es un proceso de Node entero y gasta cupo de la suscripción: más de
# dos a la vez es que algo reintenta en bucle.
MAX_A_LA_VEZ = int(os.environ.get("ROUTER_CONCURRENCIA", "2"))
LATIDO_S     = 15        # por debajo de los 100 s en que el túnel corta una conexión callada
GUARDAR      = 60        # trabajos terminados que se conservan
MAX_CUERPO   = 512 * 1024

_trabajos: dict = {}
_lock = threading.Lock()
_cupo = threading.BoundedSemaphore(MAX_A_LA_VEZ)


def entorno() -> dict:
    """Sin el buscador de herramientas (escondería las del MCP: ver chat/jarvis_claude.py)
    y sin el tráfico no esencial, que es medio segundo de cada arranque."""
    return {**os.environ, "ENABLE_TOOL_SEARCH": "false",
            "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"}


class Trabajo:
    def __init__(self, pedido: dict):
        self.id = uuid.uuid4().hex[:12]
        self.pedido = pedido
        self.eventos: list = []
        self.estado = "en_marcha"
        self.inicio = time.time()
        self.fin = 0.0
        self.ruta = ""
        self.cancelado = False
        self.proceso = None
        self.respuesta_qwen = None
        self.cond = threading.Condition()

    def emitir(self, evento: dict) -> None:
        with self.cond:
            evento = {"n": len(self.eventos), **evento}
            self.eventos.append(evento)
            self.cond.notify_all()

    def terminar(self, estado: str) -> None:
        with self.cond:
            if self.estado == "en_marcha":
                self.estado = estado
                self.fin = time.time()
            self.cond.notify_all()
        guardar(self)

    def resumen(self) -> dict:
        return {"id": self.id, "texto": self.pedido["texto"][:160], "proyecto": self.pedido["proyecto"],
                "ruta": self.ruta, "estado": self.estado, "inicio": self.inicio, "fin": self.fin,
                "eventos": len(self.eventos)}


def guardar(t: Trabajo) -> None:
    try:
        os.makedirs(DATOS, exist_ok=True)
        with open(os.path.join(DATOS, f"{t.id}.json"), "w", encoding="utf-8") as f:
            json.dump({"pedido": t.pedido, "eventos": t.eventos, "estado": t.estado, "ruta": t.ruta,
                       "inicio": t.inicio, "fin": t.fin}, f, ensure_ascii=False)
        viejos = sorted(os.listdir(DATOS), key=lambda n: os.path.getmtime(os.path.join(DATOS, n)))
        for n in viejos[:-GUARDAR]:
            os.remove(os.path.join(DATOS, n))
    except OSError as e:
        print(f"router: no se pudo guardar {t.id}: {e}", file=sys.stderr, flush=True)


def cargar_guardados() -> None:
    """Los trabajos de antes de reiniciar: se pueden releer. Los que estaban en marcha se
    quedaron a medias (el proceso murió con el servicio) y se dice."""
    try:
        nombres = os.listdir(DATOS)
    except OSError:
        return
    for n in nombres:
        if not n.endswith(".json") or not logica.id_valido(n[:-5]):
            continue
        try:
            with open(os.path.join(DATOS, n), encoding="utf-8") as f:
                d = json.load(f)
            t = Trabajo(d["pedido"])
            t.id, t.eventos, t.ruta = n[:-5], d.get("eventos") or [], d.get("ruta") or ""
            t.inicio, t.fin, t.estado = d.get("inicio") or 0, d.get("fin") or 0, d.get("estado") or "error"
            if t.estado == "en_marcha":
                t.estado = "error"
                t.eventos.append({"n": len(t.eventos), "tipo": "error",
                                  "error": "El router se reinició con el trabajo a medias."})
            _trabajos[t.id] = t
        except (OSError, ValueError, KeyError) as e:
            print(f"router: no se pudo cargar {n}: {e}", file=sys.stderr, flush=True)


# ── Decidir ──────────────────────────────────────────────────────────────────

def decidir(t: Trabajo) -> dict:
    p = t.pedido
    if p["modo"] in logica.RUTAS:
        return {"ruta": p["modo"], "motivo": "elegido a mano", "forzada": True}
    t0 = time.time()
    try:
        hecho = subprocess.run(logica.comando_decidir(CLAUDE_BIN, DECIDE_MOD, p["texto"], p["proyecto"]),
                               capture_output=True, text=True, encoding="utf-8", timeout=90,
                               cwd=ESPACIO, env=entorno(), stdin=subprocess.DEVNULL)
        d = logica.leer_decision(hecho.stdout)
    except (OSError, subprocess.SubprocessError) as e:
        d = {"ruta": "opus", "motivo": f"el router no ha podido decidir ({type(e).__name__}); por si acaso, Opus"}
    d["segundos"] = round(time.time() - t0, 1)
    return d


# ── Qwen directo ─────────────────────────────────────────────────────────────

def correr_qwen(t: Trabajo) -> bool:
    """True si Qwen ha contestado; False si no ha podido ni empezar (que siga Opus)."""
    if not QWEN_URL:
        return False
    p = t.pedido
    try:
        with open(QWEN_CLAVE, encoding="utf-8") as f:
            clave = f.read().strip()
    except OSError:
        return False
    cuerpo = logica.cuerpo_qwen(QWEN_MODELO, QWEN_RANURA, p["historial"], p["texto"])
    req = urllib.request.Request(QWEN_URL + "/v1/chat/completions", data=json.dumps(cuerpo).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {clave}"})
    t0 = time.time()
    try:
        r = urllib.request.urlopen(req, timeout=20)
    except (urllib.error.URLError, OSError):
        return False
    texto, tiempos = [], {}
    t.respuesta_qwen = r
    try:
        for ev in logica.eventos_qwen(r):
            if t.cancelado:
                break
            if ev["tipo"] == "_tiempos":
                tiempos = ev
                continue
            if ev["tipo"] == "texto":
                texto.append(ev["texto"])
            t.emitir(ev)
    except (OSError, ValueError) as e:
        if not texto:
            return False
        t.emitir({"tipo": "error", "error": f"Qwen se cortó a media respuesta ({type(e).__name__})"})
        t.terminar("error")
        return True
    finally:
        r.close()
    if t.cancelado:
        return True
    t.emitir({"tipo": "fin", "respuesta": "".join(texto).strip(), "modelo": QWEN_MODELO,
              "segundos": round(time.time() - t0, 1), "tokens": tiempos.get("tokens"), "tps": tiempos.get("tps")})
    t.terminar("hecho")
    return True


# ── Opus de jefe ─────────────────────────────────────────────────────────────

def correr_jefe(t: Trabajo) -> None:
    p = t.pedido
    cwd = os.path.join(PROYECTOS, p["proyecto"]) if p["proyecto"] else ESPACIO
    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="router-") as tmp:
        mcp = os.path.join(tmp, "mcp.json")
        with open(mcp, "w", encoding="utf-8") as f:
            json.dump(logica.config_mcp(CUADRILLA_PY, CUADRILLA), f)
        errores = open(os.path.join(tmp, "stderr.txt"), "w+", encoding="utf-8")
        args = logica.comando_jefe(CLAUDE_BIN, JEFE_MOD, JEFE_ESFUERZO, mcp, p["sesion_claude"])
        try:
            t.proceso = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errores,
                                         text=True, encoding="utf-8", cwd=cwd, env=entorno())
        except OSError as e:
            t.emitir({"tipo": "error", "error": f"No se pudo lanzar Claude Code ({e})"})
            t.terminar("error")
            return
        reloj = threading.Timer(JEFE_TIMEOUT, t.proceso.kill)
        reloj.start()
        final = False
        try:
            t.proceso.stdin.write(logica.prompt_jefe(p["texto"], p["historial"], bool(p["sesion_claude"])))
            t.proceso.stdin.close()
            sesion = ""
            for ev in logica.eventos_jefe(t.proceso.stdout):
                if ev["tipo"] == "_sesion":
                    sesion = ev["sesion_claude"]
                    continue
                if ev["tipo"] == "fin":
                    ev = {**ev, "modelo": JEFE_MOD, "segundos": round(time.time() - t0, 1),
                          "sesion_claude": ev.get("sesion_claude") or sesion}
                if ev["tipo"] in ("fin", "error"):
                    final = True
                t.emitir(ev)
            t.proceso.wait(timeout=30)
        except (OSError, subprocess.SubprocessError, ValueError) as e:
            t.proceso.kill()
            if not t.cancelado:
                t.emitir({"tipo": "error", "error": f"Claude Code se cortó ({type(e).__name__})"})
                final = True
        finally:
            reloj.cancel()
        if t.cancelado:
            return
        if not final:
            errores.seek(0)
            cola = errores.read()[-300:]
            print(f"router: el jefe salió sin resultado ({t.proceso.returncode}): {cola}", file=sys.stderr, flush=True)
            t.emitir({"tipo": "error", "error": f"Claude Code salió sin terminar ({t.proceso.returncode})"})
        errores.close()
    ultimo = t.eventos[-1]["tipo"] if t.eventos else ""
    t.terminar("hecho" if ultimo == "fin" else "error")


def correr(t: Trabajo) -> None:
    with _cupo:
        try:
            if t.cancelado:
                return
            d = decidir(t)
            t.ruta = d["ruta"]
            t.emitir({"tipo": "ruta", **d})
            if t.cancelado:
                return
            if t.ruta == "qwen":
                if correr_qwen(t):
                    return
                t.ruta = "opus"
                t.emitir({"tipo": "aviso", "texto": "Qwen no contesta (¿jacobo dormido?): lo hace Opus."})
                t.emitir({"tipo": "ruta", "ruta": "opus", "motivo": "Qwen no está disponible", "forzada": False})
            correr_jefe(t)
        except Exception as e:   # noqa: BLE001 — un trabajo roto se dice, no tumba el servicio
            print(f"router: el trabajo {t.id} se rompió: {e!r}", file=sys.stderr, flush=True)
            t.emitir({"tipo": "error", "error": "Se ha roto el trabajo en el router."})
            t.terminar("error")


def cancelar(t: Trabajo) -> None:
    t.cancelado = True
    if t.proceso and t.proceso.poll() is None:
        t.proceso.kill()
    if t.respuesta_qwen is not None:
        try:
            t.respuesta_qwen.close()
        except OSError:
            pass
    if t.estado == "en_marcha":
        t.emitir({"tipo": "cancelado"})
        t.terminar("cancelado")


def estado_qwen() -> dict:
    if not QWEN_URL:
        return {"encendido": False}
    try:
        with open(QWEN_CLAVE, encoding="utf-8") as f:
            clave = f.read().strip()
        req = urllib.request.Request(QWEN_URL + "/slots", headers={"Authorization": f"Bearer {clave}"})
        with urllib.request.urlopen(req, timeout=4) as r:
            ranuras = json.load(r)
        return {"encendido": True, "ranura": QWEN_RANURA,
                "ocupadas": [s.get("id") for s in ranuras if s.get("is_processing")]}
    except (OSError, ValueError, urllib.error.URLError):
        return {"encendido": False}


# ── HTTP ─────────────────────────────────────────────────────────────────────

class Manejador(BaseHTTPRequestHandler):
    server_version = "router"

    def log_message(self, formato, *args):
        pass

    def _autorizado(self) -> bool:
        dado = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        return bool(TOKEN) and hmac.compare_digest(dado.encode(), TOKEN.encode())

    def _json(self, codigo: int, datos) -> None:
        cuerpo = json.dumps(datos, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def _trabajo(self, partes: list):
        if len(partes) < 2 or not logica.id_valido(partes[1]):
            return None
        with _lock:
            return _trabajos.get(partes[1])

    def do_GET(self):
        if not self._autorizado():
            return self._json(401, {"error": "token no válido"})
        url = urllib.parse.urlparse(self.path)
        partes = [x for x in url.path.split("/") if x]
        if partes == ["proyectos"]:
            return self._json(200, {"proyectos": logica.listar_proyectos(PROYECTOS)})
        if partes == ["estado"]:
            with _lock:
                activos = sum(1 for t in _trabajos.values() if t.estado == "en_marcha")
            return self._json(200, {"qwen": estado_qwen(), "en_marcha": activos})
        if partes == ["trabajos"]:
            with _lock:
                lista = sorted((t.resumen() for t in _trabajos.values()), key=lambda r: -r["inicio"])
            return self._json(200, {"trabajos": lista[:30]})
        if len(partes) == 3 and partes[0] == "trabajos" and partes[2] == "eventos":
            t = self._trabajo(partes)
            if not t:
                return self._json(404, {"error": "no existe ese trabajo"})
            try:
                desde = max(0, int((urllib.parse.parse_qs(url.query).get("desde") or ["0"])[0]))
            except ValueError:
                desde = 0
            return self._seguir(t, desde)
        return self._json(404, {"error": "no existe"})

    def _seguir(self, t: Trabajo, desde: int) -> None:
        """Los eventos del trabajo desde `desde`, y los que vengan, hasta que termine. Una
        línea JSON por evento; un latido cuando no pasa nada, para que nada corte la
        conexión por callada (Opus esperando a la cuadrilla puede pasar minutos así)."""
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        n = desde
        try:
            while True:
                with t.cond:
                    if n >= len(t.eventos) and t.estado == "en_marcha":
                        t.cond.wait(timeout=LATIDO_S)
                    nuevos = t.eventos[n:]
                    terminado = t.estado != "en_marcha"
                if nuevos:
                    for ev in nuevos:
                        self.wfile.write((json.dumps(ev, ensure_ascii=False) + "\n").encode())
                    n += len(nuevos)
                elif not terminado:
                    self.wfile.write(b'{"tipo": "latido"}\n')
                self.wfile.flush()
                if terminado and n >= len(t.eventos):
                    return
        except (BrokenPipeError, ConnectionResetError):
            return     # quien leía se fue; el trabajo sigue

    def do_POST(self):
        if not self._autorizado():
            return self._json(401, {"error": "token no válido"})
        partes = [x for x in urllib.parse.urlparse(self.path).path.split("/") if x]
        largo = int(self.headers.get("Content-Length") or 0)
        if largo > MAX_CUERPO:
            return self._json(413, {"error": "petición demasiado grande"})
        try:
            cuerpo = json.loads(self.rfile.read(largo) or b"{}")
        except ValueError:
            return self._json(400, {"error": "JSON no válido"})
        if partes == ["trabajos"]:
            pedido, error = logica.validar_pedido(cuerpo, logica.listar_proyectos(PROYECTOS))
            if error:
                return self._json(400, {"error": error})
            with _lock:
                if sum(1 for t in _trabajos.values() if t.estado == "en_marcha") >= MAX_A_LA_VEZ * 2:
                    return self._json(429, {"error": "ya hay demasiados trabajos en marcha"})
                t = Trabajo(pedido)
                _trabajos[t.id] = t
            threading.Thread(target=correr, args=(t,), daemon=True).start()
            return self._json(200, {"id": t.id})
        if len(partes) == 3 and partes[0] == "trabajos" and partes[2] == "cancelar":
            t = self._trabajo(partes)
            if not t:
                return self._json(404, {"error": "no existe ese trabajo"})
            cancelar(t)
            return self._json(200, {"ok": True, "estado": t.estado})
        return self._json(404, {"error": "no existe"})


def main():
    if not TOKEN:
        sys.exit("router: falta ROUTER_TOKEN")
    os.makedirs(ESPACIO, exist_ok=True)
    os.makedirs(DATOS, exist_ok=True)
    cargar_guardados()
    servidor = ThreadingHTTPServer((HOST, PUERTO), Manejador)
    servidor.daemon_threads = True
    print(f"router: escuchando en {HOST}:{PUERTO}", flush=True)
    servidor.serve_forever()


if __name__ == "__main__":
    main()
