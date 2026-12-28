"""El PC de una cuenta, enlazado desde dentro (docs/CUENTAS.md, «Su PC»).

Al PC de la cuenta principal se llega llamándole: una IP de la tailnet, un puerto abierto y
`caja` despertándolo por SSH. En el de otra persona nada de eso existe ni hay por qué montarlo,
así que aquí es al revés: el Jarvis de escritorio abre un WebSocket a su backend con SU sesión
y se queda escuchando. El backend le pide por ahí las mismas herramientas de `agent/pc_mcp.py`,
con el mismo nivel y los mismos frenos, que siguen viviendo en el PC.

Un PC por cuenta: si conecta otro, manda el último. Sin nada de `main.py` dentro.
"""
import asyncio
import concurrent.futures
import json
import re
import threading
import time
import uuid

ESPERA_S  = 60
MAX_BYTES = 8 * 1024 * 1024      # una captura en JPEG no llega a 1 MB


class SinEnlace(Exception):
    """No hay PC enlazado, o se ha ido a mitad. El texto es para el modelo."""


class Enlace:
    def __init__(self):
        self._cerrojo = threading.Lock()
        self._ws = self._bucle = None
        self._esperan: dict = {}         # id → (ws por la que se pidió, futuro)
        self.nombre, self.desde, self.visto = "", 0.0, 0.0

    @property
    def conectado(self) -> bool:
        return self._ws is not None

    def estado(self) -> dict:
        return {"conectado": self.conectado, "nombre": self.nombre,
                "desde": int(self.desde) or None, "visto": int(self.visto) or None}

    async def atender(self, ws, nombre) -> None:
        """La vida de una conexión ya autenticada. Vuelve (o lanza) cuando se corta."""
        with self._cerrojo:
            anterior, self._ws, self._bucle = self._ws, ws, asyncio.get_running_loop()
            self.nombre = re.sub(r"[^\w .-]", "", str(nombre or ""))[:40]
            self.desde = self.visto = time.time()
        if anterior is not None:
            try:
                await anterior.close(code=4000)
            except Exception:   # noqa: BLE001 — ya estaba cerrada
                pass
        try:
            while True:
                texto = await ws.receive_text()
                self.visto = time.time()
                if len(texto) > MAX_BYTES:
                    continue
                try:
                    dato = json.loads(texto)
                    ident, resultado = str(dato["id"]), dato["resultado"]
                except (ValueError, KeyError, TypeError):
                    continue
                with self._cerrojo:
                    de_quien, futuro = self._esperan.get(ident, (None, None))
                # Solo contesta la conexión a la que se le pidió.
                if de_quien is ws and not futuro.done():
                    futuro.set_result(resultado if isinstance(resultado, dict) else {})
        finally:
            with self._cerrojo:
                if self._ws is ws:
                    self._ws = None
                huerfanos = [f for w, f in self._esperan.values() if w is ws]
            for f in huerfanos:
                if not f.done():
                    f.set_exception(SinEnlace("Su PC se ha desconectado a mitad. No repitas la orden "
                                              "sin mirar: puede haberse hecho."))

    def llamar(self, herramienta: str, argumentos: dict, espera: float = ESPERA_S) -> dict:
        """Desde cualquier hilo que no sea el del bucle. Devuelve el resultado MCP tal cual."""
        futuro: concurrent.futures.Future = concurrent.futures.Future()
        ident = uuid.uuid4().hex
        with self._cerrojo:
            ws, bucle = self._ws, self._bucle
            if ws is None:
                raise SinEnlace("Su PC no está enlazado ahora mismo: tiene que estar encendido y con "
                                "el Jarvis de escritorio abierto.")
            self._esperan[ident] = (ws, futuro)
        try:
            asyncio.run_coroutine_threadsafe(ws.send_text(json.dumps(
                {"id": ident, "herramienta": herramienta, "argumentos": argumentos},
                ensure_ascii=False)), bucle).result(timeout=10)
            return futuro.result(timeout=espera)
        except SinEnlace:
            raise
        except (concurrent.futures.TimeoutError, TimeoutError):
            raise SinEnlace("Su PC no ha contestado a tiempo. No repitas la orden sin mirar: puede "
                            "haberse hecho.") from None
        except Exception as e:   # noqa: BLE001 — el envío falló: se cortó
            raise SinEnlace(f"Se ha cortado el enlace con su PC ({type(e).__name__}).") from None
        finally:
            with self._cerrojo:
                self._esperan.pop(ident, None)
