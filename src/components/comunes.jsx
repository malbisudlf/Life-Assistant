// Piezas que usan a la vez los widgets de `Dashboard.jsx` y las ventanas que se cargan aparte
// (`src/components/ventanas/`). Lo que solo usa uno vive con él.
import { useEffect, useRef, useState } from "react";
import { isoToDdMmYyyy } from "../lib/helpers";

// Lo que dice una escritura que no ha entrado. Va al lado del botón que la lanzó: un
// aviso lejos de donde se tocó no se lee.
export function AvisoEscritura({ texto, estilo }) {
  if (!texto) return null;
  return <div role="alert" style={{ fontSize: 12, color: "#d4645a", marginTop: 6, ...estilo }}>{texto}</div>;
}

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const totalMin = i * 30;
  return `${String(Math.floor(totalMin / 60)).padStart(2, "0")}:${String(totalMin % 60).padStart(2, "0")}`;
});

// Campo de fecha en formato DD/MM/AAAA fijo — independiente del locale del sistema/navegador
export function DateInput({ value, onChange }) {
  const [text, setText] = useState(() => isoToDdMmYyyy(value));
  const nativoRef = useRef(null);
  // Resincronizar el texto cuando cambia la prop, sin efecto (evita un render en cascada)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setText(isoToDdMmYyyy(value));
  }

  function commit(raw) {
    const m = /^\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\s*$/.exec(raw);
    if (m) {
      const dd = parseInt(m[1], 10);
      const mm = parseInt(m[2], 10);
      const yyyy = m[3].length === 2 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
      const d = new Date(yyyy, mm - 1, dd);
      if (d.getFullYear() === yyyy && d.getMonth() === mm - 1 && d.getDate() === dd) {
        const iso = `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
        setText(isoToDdMmYyyy(iso));
        if (iso !== value) onChange(iso);
        return;
      }
    }
    setText(isoToDdMmYyyy(value));
  }

  // El botón del calendario abre el selector nativo del navegador sin ceder el formato
  // del campo: lo que se ve y se escribe sigue siendo DD/MM/AAAA. `showPicker()` solo
  // se puede llamar sobre un `<input type="date">` de verdad, así que hay uno detrás,
  // invisible y sin recibir clics — el que los recibe es el botón.
  function abrirCalendario() {
    const el = nativoRef.current;
    if (!el) return;
    try { el.showPicker(); }
    catch { el.focus(); el.click(); }   // navegadores sin showPicker
  }

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <input
        type="text" inputMode="numeric" placeholder="DD/MM/AAAA" className="la-time-input"
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { commit(e.target.value); e.currentTarget.blur(); } }}
        style={{
          width: "100%", padding: "9px 32px 9px 12px", background: "var(--surface2)",
          border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)",
          fontSize: 14, fontFamily: "'DM Mono', monospace",
        }}
      />
      <input
        ref={nativoRef} type="date" tabIndex={-1} aria-hidden="true"
        value={value || ""}
        onChange={e => { if (e.target.value) onChange(e.target.value); }}
        style={{
          position: "absolute", top: 0, right: 0, width: 28, height: "100%",
          opacity: 0, pointerEvents: "none", border: "none", padding: 0,
        }}
      />
      <button type="button" onClick={abrirCalendario} title="Elegir en el calendario"
        aria-label="Elegir en el calendario"
        style={{
          position: "absolute", top: 0, right: 0, height: "100%", width: 30,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "transparent", border: "none", padding: 0, cursor: "pointer",
          color: "var(--muted)", fontSize: 13, lineHeight: 1,
        }}>
        📅
      </button>
    </div>
  );
}

// Campo de hora 24h: se puede escribir directamente o elegir de una lista pequeña y scrolleable
export function TimeInput({ value, onChange }) {
  const [open, setOpen]   = useState(false);
  const [text, setText]   = useState(value || "");
  const wrapRef = useRef(null);
  // Resincronizar el texto cuando cambia la prop, sin efecto (evita un render en cascada)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setText(value || "");
  }

  useEffect(() => {
    if (!open) return;
    const onOutside = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  function commit(raw) {
    const m = /^(\d{1,2})[:hH]?(\d{2})?$/.exec(raw.trim());
    if (m) {
      const hh = Math.min(23, parseInt(m[1], 10));
      const mm = m[2] ? Math.min(59, parseInt(m[2], 10)) : 0;
      const formatted = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      setText(formatted);
      if (formatted !== value) onChange(formatted);
    } else {
      setText(value || "");
    }
  }

  return (
    <div ref={wrapRef} style={{ position: "relative", flex: 1 }}>
      <input
        type="text" className="la-time-input" inputMode="numeric" placeholder="HH:MM"
        value={text}
        onFocus={() => setOpen(true)}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { commit(e.target.value); setOpen(false); e.currentTarget.blur(); } }}
        style={{
          width: "100%", padding: "9px 10px", background: "var(--surface2)",
          border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)",
          fontSize: 14, fontFamily: "'DM Mono', monospace", textAlign: "center",
        }}
      />
      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0,
          maxHeight: 160, overflowY: "auto", zIndex: 20,
          background: "var(--surface2)", border: "0.5px solid var(--border2)",
          borderRadius: 8, boxShadow: "0 12px 32px rgba(0,0,0,0.5)",
        }}>
          {TIME_OPTIONS.map(o => (
            <div key={o} className="la-time-option"
              onMouseDown={() => { commit(o); setOpen(false); }}
              style={{
                padding: "5px 10px", fontSize: 12, fontFamily: "'DM Mono', monospace",
                textAlign: "center", cursor: "pointer",
                color: o === text ? "var(--accent)" : "var(--text)",
              }}
            >{o}</div>
          ))}
        </div>
      )}
    </div>
  );
}
