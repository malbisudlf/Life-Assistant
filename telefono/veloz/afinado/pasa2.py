import sys,json,glob,wave,time,resource,statistics as st,numpy as np
sys.path.insert(0,"/app"); import servidor
m=servidor.Modelos(); s=(np.random.default_rng(0).standard_normal(48000)*.01).astype(np.float32); [m.texto(s) for _ in range(2)]
lee=lambda f:(lambda w:servidor.a_16k(w.readframes(w.getnframes()),w.getframerate()))(wave.open(f))
if sys.argv[2]=="seg":
    json.dump({f.split("/")[-1][:-4]:m.texto(lee(f))[0] for f in sorted(glob.glob("/w/onnx/graba/seg/*.wav"))},open(f"/w/onnx/graba/{sys.argv[1]}.json","w"),ensure_ascii=False)
else:
    F=sorted(glob.glob("/banco/mls/tel3/*.wav")); L=[m.texto(lee(f))[1]*1000 for f in F for _ in range(2)]; G=[m.texto(lee(f)[:16000])[1]*1000 for f in F]
    rss=int([l for l in open("/proc/self/status") if "VmRSS" in l][0].split()[1])//1024
    print(sys.argv[1],"3 s: mediana %.0f p95 %.0f | 1 s: mediana %.0f | RSS %d MB, pico %d MB"%(st.median(L),st.quantiles(L,n=20)[18],st.median(G),rss,resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024),flush=True)
