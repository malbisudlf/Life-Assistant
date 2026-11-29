"""Veloz: el oído rápido de la llamada, en jacobo (CPU). Parche 55 de la voice-app.

En la pausa de una frase (los primeros ~300 ms de silencio), la voice-app manda lo dicho
y aquí, a la vez:

- **Parakeet TDT 0.6B v3** (NVIDIA, multilingüe; pesos a 4 bits) lo transcribe en
  ~0,4 s por CPU. Medido en el banco del oído (40 frases MLS por G.711, 1.218 palabras):
  WER 3,7 % frente al 3,5 % de turbo en la GPU (45 errores frente a 43), y 0,44 s frente a
  1,04 s en una orden de 3 s. Ese texto es ya el definitivo: no hace falta turbo detrás.
- **Smart Turn v3.2** (Pipecat, 8 M parámetros) dice, por el audio y no por el texto, si
  la frase ha acabado (0-1). Con la regla de texto de la voice-app, corta a media frase la
  mitad de veces (13 % frente a 24 % en las 173 muestras en español de su conjunto de
  prueba, pasadas por el teléfono) y cierra rápido las mismas (97,6 %).

Mismas reglas que el oído: nada a disco, llave en cabecera, y si falla, la voice-app
sigue por el camino de siempre (turbo / OpenAI).

  GET  /salud  → {ok, modelos}
  POST /pausa  cuerpo: PCM s16le mono; cabecera X-Hz (16000 por defecto)
               → {texto, fin, ms, ms_texto, ms_fin, segundos}
"""
import asyncio, hmac, logging, os, sys, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import onnx_asr
import onnxruntime as ort
from aiohttp import web
from transformers import WhisperFeatureExtractor

HOST = os.getenv("VELOZ_HOST", "127.0.0.1")
PUERTO = int(os.getenv("VELOZ_PUERTO", "8775"))
TOKEN = os.getenv("OIDO_TOKEN", "")
PARAKEET = os.getenv("VELOZ_PARAKEET", "/modelos/parakeet")
SMART_TURN = os.getenv("VELOZ_SMART_TURN", "/modelos/smart-turn-v3.2-cpu.onnx")
HILOS = int(os.getenv("VELOZ_HILOS", "2"))
MAX_SEG = 30
log = logging.getLogger("veloz")


def autorizado(request):
    if not TOKEN:
        return True
    dado = request.headers.get("X-Auth-Token", "")
    auth = request.headers.get("Authorization", "")
    if not dado and auth.lower().startswith("bearer "):
        dado = auth[7:].strip()
    return hmac.compare_digest(dado.encode(), TOKEN.encode())


@web.middleware
async def con_llave(request, handler):
    if not autorizado(request):
        return web.json_response({"error": "sin_credencial"}, status=401)
    return await handler(request)


class Modelos:
    def __init__(self):
        so = ort.SessionOptions(); so.intra_op_num_threads = HILOS; so.inter_op_num_threads = 1
        self.asr = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", PARAKEET, sess_options=so)
        so1 = ort.SessionOptions(); so1.intra_op_num_threads = 1; so1.inter_op_num_threads = 1
        self.turno = ort.InferenceSession(SMART_TURN, so1, providers=["CPUExecutionProvider"])
        self.fe = WhisperFeatureExtractor(chunk_length=8)
        # Dos hilos: texto y fin de turno a la vez
        self.pool = ThreadPoolExecutor(max_workers=2)

    def texto(self, audio):
        t0 = time.perf_counter()
        r = self.asr.recognize(audio, sample_rate=16000)
        return (r if isinstance(r, str) else str(r)).strip(), time.perf_counter() - t0

    def fin(self, audio):
        t0 = time.perf_counter()
        a = audio[-8 * 16000:]
        f = self.fe(a, sampling_rate=16000, return_tensors="np", padding="max_length",
                    max_length=8 * 16000, truncation=True, do_normalize=True)
        p = float(self.turno.run(None, {"input_features": f.input_features.astype(np.float32)})[0].reshape(-1)[0])
        return p, time.perf_counter() - t0


def a_16k(pcm, hz):
    audio = np.frombuffer(pcm[: len(pcm) & ~1], np.int16).astype(np.float32) / 32768
    if hz == 8000:  # el teléfono llega a 16 kHz; por si acaso, interpolación simple
        audio = np.interp(np.arange(0, len(audio), 0.5), np.arange(len(audio)), audio).astype(np.float32)
    return audio[-MAX_SEG * 16000:]


async def salud(request):
    return web.json_response({"ok": True, "modelos": {"texto": "parakeet-tdt-0.6b-v3 (4 bits)",
                                                      "fin": os.path.basename(SMART_TURN)}})


async def pausa(request):
    try:
        hz = int(request.headers.get("X-Hz", "16000"))
    except ValueError:
        hz = 0
    if hz not in (8000, 16000):
        return web.json_response({"error": "hz_no_valido"}, status=400)
    pcm = await request.read()
    if len(pcm) < hz // 5:  # menos de 0,1 s
        return web.json_response({"error": "sin_audio"}, status=400)
    m = request.app["modelos"]
    audio = a_16k(pcm, hz)
    t0 = time.perf_counter()
    bucle = asyncio.get_running_loop()
    (texto, st), (fin, sf) = await asyncio.gather(
        bucle.run_in_executor(m.pool, m.texto, audio), bucle.run_in_executor(m.pool, m.fin, audio))
    ms = round((time.perf_counter() - t0) * 1000)
    log.info("pausa: %.1f s de audio, texto %d ms, fin %.2f en %d ms, total %d ms",
             len(audio) / 16000, st * 1000, fin, sf * 1000, ms)  # nunca qué se dijo
    return web.json_response({"texto": texto, "fin": round(fin, 3), "ms": ms, "ms_texto": round(st * 1000),
                              "ms_fin": round(sf * 1000), "segundos": round(len(audio) / 16000, 2)})


def crea_app():
    app = web.Application(middlewares=[con_llave], client_max_size=4 * 1024 * 1024)
    app["modelos"] = Modelos()
    # Calentar: la primera pasada de cada modelo es lenta
    silencio = (np.random.default_rng(0).standard_normal(48000) * 0.01).astype(np.float32)
    for _ in range(2):
        app["modelos"].texto(silencio); app["modelos"].fin(silencio)
    app.router.add_get("/salud", salud)
    app.router.add_post("/pausa", pausa)
    return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
    if HOST not in ("127.0.0.1", "localhost", "::1") and not TOKEN:
        log.error("VELOZ_HOST=%s sin OIDO_TOKEN: no arranco escuchando fuera de local sin llave", HOST)
        sys.exit(2)
    web.run_app(crea_app(), host=HOST, port=PUERTO, print=None)
