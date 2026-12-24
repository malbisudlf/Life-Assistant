"""Dónde cae cada palabra en las filas de dev que tienen un sí o un no (para recortarlas)."""
import json,numpy as np,onnx_asr,onnxruntime as ort
so=ort.SessionOptions(); so.intra_op_num_threads=2; so.inter_op_num_threads=1
m=onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3","/prod",sess_options=so).with_timestamps(); R=[]
for x in json.load(open("/w/onnx/banco/dev.json")):
    if not x["cortar"]: continue
    a=np.fromfile(f"/w/onnx/banco/dev/{x['fila']}.pcm",np.int16).astype(np.float32)/32768; r=m.recognize(a,sample_rate=16000); w=[]
    for t,s in zip(r.tokens,r.timestamps):
        if t.startswith((" ","▁")) or not w: w.append([t.strip(" ▁"),float(s),float(s)])
        else: w[-1][0]+=t; w[-1][2]=float(s)
    R.append(dict(fila=x["fila"],voz=x["voz"],w=w))
json.dump(R,open("/w/onnx/banco/marcas.json","w"),ensure_ascii=False); print(len(R),R[0])
