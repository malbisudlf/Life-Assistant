"""El MISMO código de veloz (servidor.Modelos) sobre el banco, en un proceso aparte. pasa.py <etiqueta>"""
import sys,json,os,time,resource,numpy as np
sys.path.insert(0,"/app"); import servidor
m=servidor.Modelos(); B="/w/onnx/banco/"; I=json.load(open(B+"todo.json")); A=np.memmap(B+"todo.pcm",mode="r",dtype=np.int16)
s=(np.random.default_rng(0).standard_normal(48000)*.01).astype(np.float32); [m.texto(s) for _ in range(2)]
if sys.argv[1]=="original": I=I[:353]    # control de la receta: banco40 y sílabas
R=[]; t0=time.time()
for k,i in enumerate(I):
    a=servidor.a_16k(A[i["ini"]:i["ini"]+i["n"]].tobytes(),16000); t,dt=m.texto(a); R.append(dict(t=t,ms=round(dt*1000)))
    if k%200==0: print(k,len(I),round(time.time()-t0),flush=True); json.dump(R,open(B+sys.argv[1]+".json","w"),ensure_ascii=False)
json.dump(R,open(B+sys.argv[1]+".json","w"),ensure_ascii=False); print("FIN",round(time.time()-t0),"pico MB",resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024,flush=True)
