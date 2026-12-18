"""El buscador de la vida, en jacobo: guarda y busca lo que le manda el backend.

Corre en jacobo porque allí no estorba (caja no carga con nada pesado) y porque el texto
no sale de casa: el índice vive en un fichero de jacobo y solo viaja lo que Jarvis
encuentra al buscar, como cuando lee un WhatsApp. La lógica está en `indice.py`; aquí
solo hay HTTP. Ver docs/VIDA.md.

Las reglas de los otros servicios de jacobo (oído, huella, voz):

1. NADA QUE ESCUCHE FUERA DE LOCAL SIN CREDENCIAL: con `VIDA_HOST` distinto de 127.0.0.1
   no arranca sin `VIDA_TOKEN`, y el token va en cabecera (`X-Auth-Token` o
   `Authorization: Bearer`), nunca en la URL. Aquí más que en ningún otro: lo que hay
   detrás son sus mensajes.
2. EL REGISTRO NO DICE QUÉ SE BUSCA NI QUÉ SE GUARDA: cuántos y cuánto tardó, nada más.

API (todo con llave salvo `/vivo`):

  GET  /vivo     → {ok}                                  (el healthcheck de Docker)
  GET  /salud    → {ok, fuentes: {fuente: {n, ultimo}}}
  POST /indexar  {documentos: [{id, fuente, fecha, titulo, texto, quien, extra}]}
                 → {guardados, rechazados}               (como mucho MAX_LOTE por petición)
  POST /buscar   {consulta, fuentes?, desde?, hasta?, limite?}
                 → {modo, palabras, resultados: [{id, fuente, fecha, titulo, quien, fragmento}]}
  POST /listar   {desde, hasta, fuentes?, limite?}       (ISO en UTC; `hasta` no entra)
                 → {total, documentos: [{id, fuente, fecha, titulo, quien, fragmento}]}
  POST /olvidar  {fuente} o {ids: [...]}                 → {borrados}

  El catálogo (archivos y adjuntos, ver indice.py):
  POST /pendientes {fuentes, limite?}   → {total, documentos}  (legibles sin resumen al día)
  POST /resumir    {id, version, resumen} → {guardado, aplicado}
  POST /obtener    {ids}                 → {documentos}  (con su `extra`: dónde está)
  POST /podar      {fuente, pasada}      → {borrados}   (lo que no se vio en una pasada entera)
  POST /contexto   {ids, alrededor?}     → {contextos: {id: [documentos]}}  (el chat alrededor)

Por significado (fase 2, 2026-12-18): con `SIGNIFICADO_URL` (el llama-server de bge-m3 en la
RX 580, servicio `significado` del compose), un trabajador de fondo le pide los vectores de
lo que no lo tiene, de poco en poco, y `/buscar` pide el de la consulta (con un tope corto:
si tarda, se busca solo por palabras). Sin la variable, todo como antes.
"""

import asyncio
import hmac
import json
import logging
import os
import sys
import time

import aiohttp
from aiohttp import web

import fichas
from indice import DocumentoMalo, Indice

HOST     = os.getenv("VIDA_HOST", "127.0.0.1")
PUERTO   = int(os.getenv("VIDA_PUERTO", "8773"))
TOKEN    = os.getenv("VIDA_TOKEN", "")
RUTA_DB  = os.getenv("VIDA_DB", "/datos/vida.db")
MAX_LOTE = 500
MAX_CUERPO = 8 * 1024 * 1024
# Las fichas (2026-12-18): el cerebro de Qwen, en solo lectura, si se monta. Ver fichas.py.
CEREBRO_DB = os.getenv("CEREBRO_DB", "")
SIGNIFICADO_URL   = os.getenv("SIGNIFICADO_URL", "").rstrip("/")
SIGNIFICADO_LOTE  = int(os.getenv("SIGNIFICADO_LOTE", "16"))
# La consulta espera poco: una búsqueda sin significado es mejor que una búsqueda lenta.
SIGNIFICADO_CONSULTA_S = float(os.getenv("SIGNIFICADO_CONSULTA_S", "1.5"))
# Entre lote y lote, respiro: la RX 580 es también la de la visión y la de Jellyfin.
SIGNIFICADO_PAUSA_S = float(os.getenv("SIGNIFICADO_PAUSA_S", "0.5"))

log = logging.getLogger("vida")


def autorizado(request) -> bool:
    if not TOKEN:
        return True                      # solo posible en 127.0.0.1 (ver principal)
    dado = request.headers.get("X-Auth-Token", "")
    if not dado and request.headers.get("Authorization", "").startswith("Bearer "):
        dado = request.headers["Authorization"][7:]
    return hmac.compare_digest(dado.encode(), TOKEN.encode())


