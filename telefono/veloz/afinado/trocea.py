import wave,glob,json,numpy as np,os
O="/mnt/media/oido-es/onnx/graba/seg"; os.makedirs(O,exist_ok=True); M=[]
def pon(n,x,hz=16000):
    with wave.open(f"{O}/{n}.wav","wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(hz); w.writeframes(x.astype(np.int16).tobytes())
for f in sorted(glob.glob("/mnt/media/oido-es/onnx/graba/*.wav")):
    w=wave.open(f); a=np.frombuffer(w.readframes(w.getnframes()),np.int16).reshape(-1,2).astype(np.float32)
    if len(a)<8000: continue
    for ch in (0,1):
        x=a[:,ch]; e=np.sqrt((x[:len(x)//80*80].reshape(-1,80)**2).mean(1)+1); v=e>max(150,np.percentile(e,97)*.06); i=0
        while i<len(v):
            if not v[i]: i+=1; continue
            j=i;h=0
            while j<len(v) and h<60: h=0 if v[j] else h+1; j+=1
            if (j-h-i)>=20:
                s=x[max(0,i-20)*80:(j-h+30)*80]; y=np.interp(np.arange(0,len(s),.5),np.arange(len(s)),s); n=f"{os.path.basename(f)[:4]}_{ch}_{i:05d}"; pon(n,y); M.append((n,round(len(s)/8000,1)))
            i=j
for f in sorted(glob.glob("/mnt/media/oido-mikel/*.wav")): 
    w=wave.open(f); print(w.getparams()); a=np.frombuffer(w.readframes(w.getnframes()),np.int16); pon("mikel_"+os.path.basename(f)[:19],a,w.getframerate())
I=json.load(open("/mnt/media/oido-es/onnx/banco/todo.json")); A=np.memmap("/mnt/media/oido-es/onnx/banco/todo.pcm",mode="r",dtype=np.int16)
for k,i in enumerate(I):
    if i["cj"]=="reales" and i["ref"] in("Y.","Que sí.") and i["clase"][5:] in ("4589","13325"): pon(f"dudoso_{k}_{i['ref'][:1]}",np.array(A[i["ini"]:i["ini"]+i["n"]]))
print(M)
