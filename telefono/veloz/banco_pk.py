"""Parakeet TDT 0.6B v3 (onnx-asr, CPU) sobre el mismo banco que banco_whisper.py.
Uso: python banco_pk.py <etiqueta> <cuantizacion: int8|none> [hilos]"""
import sys, time, pathlib, re, statistics, unicodedata, wave
import numpy as np, jiwer, onnx_asr, onnxruntime as ort

DATOS = pathlib.Path.home() / "oido/datos/mls"
RES = pathlib.Path.home() / "oido/banco/resultados"
etiqueta, cuant = sys.argv[1], sys.argv[2]
hilos = int(sys.argv[3]) if len(sys.argv) > 3 else 6
so = ort.SessionOptions(); so.intra_op_num_threads = hilos; so.inter_op_num_threads = 1
t0 = time.perf_counter()
import os
modelo = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", os.environ.get("PK_DIR") or None, quantization=None if cuant == "none" else cuant,
                             sess_options=so)
print(f"cargado en {time.perf_counter()-t0:.1f} s", flush=True)
frases = [l.rstrip("\n").split("\t") for l in open(DATOS / "frases.tsv")]

def normaliza(t):
    t = unicodedata.normalize("NFC", t.lower())
    t = re.sub(r"[^\w\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()

def transcribe(wav):
    with wave.open(str(wav)) as w:
        pcm = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    return modelo.recognize(pcm, sample_rate=16000, language="es") if "language" in modelo.recognize.__code__.co_varnames else modelo.recognize(pcm, sample_rate=16000)

for _ in range(2): transcribe(DATOS / "tel3" / f"{frases[0][0]}.wav")  # calentar
t_corta, t_entera, rtf, refs, hips = [], [], [], [], []
with open(RES / f"{etiqueta}.tsv", "w") as out:
    for id_, hablante, dur, ref in frases:
        t0 = time.perf_counter(); transcribe(DATOS / "tel3" / f"{id_}.wav")
        t_corta.append(time.perf_counter() - t0)
        t0 = time.perf_counter(); hip = transcribe(DATOS / "tel" / f"{id_}.wav")
        dt = time.perf_counter() - t0
        t_entera.append(dt); rtf.append(dt / float(dur))
        refs.append(normaliza(ref)); hips.append(normaliza(hip))
        out.write(f"{id_}\t{dur}\t{t_corta[-1]:.3f}\t{dt:.3f}\t{hips[-1]}\n")
p95 = lambda xs: statistics.quantiles(xs, n=20)[18]
linea = (f"{etiqueta}\tWER {jiwer.wer(refs, hips)*100:.1f} %"
         f"\t3 s: mediana {statistics.median(t_corta)*1000:.0f} ms, p95 {p95(t_corta)*1000:.0f} ms"
         f"\tentera: RTF {statistics.median(rtf):.2f}, mediana {statistics.median(t_entera):.2f} s")
print(linea)
with open(RES / "resumen.tsv", "a") as r:
    r.write(linea + "\n")