@web.middleware
async def con_llave(request, handler):
    if request.path != "/vivo" and not autorizado(request):
        return web.json_response({"error": "sin_credencial"}, status=401)
    return await handler(request)


async def _json(request) -> dict:
    try:
        datos = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise web.HTTPBadRequest(text='{"error": "json_no_valido"}', content_type="application/json")
    if not isinstance(datos, dict):
        raise web.HTTPBadRequest(text='{"error": "json_no_valido"}', content_type="application/json")
    return datos


async def vectorizar(sesion, textos: list, espera_s: float = 30.0) -> list:
    """Los vectores de unos textos, del endpoint de OpenAI que da llama-server
    (`/v1/embeddings`). Lanza si no contesta bien: quien llama decide qué hacer."""
    async with sesion.post(SIGNIFICADO_URL + "/v1/embeddings",
                           json={"input": textos, "model": "bge-m3"},
                           timeout=aiohttp.ClientTimeout(total=espera_s)) as r:
        if r.status != 200:
            raise RuntimeError(f"significado: {r.status}")
        datos = await r.json()
    filas = sorted(datos.get("data") or [], key=lambda d: d.get("index", 0))
    if len(filas) != len(textos):
        raise RuntimeError("significado: no devuelve un vector por texto")
    return [f["embedding"] for f in filas]


async def trabajador_vectores(app):
    """Va calculando los vectores pendientes, los más nuevos antes. Duerme si no hay nada
    o si el modelo no contesta (jacobo arrancando, la GPU ocupada)."""
    indice = app["indice"]
    sesion = app["sesion"]
    hechos, desde = 0, time.monotonic()
    while True:
        try:
            pend = await asyncio.to_thread(indice.pendientes_vector, SIGNIFICADO_LOTE)
            if not pend:
                if hechos:
                    log.info("vectores: %d nuevos en %d s (%d en total)", hechos,
                             int(time.monotonic() - desde), indice.n_vectores())
                    hechos = 0
                await asyncio.sleep(60)
                desde = time.monotonic()
                continue
            vecs = await vectorizar(sesion, [t or "-" for _, _, t in pend])
            hechos += await asyncio.to_thread(
                indice.poner_vectores, [(i, h, v) for (i, h, _), v in zip(pend, vecs)])
            await asyncio.sleep(SIGNIFICADO_PAUSA_S)
        except asyncio.CancelledError:
            raise
        except Exception as e:   # noqa: BLE001
            log.warning("vectores: en pausa (%s)", type(e).__name__)
            await asyncio.sleep(120)


async def _al_arrancar(app):
    if SIGNIFICADO_URL and indice_con_vectores(app["indice"]):
        app["sesion"] = aiohttp.ClientSession()
        app["trabajador"] = asyncio.create_task(trabajador_vectores(app))


async def _al_parar(app):
    tarea = app.get("trabajador")
    if tarea:
        tarea.cancel()
    if app.get("sesion"):
        await app["sesion"].close()


def indice_con_vectores(indice) -> bool:
    return getattr(indice, "matriz", None) is not None


async def vivo(request):
    return web.json_response({"ok": True})


async def salud(request):
    fuentes = await asyncio.to_thread(request.app["indice"].estado)
    return web.json_response({"ok": True, "fuentes": fuentes,
                              "vectores": request.app["indice"].n_vectores()})


async def indexar(request):
    docs = (await _json(request)).get("documentos")
    if not isinstance(docs, list):
        return web.json_response({"error": "sin_documentos"}, status=400)
    if len(docs) > MAX_LOTE:
        return web.json_response({"error": "lote_grande", "max": MAX_LOTE}, status=413)
    inicio = time.monotonic()
    r = await asyncio.to_thread(request.app["indice"].guardar, docs)
    log.info("indexar: %d guardados, %d rechazados en %d ms", r["guardados"], r["rechazados"],
             int((time.monotonic() - inicio) * 1000))
    return web.json_response(r)


async def buscar(request):
    datos = await _json(request)
    consulta = str(datos.get("consulta") or "")[:300]
    fuentes = datos.get("fuentes") if isinstance(datos.get("fuentes"), list) else None
    inicio = time.monotonic()
    vector = None
    if request.app.get("sesion") and consulta.strip():
        try:
            vector = (await vectorizar(request.app["sesion"], [consulta], SIGNIFICADO_CONSULTA_S))[0]
        except Exception as e:   # noqa: BLE001
            log.info("buscar: sin significado (%s)", type(e).__name__)
    r = await asyncio.to_thread(request.app["indice"].buscar, consulta, fuentes,
                                str(datos.get("desde") or ""), str(datos.get("hasta") or ""),
                                datos.get("limite") or 10, vector)
    if r["resultados"]:
        r["fichas"] = await asyncio.to_thread(_fichas, request.app, r["resultados"])
    log.info("buscar: %d palabras, %d resultados (%s) en %d ms", len(r["palabras"]),
             len(r["resultados"]), r["modo"] or "nada", int((time.monotonic() - inicio) * 1000))
    return web.json_response(r)


