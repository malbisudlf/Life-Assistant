import io, pathlib, subprocess, time, glob, sys, numpy as np, pyarrow.parquet as pq, onnxruntime as ort
from transformers import WhisperFeatureExtractor
fe = WhisperFeatureExtractor(chunk_length=8)
so = ort.SessionOptions(); so.intra_op_num_threads = 1; so.inter_op_num_threads = 1
s = ort.InferenceSession(str(pathlib.Path.home()/"oido/pk/smartturn/smart-turn-v3.2-cpu.onnx"), so)

def decodifica(b, telefono):
    cad = ["ffmpeg","-loglevel","error","-i","pipe:0"]
    if telefono:  # ida por G.711 a 8 kHz y vuelta, como en la llamada
        a = subprocess.run(cad+["-ar","8000","-ac","1","-f","mulaw","pipe:1"], input=b, capture_output=True).stdout
        b2 = subprocess.run(["ffmpeg","-loglevel","error","-f","mulaw","-ar","8000","-ac","1","-i","pipe:0","-ar","16000","-f","s16le","pipe:1"], input=a, capture_output=True).stdout
    else:
        b2 = subprocess.run(cad+["-ar","16000","-ac","1","-f","s16le","pipe:1"], input=b, capture_output=True).stdout
    return np.frombuffer(b2, np.int16).astype(np.float32)/32768

def prob(audio):
    audio = audio[-8*16000:]
    f = fe(audio, sampling_rate=16000, return_tensors="np", padding="max_length", max_length=8*16000, truncation=True, do_normalize=True)
    x = f.input_features.astype(np.float32)
    return float(s.run(None, {"input_features": x})[0].reshape(-1)[0])

t = pq.read_table(glob.glob(str(pathlib.Path.home()/"oido/pk/st-datos/data/*.parquet"))[0])
filas = [r for r in t.to_pylist() if r["language"] == "spa"]
for tel in (False, True):
    res, ts = [], []
    for r in filas:
        a = decodifica(r["audio"]["bytes"], tel)
        t0 = time.perf_counter(); p = prob(a); ts.append(time.perf_counter()-t0)
        res.append((p, r["endpoint_bool"], r["synthetic"]))
    for thr in (0.5, 0.7, 0.85):
        tp = sum(1 for p,y,_ in res if p>=thr and y); fp = sum(1 for p,y,_ in res if p>=thr and not y)
        fn = sum(1 for p,y,_ in res if p<thr and y); tn = sum(1 for p,y,_ in res if p<thr and not y)
        print(f"{'teléfono' if tel else 'original'} umbral {thr}: acierto {(tp+tn)/len(res)*100:.1f} %  "
              f"corta a media frase {fp}/{fp+tn} ({fp/(fp+tn)*100:.1f} %)  ve el final {tp}/{tp+fn} ({tp/(tp+fn)*100:.1f} %)")
    print("  inferencia mediana ms", round(sorted(ts)[len(ts)//2]*1000,1), "p95", round(sorted(ts)[int(len(ts)*.95)]*1000,1),
          "| reales:", sum(1 for _,_,sy in res if not sy), "de", len(res))

# --- combinado: Smart Turn + la regla de texto de anticipo.js (pareceCompleta) -------------
import re, onnx_asr
A_MEDIAS = re.compile(r"(?:^|\s)(?:y|e|o|u|ni|que|de|del|a|al|en|por|para|con|sin|pero|porque|si|como|cuando|donde|el|la|los|las|un|una|unos|unas|mi|mis|tu|tus|su|sus|me|te|se|lo|le|les|nos|es|eh|em|mm+|este|esto|esta|pues|entonces|o sea|a ver|tambien|también|mas|más|muy|ya que|y que)$", re.I)
def parece_completa(t):
    s_ = (t or "").strip()
    if len(s_) < 2 or re.search(r"(?:\.\.\.|…|,|:|;|-)$", s_): return False
    sin = re.sub(r"[.?!¿¡\"»”]+$", "", s_).strip()
    return len(sin) > 0 and not A_MEDIAS.search(sin)
so2 = ort.SessionOptions(); so2.intra_op_num_threads = 2
pk = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", str(pathlib.Path.home()/"oido/pk/modelo-w4-b32-asim-a0"), sess_options=so2)
datos = []
for r in filas:
    a = decodifica(r["audio"]["bytes"], True)
    datos.append((prob(a), parece_completa(pk.recognize(a, sample_rate=16000)), r["endpoint_bool"]))
def informe(nombre, decide):
    fp = sum(1 for d in datos if decide(d) and not d[2]); tn = sum(1 for d in datos if not decide(d) and not d[2])
    tp = sum(1 for d in datos if decide(d) and d[2]); fn = sum(1 for d in datos if not decide(d) and d[2])
    print(f"{nombre:38s} corta a media frase {fp/(fp+tn)*100:5.1f} %   cierra rápido al acabar {tp/(tp+fn)*100:5.1f} %")
informe("texto solo (lo de hoy)", lambda d: d[1])
for thr in (0.5, 0.7, 0.85, 0.95):
    informe(f"Smart Turn >= {thr} Y texto", lambda d, thr=thr: d[0] >= thr and d[1])
