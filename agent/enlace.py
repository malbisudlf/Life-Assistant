#!/usr/bin/env python3
"""El enlace del PC con su Jarvis: las herramientas de `pc_mcp.py`, sin abrir ningún puerto.

Lo lanza `escritorio.py` si `~/.jarvis-pc/escritorio.env` lleva `JARVIS_ENLACE=1` (lo pone el
instalador de una cuenta; ver docs/CUENTAS.md, «Su PC»). Abre un WebSocket a `/pc/enlace` de su
backend con la sesión que ya tiene el reactor, y contesta lo que le pidan por ahí. El nivel
(`PC_MCP_NIVEL`) y los frenos son los de siempre: lo que el nivel no permite no existe.

Vive lo que viva el reactor: cerrarlo es también quitarle a Jarvis las manos.
"""
import asyncio
import json
import logging
import os
import platform
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

DIR = Path(os.environ.get("JARVIS_ESCRITORIO_DIR") or Path.home() / ".jarvis-pc")
MAX = 8 * 1024 * 1024
log = logging.getLogger("enlace")


def sesion() -> tuple:
    """(dirección, token) de ahora. Se relee en cada intento: el token lo renueva el reactor."""
    base = os.environ.get("JARVIS_BACKEND", "")
    try:
        for linea in (DIR / "escritorio.env").read_text(encoding="utf-8").splitlines():
            clave, _, valor = linea.strip().partition("=")
            if clave == "JARVIS_BACKEND" and not base:
                base = valor.strip()
    except OSError:
        pass
    try:
        token = str(json.loads((DIR / "escritorio.json").read_text(encoding="utf-8")).get("token") or "")
    except (OSError, ValueError, AttributeError):
        token = ""
    return base.rstrip("/"), token


def a_resultado(devuelto) -> dict:
    """Lo que devuelve `FastMCP.call_tool` (una lista, o la lista y lo estructurado), como un
    resultado MCP que se puede mandar en JSON."""
    contenido = devuelto[0] if isinstance(devuelto, tuple) else devuelto
    return {"isError": False,
            "content": [c.model_dump(mode="json", exclude_none=True) for c in contenido]}


def ejecutar(servidor, herramienta: str, argumentos: dict) -> dict:
    try:
        return a_resultado(asyncio.run(servidor.call_tool(herramienta, argumentos)))
    except Exception as e:   # noqa: BLE001 — el fallo de una herramienta es una respuesta
        return {"isError": True, "content": [{"type": "text", "text": str(e)[:500]}]}


async def atender(ws, servidor, hilo) -> None:
    async for texto in ws:
        try:
            pedido = json.loads(texto)
            ident, herramienta = str(pedido["id"]), str(pedido["herramienta"])
            argumentos = dict(pedido.get("argumentos") or {})
        except (ValueError, KeyError, TypeError):
            continue
        log.info("pide %s", herramienta)      # el qué, nunca los argumentos
        resultado = await asyncio.get_running_loop().run_in_executor(
            hilo, ejecutar, servidor, herramienta, argumentos)
        await ws.send(json.dumps({"id": ident, "resultado": resultado}, ensure_ascii=False))


async def _cerrar_si_muere(vivo, ws) -> None:
    while vivo():
        await asyncio.sleep(2)
    await ws.close()


async def vivir(vivo=lambda: True, conectar=None, crear=None, pausa: float = 5.0) -> None:
    if conectar is None:
        from websockets.asyncio.client import connect as conectar
    if crear is None:
        from pc_mcp import crear_servidor as crear
    # Un solo hilo para todo lo de Windows: UI Automation es COM, y COM es de su hilo.
    hilo = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pc")
    servidor = await asyncio.get_running_loop().run_in_executor(hilo, crear)
    espera, dicho = pausa, ""
    while vivo():
        base, token = sesion()
        motivo = "sin sesión todavía"
        if base and token:
            url = base.replace("https://", "wss://", 1).replace("http://", "ws://", 1) + "/pc/enlace"
            motivo = "se cerró"
            try:
                async with conectar(url, open_timeout=10, max_size=MAX) as ws:
                    await ws.send(json.dumps({"token": token, "nombre": platform.node()}))
                    if json.loads(await asyncio.wait_for(ws.recv(), 10)).get("tipo") == "listo":
                        log.info("enlazado")
                        espera, dicho = pausa, ""
                        guardia = asyncio.create_task(_cerrar_si_muere(vivo, ws))
                        try:
                            await atender(ws, servidor, hilo)
                        finally:
                            guardia.cancel()
            except Exception as e:   # noqa: BLE001 — sin red, dormido o la sesión caducada
                motivo = type(e).__name__
        if motivo != dicho:
            log.info("sin enlace: %s", motivo)
            dicho = motivo
        if not vivo():
            break
        await asyncio.sleep(espera)
        # Con sesión y sin red, cada vez más despacio; esperando la contraseña, no.
        espera = min(espera * 2, 60) if token else pausa


def main() -> None:
    logging.basicConfig(filename=str(DIR / "enlace.log"), level=logging.INFO, encoding="utf-8",
                        format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("websockets").setLevel(logging.WARNING)
    import ctypes
    ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\JarvisEnlace")
    if ctypes.windll.kernel32.GetLastError() == 183:      # ya hay uno
        return
    # Las coordenadas de UI Automation son píxeles físicos (ver escritorio.py).
    try:
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:   # noqa: BLE001
        pass
    vivo = lambda: True
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        import psutil
        try:
            vivo = psutil.Process(int(sys.argv[1])).is_running
        except psutil.Error:
            return
    asyncio.run(vivir(vivo))


if __name__ == "__main__":
    main()
