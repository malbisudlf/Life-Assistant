"""Paso 1 (contenedor de NeMo): filas de dev que no se usaron en los exámenes, a pcm limpio 16 kHz."""
import sys,json,random,re,pathlib,numpy as np,pyarrow.parquet as pq
sys.path.insert(0,"/w"); from comun import *
torch.set_num_threads(2)
O=pathlib.Path("/w/onnx/banco"); (O/"dev").mkdir(parents=True,exist_ok=True)
t=pq.read_table("/w/datos/train/dev-00000-of-00001.parquet",memory_map=True); r=random.Random(11)
usadas={json.loads(l)["fila"] for l in open("/w/datos/prep/dev.jsonl")}
vistas=set([json.loads(l)["fila"] for l in open("/w/datos/prep/dev.jsonl")][:140])   # las 140 del examen de la noche
tr=t["transcript"].to_pylist(); sp=t["speaker_id"].to_pylist(); du=t["audio_duration"].to_pylist()
libres=[i for i in range(len(tr)) if i not in vistas]; por={}
for i in r.sample(libres,len(libres)): por.setdefault(sp[i],[]).append(i)
wer=[i for l in por.values() for i in l[:16]]
W=lambda i:norm(tr[i]); consi=[i for i in libres if "sí" in W(i)]; conno=[i for i in libres if "no" in W(i) and i not in consi]; r.shuffle(conno)
meta=[]
for i in sorted(set(wer)|set(consi)|set(conno[:110])):
    x=abre(t["audio"][i].as_py()["bytes"]); (np.clip(x,-1,1)*32767).astype(np.int16).tofile(O/"dev"/f"{i}.pcm")
    meta.append(dict(fila=i,voz=str(sp[i]),ref=tr[i],seg=len(x)/16000,wer=i in wer,cortar=i in consi or i in conno[:110]))
json.dump(meta,open(O/"dev.json","w"),ensure_ascii=False); print(len(meta),"wer",len(wer),"si",len(consi),"horas",sum(m["seg"] for m in meta)/3600)
v=set()
import glob
for f in glob.glob("/w/datos/train/train-*.parquet"): v|=set(map(str,pq.read_table(f,columns=["speaker_id"])["speaker_id"].to_pylist()))
print("voces de entreno",len(v),"comunes con dev",len(v&set(map(str,sp))))
