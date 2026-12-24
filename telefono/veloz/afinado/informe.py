import json,re,unicodedata,collections,random,sys,os
os.chdir(os.path.dirname(os.path.abspath(__file__))); sys.stdout.reconfigure(encoding="utf-8")
def norm(t): return re.sub(r"\s+"," ",re.sub(r"[^\w\s]"," ",unicodedata.normalize("NFC",t.lower()))).strip().split()
def dist(a,b):
    p=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        q=[i]
        for j,y in enumerate(b,1): q.append(min(p[j]+1,q[-1]+1,p[j-1]+(x!=y)))
        p=q
    return p[-1]
I=json.load(open("res/todo.json",encoding="utf-8")); D=json.load(open("res/decide.json")); K=[k for k in("prod","original","nuevo") if k in D]
R={k:json.load(open(f"res/{k}.json",encoding="utf-8")) for k in K}; V=set(open("res/vocab.txt",encoding="utf-8").read().split()) if os.path.exists("res/vocab.txt") else None
raro=lambda t:bool(re.search(r"[^\x00-\x7FáéíóúüñÁÉÍÓÚÜÑ¿¡«»…—ºª€’“”]",t))
def fuera(t): w=norm(t); return raro(t) or (V and w and not any(x in V or x.isdigit() for x in w))
def wer(ix):
    print("   n",len(ix),"palabras",sum(len(norm(I[i]["ref"])) for i in ix),end=" | ")
    E={k:[dist(norm(I[i]["ref"]),norm(R[k][i]["t"])) for i in ix] for k in K}; N=[len(norm(I[i]["ref"])) for i in ix]
    for k in K: print(k,"%.2f"%(100*sum(E[k])/sum(N)),"(%d)"%sum(E[k]),end=" ")
    r=random.Random(1); d=[]
    for _ in range(2000): s=[r.randrange(len(ix)) for _ in ix]; d.append(100*(sum(E["nuevo"][j]-E["prod"][j] for j in s))/sum(N[j] for j in s))
    d.sort(); print("| nuevo-prod IC95 [%.2f, %.2f]"%(d[50],d[1950]))
S=lambda **f:[i for i,x in enumerate(I) if all(x.get(k)==v for k,v in f.items())]
for t,f in (("banco40",dict(cj="banco40")),("dev320",dict(cj="dev320")),("dev320 limpio",dict(cj="dev320",clase="limpio")),("dev320 ruido",dict(cj="dev320",clase="ruido")),("ordenes",dict(cj="ordenes")),("ordenes 30dB",dict(cj="ordenes",snr=30)),("ordenes 8dB",dict(cj="ordenes",snr=8)),("ordenes carlfm (voz no vista)",dict(cj="ordenes",clase="es_ES-carlfm-x_low")),("reales",dict(cj="reales"))): print(t); wer(S(**f))
for v in sorted({x["voz"] for x in I if x["cj"]=="dev320"}):
    ix=S(cj="dev320",voz=v); n=sum(len(norm(I[i]["ref"])) for i in ix); print("  voz",v,n,*["%s %.1f"%(k,100*sum(dist(norm(I[i]["ref"]),norm(R[k][i]["t"])) for i in ix)/n) for k in K])
print("\n== decisiones (voto del parche 62), por conjunto")
G={"silabas":S(cj="silabas"),"silabas voz no vista":[i for i in S(cj="silabas") if "carlfm" in I[i]["clase"]],"reales":S(cj="reales"),"cortes si":S(cj="cortes",clase="si"),"cortes no":S(cj="cortes",clase="no"),"cortes otra":S(cj="cortes",clase="otra"),"ruido solo":S(cj="ruido",clase="ruido solo"),"retazos":S(cj="ruido",clase="retazo")}
for g,ix in G.items():
    print(g,"n",len(ix),"voces",len({I[i].get("voz") or I[i].get("clase") for i in ix}))
    for k in K:
        si=[i for i in ix if D["ref"][i]=="si"]; no=[i for i in ix if D["ref"][i]=="no"]; ot=[i for i in ix if D["ref"][i] not in("si","no")]
        v=lambda l,q:sum(D[k][i]["v"]==q for i in l)
        ex=sum(norm(I[i]["ref"])==norm(R[k][i]["t"]) for i in ix)
        print("  %-8s exactas %d | SI %d: si %d suena %d no %d | NO %d: no %d, si! %d | OTRO %d: si! %d suena %d no %d | vacio %d fuera %d"%(k,ex,len(si),v(si,"si"),v(si,"suena"),v(si,"no"),len(no),v(no,"no"),v(no,"si"),len(ot),v(ot,"si"),v(ot,"suena"),v(ot,"no"),sum(not R[k][i]["t"].strip() for i in ix),sum(bool(fuera(R[k][i]["t"])) for i in ix)))
        print("           falsos si:",collections.Counter((I[i]["ref"][:14],R[k][i]["t"][:16]) for i in no+ot if D[k][i]["v"]=="si").most_common(14))
print("\n== pareceCompleta")
for g,ix in {"ordenes":S(cj="ordenes"),"dev320":S(cj="dev320"),"banco40":S(cj="banco40"),"mikel":S(cj="mikel")}.items(): print(g,len(ix),{k:(sum(D[k][i]["c"] for i in ix),"coma",sum(R[k][i]["t"].strip().endswith(",") for i in ix),"punto",sum(R[k][i]["t"].strip()[-1:] in ".?!" for i in ix)) for k in K})
if "-o" in sys.argv:
    for i in S(cj="ordenes",snr=30): 
        if norm(R["prod"][i]["t"])!=norm(R["nuevo"][i]["t"]): print(I[i]["clase"][6:12],"|",I[i]["ref"],"| P:",R["prod"][i]["t"],"| N:",R["nuevo"][i]["t"])
if "-m" in sys.argv:
    for c in sorted({I[i]["clase"] for i in S(cj="mikel")}):
        print("==",c)
        for i in S(cj="mikel",clase=c): print("  ",I[i]["snr"],*["| %s: %s"%(k[0].upper(),R[k][i]["t"]) for k in K])
