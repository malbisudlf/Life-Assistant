// El lienzo: al lado del chat, el programa que escribe Jacobo. Mientras lo escribe se ve el
// código crecer; al cerrarlo, arranca. Cada cambio es una versión, y se puede volver atrás.
import { useEffect, useMemo, useRef, useState } from "react";
import { documento, nombreArchivo, SANDBOX } from "./programa";

export default function Lienzo({ t, versiones, indice, alElegir, escribiendo, tokensS, alArreglar, alCerrar, ocupado }) {
  const [pestana, setPestana] = useState("vista");
  const [partida, setPartida] = useState(0);        // sube al reiniciar: iframe nuevo
  const [fallo, setFallo] = useState(null);         // { de: clave, texto }
  const [copiado, setCopiado] = useState(false);
  const [fuera, setFuera] = useState(null);         // clave de la partida que quiso irse a otra web
  const cargasRef = useRef({});
  const marcoRef = useRef(null);
  const cajaRef = useRef(null);
  const codigoRef = useRef(null);

  const enDirecto = !!escribiendo;
  const pagina = escribiendo || versiones[indice];
  const clave = `${indice}-${partida}`;
  const codigo = pagina?.codigo || "";
  const srcDoc = useMemo(() => (enDirecto ? "" : documento(codigo)), [enDirecto, codigo]);
  const verCodigo = enDirecto || pestana === "codigo";

  useEffect(() => {
    const alRecibir = e => {
      // Solo de NUESTRO iframe: su origen es «null», así que se comprueba la ventana.
      if (!marcoRef.current || e.source !== marcoRef.current.contentWindow) return;
      if (e.data?.lienzo === "error") setFallo({ de: clave, texto: String(e.data.texto || "error").slice(0, 300) });
    };
    window.addEventListener("message", alRecibir);
    return () => window.removeEventListener("message", alRecibir);
  }, [clave]);

  useEffect(() => {
    if (enDirecto && codigoRef.current) codigoRef.current.scrollTop = codigoRef.current.scrollHeight;
  }, [enDirecto, codigo]);

  // `srcdoc` carga una vez. Una segunda carga es que el programa ha navegado a otra página, y
  // eso la política no lo impide: se quita el marco antes de que enseñe nada ajeno.
  function alCargar(e) {
    const n = (cargasRef.current[clave] || 0) + 1;
    cargasRef.current = { [clave]: n };
    if (n > 1) { setFuera(clave); setFallo({ de: clave, texto: "ha intentado abrir otra página, y aquí no puede salir de la suya" }); }
    else if (!verCodigo) e.currentTarget.focus();
  }

  if (!pagina) return null;
  const error = !enDirecto && fallo?.de === clave ? fallo.texto : "";
  const boton = { background: "none", border: `1px solid ${t.borde}`, color: t.texto, borderRadius: 8, padding: "5px 10px",
                  fontSize: 12, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
  const flecha = apagada => ({ ...boton, border: "none", padding: "4px 8px", opacity: apagada ? 0.3 : 1 });

  function descargar() {
    const url = URL.createObjectURL(new Blob([codigo], { type: "text/html" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: nombreArchivo(pagina.titulo) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return (
    <section ref={cajaRef} aria-label="Lienzo"
             style={{ display: "flex", flexDirection: "column", height: "100%", minWidth: 0, background: t.fondo }}>
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: `1px solid ${t.borde}`, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "1 1 90px" }}>{pagina.titulo}</strong>
        {enDirecto ? (
          <span role="status" style={{ fontSize: 12.5, color: t.suave, fontVariantNumeric: "tabular-nums" }}>
            Escribiendo · {pagina.lineas} líneas{tokensS ? ` · ${Math.round(tokensS)} t/s` : ""}</span>
        ) : (
          <>
            {versiones.length > 1 && (
              <span style={{ fontSize: 12, color: t.suave, display: "inline-flex", alignItems: "center" }}>
                <button style={flecha(indice === 0)} disabled={indice === 0} onClick={() => alElegir(indice - 1)} aria-label="Versión anterior">‹</button>
                v{indice + 1} de {versiones.length}
                <button style={flecha(indice === versiones.length - 1)} disabled={indice === versiones.length - 1}
                        onClick={() => alElegir(indice + 1)} aria-label="Versión siguiente">›</button>
              </span>
            )}
            <div role="tablist" style={{ display: "flex", border: `1px solid ${t.borde}`, borderRadius: 999, padding: 2 }}>
              {[["vista", "Vista"], ["codigo", "Código"]].map(([v, r]) => (
                <button key={v} role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)}
                        style={{ border: "none", borderRadius: 999, padding: "4px 11px", fontSize: 12, cursor: "pointer",
                                 background: pestana === v ? t.texto : "transparent", color: pestana === v ? t.fondo : t.suave }}>{r}</button>
              ))}
            </div>
            <button style={boton} onClick={() => setPartida(n => n + 1)}>Reiniciar</button>
            <button style={boton} onClick={() => { setPestana("vista"); setTimeout(() => marcoRef.current?.requestFullscreen?.(), 0); }}>Pantalla completa</button>
            <button style={boton} onClick={descargar}>Descargar</button>
          </>
        )}
        <button style={{ ...boton, border: "none", fontSize: 17, lineHeight: 1, color: t.suave }} onClick={alCerrar} aria-label="Cerrar el lienzo">×</button>
      </header>

      {error && (
        <div role="alert" style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 12px", fontSize: 12.5, borderBottom: `1px solid ${t.borde}` }}>
          <span style={{ flex: 1, color: t.suave, wordBreak: "break-word" }}>Ha fallado: {error}</span>
          <button style={{ ...boton, background: t.boton, color: t.botonTexto, border: "none" }} disabled={ocupado}
                  onClick={() => alArreglar(error)}>Que lo arregle</button>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {verCodigo && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
            {!enDirecto && (
              <button style={{ ...boton, position: "absolute", right: 14, top: 10, background: t.fondo }}
                      onClick={() => { navigator.clipboard?.writeText(codigo); setCopiado(true); setTimeout(() => setCopiado(false), 1200); }}>
                {copiado ? "Copiado" : "Copiar"}</button>
            )}
            <pre ref={codigoRef} data-testid="lienzo-codigo"
                 style={{ flex: 1, margin: 0, padding: "12px 14px", overflow: "auto", fontSize: 12.5, lineHeight: 1.5, background: t.codigo,
                          color: t.texto, fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}><code>{codigo}</code></pre>
          </div>
        )}
        {!enDirecto && fuera !== clave && (
          // Montado también con «Código» delante: cambiar de pestaña no reinicia la partida.
          <iframe key={clave} ref={marcoRef} title={`Lienzo: ${pagina.titulo}`} sandbox={SANDBOX} srcDoc={srcDoc}
                  referrerPolicy="no-referrer" onLoad={alCargar}
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", background: "#fff",
                           visibility: verCodigo ? "hidden" : "visible" }} />
        )}
      </div>
    </section>
  );
}
