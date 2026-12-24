"""Paso 3 (contenedor de NeMo): el banco entero, ya degradado a teléfono, en un solo pcm + índice."""
import sys,json,random,pathlib,glob,wave,numpy as np
sys.argv=["x","05:30"]; sys.path.insert(0,"/w"); from entrena import *
torch.set_num_threads(2); B=pathlib.Path("/w/onnx/banco"); I=[];o=open(B/"todo.pcm","wb");pos=0
def mete(cj,ref,x,**k):
    global pos
    y=(np.clip(x,-1,1)*32767).astype(np.int16); y.tofile(o); I.append(dict(cj=cj,ref=ref,ini=pos,n=len(y),**k)); pos+=len(y)
E=examenes()
for cj in ("banco40","silabas","reales"):
    for x,t,c in E[cj]: mete(cj,t,x,clase=c)
r=random.Random(77); z=np.zeros(4000,np.float32); D=json.load(open(B/"dev.json"))
P=lambda i:np.fromfile(B/"dev"/f"{i}.pcm",np.int16).astype(np.float32)/32768
for k,d in enumerate([d for d in D if d["wer"]]):
    s=40 if k%2 else r.uniform(5,20); mete("dev320",d["ref"],telefono(P(d["fila"]),r,snr=s),clase="limpio" if k%2 else "ruido",voz=d["voz"])
C=[]
for f in json.load(open(B/"marcas.json")):
    x=P(f["fila"]); w=f["w"]; ref=norm([d for d in D if d["fila"]==f["fila"]][0]["ref"])
    for j,(p,a,b) in enumerate(w):
        q=" ".join(norm(p)); fin=min(w[j+1][1] if j+1<len(w) else len(x)/16000,a+.6)
        if not q or q=="si" or q not in ref or fin-a<.1: continue
        i0=max(0,int((a-.06)*16000)); i1=int((fin+.02)*16000)
        c=x[i0:i1].copy()
        if len(c)<2400 or np.abs(c).max()<.01: continue
        g=min(160,len(c)//4); c[:g]*=np.linspace(0,1,g); c[-g:]*=np.linspace(1,0,g)
        C.append(("si" if q=="sí" else "no" if q=="no" else "otra",p.strip(".,;:¡!¿?«»\"—-"),c,f["voz"]))
r.shuffle(C); cu={"si":200,"no":150,"otra":250}
for c,p,x,v in C:
    if c=="otra" and len(p)>4: continue
    if cu[c]<=0: continue
    cu[c]-=1; y=np.concatenate([z,x,z,z])
    for s in (30,8): mete("cortes",p,telefono(y,r,snr=s),clase=c,voz=v)
print("cortes",{c:sum(1 for i in I if i["cj"]=="cortes" and i["clase"]==c)//2 for c in cu},"voces",len({i["voz"] for i in I if i["cj"]=="cortes"}))
G=torch.Generator().manual_seed(3)                      # nadie contesta: ruido solo, y trozos sin sentido de otra gente
for k in range(80):
    n=int(r.uniform(.5,2.5)*16000); x=F.lowpass_biquad(torch.randn(n//2,generator=G),8000,r.uniform(200,3000)); x=x/x.abs().max()*r.uniform(.02,.5)
    if k%4==0: x*=torch.exp(-torch.arange(len(x))/r.uniform(300,2000))   # golpes
    x=F.mu_law_decoding(F.mu_law_encoding(x,256),256); mete("ruido","",F.resample(x,8000,16000).numpy(),clase="ruido solo")
for k in range(320):
    d=r.choice(D); x=P(d["fila"]); n=int(r.uniform(.25,1.)*16000); a=r.randrange(0,max(1,len(x)-n)); mete("ruido","",telefono(np.concatenate([z,x[a:a+n],z]),r,snr=r.uniform(3,20)),clase="retazo",fila=d["fila"])
for d in json.load(open(B/"ordenes.json")):
    with wave.open(str(B/"ordenes"/(d["n"]+".wav"))) as w: x=hz16(np.frombuffer(w.readframes(w.getnframes()),np.int16).astype(np.float32)/32768,w.getframerate())
    x=np.concatenate([z,x,z,z])
    for s in (30,8): mete("ordenes",d["ref"],telefono(x,r,snr=s),clase=d["voz"],snr=s)
for f in sorted(glob.glob("/mikel/*.wav")):
    with wave.open(f) as w: x=hz16(np.frombuffer(w.readframes(w.getnframes()),np.int16).astype(np.float32)/32768,w.getframerate())
    n=pathlib.Path(f).stem; mete("mikel","",x,clase=n,snr=99)
    for s in (20,12,8,4,2):
        for q in range(2): mete("mikel","",telefono(x,r,snr=s),clase=n,snr=s)
json.dump(I,open(B/"todo.json","w"),ensure_ascii=False); import collections; print(collections.Counter(i["cj"] for i in I),pos/16000/3600,"h")