def _fichas(app, resultados) -> list:
    cerebro = app["cerebro"].get("con")
    if cerebro is None and CEREBRO_DB and time.monotonic() - app["cerebro"].get("probado", -1e9) > 600:
        app["cerebro"]["probado"] = time.monotonic()      # aún no está: se reintenta luego
        cerebro = app["cerebro"]["con"] = fichas.abrir_cerebro(CEREBRO_DB)
    try:
        return app["indice"].leer(fichas.fichas, resultados, cerebro)
    except Exception as e:   # noqa: BLE001 — sin fichas, la búsqueda sigue valiendo
        log.warning("fichas: sin ellas (%s)", type(e).__name__)
        return []


async def listar(request):
    datos = await _json(request)
    fuentes = datos.get("fuentes") if isinstance(datos.get("fuentes"), list) else None
    inicio = time.monotonic()
    r = await asyncio.to_thread(request.app["indice"].listar, str(datos.get("desde") or ""),
                                str(datos.get("hasta") or ""), fuentes, datos.get("limite") or 200)
    log.info("listar: %d de %d en %d ms", len(r["documentos"]), r["total"],
             int((time.monotonic() - inicio) * 1000))
    return web.json_response(r)


async def olvidar(request):
    datos = await _json(request)
    ids = datos.get("ids") if isinstance(datos.get("ids"), list) else None
    n = await asyncio.to_thread(request.app["indice"].olvidar, str(datos.get("fuente") or ""), ids)
    log.info("olvidar: %d borrados", n)
    return web.json_response({"borrados": n})


async def pendientes(request):
    datos = await _json(request)
    fuentes = datos.get("fuentes") if isinstance(datos.get("fuentes"), list) else None
    r = await asyncio.to_thread(request.app["indice"].pendientes, fuentes, datos.get("limite") or 50,
                                str(datos.get("sin") or ""), bool(datos.get("fotos")))
    log.info("pendientes: %d de %d", len(r["documentos"]), r["total"])
    return web.json_response(r)


async def resumir(request):
    datos = await _json(request)
    try:
        r = await asyncio.to_thread(request.app["indice"].resumir, str(datos.get("id") or ""),
                                    str(datos.get("version") or ""), str(datos.get("resumen") or ""))
    except DocumentoMalo:
        return web.json_response({"error": "falta_id_o_version"}, status=400)
    log.info("resumir: %s", "aplicado" if r["aplicado"] else "guardado")
    return web.json_response(r)


async def obtener(request):
    datos = await _json(request)
    ids = datos.get("ids") if isinstance(datos.get("ids"), list) else []
    r = await asyncio.to_thread(request.app["indice"].obtener, ids)
    log.info("obtener: %d", len(r["documentos"]))
    return web.json_response(r)


async def contexto(request):
    datos = await _json(request)
    ids = datos.get("ids") if isinstance(datos.get("ids"), list) else []
    r = await asyncio.to_thread(request.app["indice"].contexto, ids, datos.get("alrededor") or 4)
    log.info("contexto: %d", len(r["contextos"]))
    return web.json_response(r)


async def podar(request):
    datos = await _json(request)
    n = await asyncio.to_thread(request.app["indice"].podar, str(datos.get("fuente") or ""),
                                str(datos.get("pasada") or ""))
    log.info("podar: %d borrados", n)
    return web.json_response({"borrados": n})


def crear_app(indice: Indice) -> web.Application:
    app = web.Application(middlewares=[con_llave], client_max_size=MAX_CUERPO)
    app["indice"] = indice
    app["cerebro"] = {"con": None}
    app.on_startup.append(_al_arrancar)
    app.on_cleanup.append(_al_parar)
    app.router.add_get("/vivo", vivo)
    app.router.add_get("/salud", salud)
    app.router.add_post("/indexar", indexar)
    app.router.add_post("/buscar", buscar)
    app.router.add_post("/listar", listar)
    app.router.add_post("/olvidar", olvidar)
    app.router.add_post("/pendientes", pendientes)
    app.router.add_post("/resumir", resumir)
    app.router.add_post("/obtener", obtener)
    app.router.add_post("/podar", podar)
    app.router.add_post("/contexto", contexto)
    return app


def principal():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s",
                        stream=sys.stdout)
    if HOST not in ("127.0.0.1", "localhost") and not TOKEN:
        log.error("VIDA_HOST=%s sin VIDA_TOKEN: no arranco escuchando fuera sin llave", HOST)
        sys.exit(2)
    web.run_app(crear_app(Indice(RUTA_DB)), host=HOST, port=PUERTO, access_log=None)


if __name__ == "__main__":
    principal()
