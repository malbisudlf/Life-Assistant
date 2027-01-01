// Markdown de las respuestas, sin dependencias y sin `dangerouslySetInnerHTML`: el texto
// lo escribe un modelo que ha leído webs y archivos de cualquiera, así que se construyen
// elementos de React a mano y nada de lo que diga puede acabar siendo HTML.
//
// Cubre lo que de verdad escriben los modelos: bloques de código (con copiar), títulos,
// listas, citas, tablas, negrita, cursiva, código en línea y enlaces http(s).
import { useState } from "react";

function BloqueCodigo({ lenguaje, codigo, t }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div style={{ border: `1px solid ${t.borde}`, borderRadius: 8, margin: "10px 0", overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
                    padding: "4px 10px", fontSize: 11, color: t.suave, borderBottom: `1px solid ${t.borde}` }}>
        <span>{lenguaje || "código"}</span>
        <button type="button" onClick={() => {
          navigator.clipboard?.writeText(codigo);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 1200);
        }} style={{ background: "none", border: "none", color: t.suave, cursor: "pointer", fontSize: 11, padding: 0 }}>
          {copiado ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre style={{ margin: 0, padding: "10px 12px", overflowX: "auto", fontSize: 13, lineHeight: 1.5,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", background: t.codigo }}>
        <code>{codigo}</code>
      </pre>
    </div>
  );
}

// Negrita, cursiva, código y enlaces dentro de una línea.
function enLinea(texto, t, clave = "l") {
  const piezas = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s)<>]+)/g;
  let ultimo = 0, m, i = 0;
  while ((m = re.exec(texto)) !== null) {
    if (m.index > ultimo) piezas.push(texto.slice(ultimo, m.index));
    const k = `${clave}-${i++}`;
    if (m[1]) {
      piezas.push(<code key={k} style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: "0.9em",
                                         background: t.codigo, padding: "1px 5px", borderRadius: 4 }}>{m[1].slice(1, -1)}</code>);
    } else if (m[2] || m[3]) {
      piezas.push(<strong key={k}>{(m[2] || m[3]).slice(2, -2)}</strong>);
    } else if (m[4]) {
      piezas.push(<em key={k}>{m[4].slice(1, -1)}</em>);
    } else if (m[5]) {
      const etiqueta = m[5].slice(1, m[5].indexOf("]("));
      piezas.push(<a key={k} href={m[6]} target="_blank" rel="noopener noreferrer"
                     style={{ color: t.texto, textDecoration: "underline" }}>{etiqueta}</a>);
    } else if (m[7]) {
      piezas.push(<a key={k} href={m[7]} target="_blank" rel="noopener noreferrer"
                     style={{ color: t.texto, textDecoration: "underline", wordBreak: "break-all" }}>{m[7]}</a>);
    }
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) piezas.push(texto.slice(ultimo));
  return piezas;
}

const esFilaTabla = l => /^\s*\|.*\|\s*$/.test(l);
const celdas = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());

// `bloque(lenguaje, codigo, clave)` puede pintar un bloque de código a su manera (el chat pone
// una tarjeta donde iría el programa del lienzo); si devuelve null, sale como siempre.
export default function Markdown({ texto, t, bloque }) {
  const lineas = String(texto || "").replace(/\r\n/g, "\n").split("\n");
  const bloques = [];
  let i = 0;
  while (i < lineas.length) {
    const linea = lineas[i];
    const k = `b${i}`;
    const valla = linea.match(/^\s*```(\S*)/);
    if (valla) {
      const codigo = [];
      i++;
      while (i < lineas.length && !/^\s*```/.test(lineas[i])) codigo.push(lineas[i++]);
      i++;
      bloques.push(bloque?.(valla[1], codigo.join("\n"), k)
        || <BloqueCodigo key={k} lenguaje={valla[1]} codigo={codigo.join("\n")} t={t} />);
      continue;
    }
    const titulo = linea.match(/^(#{1,4})\s+(.*)/);
    if (titulo) {
      const tam = [0, 20, 17, 15, 14][titulo[1].length];
      bloques.push(<div key={k} style={{ fontSize: tam, fontWeight: 600, margin: "14px 0 6px" }}>{enLinea(titulo[2], t, k)}</div>);
      i++;
      continue;
    }
    if (esFilaTabla(linea) && i + 1 < lineas.length && /^\s*\|?\s*:?-{2,}/.test(lineas[i + 1])) {
      const cabecera = celdas(linea);
      const filas = [];
      i += 2;
      while (i < lineas.length && esFilaTabla(lineas[i])) filas.push(celdas(lineas[i++]));
      const celda = { borderBottom: `1px solid ${t.borde}`, padding: "6px 10px", textAlign: "left", verticalAlign: "top" };
      bloques.push(
        <div key={k} style={{ overflowX: "auto", margin: "10px 0" }}>
          <table style={{ borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr>{cabecera.map((c, j) => <th key={j} style={{ ...celda, fontWeight: 600 }}>{enLinea(c, t, `${k}h${j}`)}</th>)}</tr></thead>
            <tbody>{filas.map((f, r) => <tr key={r}>{f.map((c, j) => <td key={j} style={celda}>{enLinea(c, t, `${k}${r}-${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>);
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(linea)) {
      const ordenada = /^\s*\d+[.)]/.test(linea);
      const items = [];
      while (i < lineas.length && /^\s*([-*+]|\d+[.)])\s+/.test(lineas[i])) {
        items.push(lineas[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
        i++;
      }
      const Lista = ordenada ? "ol" : "ul";
      bloques.push(<Lista key={k} style={{ margin: "6px 0", paddingLeft: 22 }}>
        {items.map((it, j) => <li key={j} style={{ margin: "3px 0" }}>{enLinea(it, t, `${k}${j}`)}</li>)}
      </Lista>);
      continue;
    }
    if (/^\s*>/.test(linea)) {
      const cita = [];
      while (i < lineas.length && /^\s*>/.test(lineas[i])) cita.push(lineas[i++].replace(/^\s*>\s?/, ""));
      bloques.push(<blockquote key={k} style={{ margin: "8px 0", padding: "2px 12px", borderLeft: `2px solid ${t.borde}`, color: t.suave }}>
        {enLinea(cita.join(" "), t, k)}</blockquote>);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(linea)) {
      bloques.push(<hr key={k} style={{ border: "none", borderTop: `1px solid ${t.borde}`, margin: "14px 0" }} />);
      i++;
      continue;
    }
    if (!linea.trim()) { i++; continue; }
    const parrafo = [];
    while (i < lineas.length && lineas[i].trim() && !/^\s*(```|#{1,4}\s|[-*+]\s|\d+[.)]\s|>)/.test(lineas[i])
           && !esFilaTabla(lineas[i])) {
      parrafo.push(lineas[i++]);
    }
    if (!parrafo.length) { parrafo.push(lineas[i++]); }
    bloques.push(<p key={k} style={{ margin: "6px 0" }}>
      {parrafo.flatMap((l, j) => j ? [<br key={`${k}br${j}`} />, ...enLinea(l, t, `${k}${j}`)] : enLinea(l, t, `${k}${j}`))}
    </p>);
  }
  return <>{bloques}</>;
}
