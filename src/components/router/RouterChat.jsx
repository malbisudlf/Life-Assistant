// La sección Router: Mikel escribe qué hay que hacer y Haiku decide quién lo hace. Lo
// sencillo lo contesta el Qwen de jacobo, gratis; lo demás lo hace Opus pensando, de jefe,
// que reparte lo mecánico a la cuadrilla de Qwen. Se ve en vivo quién lo hace, por qué, y
// cada paso (qué lee, qué encarga, qué aplica). Ver docs/ROUTER.md.
//
// El trabajo vive en caja (el servicio `router/`), no en esta pestaña: si se cierra o se
// corta, al volver se reengancha donde se quedó (`estado.js`, `n`). Blanco o negro, como
// la sección Jacobo.
import { useState, useEffect, useRef, useCallback } from "react";
import { API, apiFetch, authHeaders, jsonHeaders } from "../../lib/api";
import Markdown from "../jacobo/Markdown";
import { leerEventos } from "../jacobo/flujo";
import { tituloDe, agruparPorFecha } from "../jacobo/sesiones";
import { RUTAS, nuevoTrabajo, aplicarEvento, queHace, cuentaPasos, historialDe, sesionParaReanudar,
         nuevaSesion, cargarSesiones, guardarSesiones, cargarPrefs, guardarPrefs,
         formatoCoste, formatoDuracion } from "./estado";

const TEMAS = {
  oscuro: { fondo: "#000", lateral: "#0b0b0b", texto: "#ececec", suave: "#8b8b8b", borde: "#262626",
            codigo: "#111", burbuja: "#1c1c1c", hover: "#161616", boton: "#fff", botonTexto: "#000" },
  claro:  { fondo: "#fff", lateral: "#f8f8f8", texto: "#0d0d0d", suave: "#6e6e6e", borde: "#e6e6e6",
            codigo: "#f5f5f5", burbuja: "#f2f2f2", hover: "#efefef", boton: "#000", botonTexto: "#fff" },
};
const MODOS = [["auto", "Auto", "Haiku decide quién lo hace"],
               ["qwen", "Qwen", "Siempre Qwen: gratis, sin herramientas"],
               ["opus", "Opus", "Siempre Opus de jefe, con la cuadrilla"]];
const SUGERENCIAS = ["Explícame este regex: ^\\d{3}-\\d{2}$", "Escribe tests para…", "Revisa el último commit de…", "¿Qué diferencia hay entre…?"];

const ahoraMs = () => Date.now();
const esperar = ms => new Promise(r => setTimeout(r, ms));

function temaDelSistema() {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "claro" : "oscuro";
}

function Icono({ d, tam = 18 }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.split("|").map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}
const I = {
  lateral: "M3 5h18|M3 12h18|M3 19h18",
  nuevo: "M12 5v14|M5 12h14",
  enviar: "M12 19V5|M5 12l7-7 7 7",
  parar: "M7 7h10v10H7z",
  cerrar: "M6 6l12 12|M18 6L6 18",
  copiar: "M9 9h11v11H9z|M5 15H4V4h11v1",
  tema: "M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z",
  carpeta: "M3 7h6l2 2h10v10H3z",
  papelera: "M4 7h16|M10 11v6|M14 11v6|M6 7l1 13h10l1-13|M9 7V4h6v3",
};

export default function RouterChat({ onSalir }) {
  const [prefs, setPrefs] = useState(cargarPrefs);
  const [sesiones, setSesiones] = useState(cargarSesiones);
  const [activaId, setActivaId] = useState(() => cargarSesiones()[0]?.id || null);
  const [borrador, setBorrador] = useState(nuevaSesion);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [proyectos, setProyectos] = useState(null);
  const [estado, setEstado] = useState(null);
  const [ahora, setAhora] = useState(ahoraMs);
  const [buscar, setBuscar] = useState("");
  const [estrecho, setEstrecho] = useState(() => window.innerWidth < 820);
  const [lateral, setLateral] = useState(() => window.innerWidth >= 820);
  const sesionesRef = useRef(sesiones);
  const seguidos = useRef(new Map());
  const finRef = useRef(null);
  const areaRef = useRef(null);

  const t = TEMAS[prefs.tema || temaDelSistema()];
  const sesion = sesiones.find(s => s.id === activaId) || borrador;
  const mensajes = sesion.mensajes;
  const enMarcha = mensajes.find(m => m.rol === "assistant" && m.estado === "en_marcha");

  const cambiarPrefs = useCallback(cambio => {
    setPrefs(p => { const n = { ...p, ...cambio }; guardarPrefs(n); return n; });
  }, []);

  useEffect(() => { sesionesRef.current = sesiones; guardarSesiones(sesiones); }, [sesiones]);

  useEffect(() => {
    const alCambiar = () => { const e = window.innerWidth < 820; setEstrecho(e); if (e) setLateral(false); };
    window.addEventListener("resize", alCambiar);
    return () => window.removeEventListener("resize", alCambiar);
  }, []);

  // Proyectos y piloto del router (y de Qwen), al abrir y cada 30 s.
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await apiFetch(`${API}/router/proyectos`, { headers: authHeaders() });
        if (vivo) setProyectos(r.ok ? (await r.json()).proyectos || [] : []);
      } catch {
        if (vivo) setProyectos([]);
      }
    })();
    const mirar = async () => {
      try {
        const r = await apiFetch(`${API}/router/estado`, { headers: authHeaders() });
        if (vivo) setEstado(r.ok ? await r.json() : { router: false });
      } catch {
        if (vivo) setEstado({ router: false });
      }
    };
    mirar();
    const id = setInterval(mirar, 30000);
    return () => { vivo = false; clearInterval(id); };
  }, []);

  // El reloj de lo que está en marcha.
  useEffect(() => {
    if (!enMarcha) return;
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enMarcha]);

  useEffect(() => { finRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); },
            [mensajes.length, enMarcha?.pasos.length, enMarcha?.texto.length]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [texto]);

  // ── Seguir un trabajo ────────────────────────────────────────────────────
  const aplicar = useCallback((sesionId, trabajoId, ev) => {
    setSesiones(prev => prev.map(s => (s.id !== sesionId ? s : {
      ...s, actualizada: Date.now(),
      mensajes: s.mensajes.map(m => (m.trabajo === trabajoId ? aplicarEvento(m, ev) : m)),
    })));
  }, []);

  // `desde` lo lleva el propio bucle (y no se relee del estado, que se asienta un render
  // después): el primer evento que falta es siempre el siguiente al último recibido.
  const seguir = useCallback(async (sesionId, trabajoId, desdeInicial = 0) => {
    if (seguidos.current.has(trabajoId)) return;
    const control = new AbortController();
    seguidos.current.set(trabajoId, control);
    let fallos = 0;
    let desde = desdeInicial;
    let terminado = false;
    try {
      while (!control.signal.aborted && !terminado) {
        try {
          const r = await apiFetch(`${API}/router/trabajos/${trabajoId}/eventos?desde=${desde}`,
                                   { headers: authHeaders(), signal: control.signal });
          if (r.status === 404) {
            aplicar(sesionId, trabajoId, { tipo: "error", error: "El router ya no tiene este trabajo (¿se reinició?)." });
            break;
          }
          if (!r.ok) throw new Error(`error ${r.status}`);
          fallos = 0;
          for await (const [tipo, datos] of leerEventos(r)) {
            if (tipo === "corte") break;
            if (typeof datos.n === "number") desde = Math.max(desde, datos.n + 1);
            aplicar(sesionId, trabajoId, { ...datos, tipo });
            if (["fin", "error", "cancelado"].includes(tipo)) terminado = true;
          }
          if (terminado) break;
        } catch (e) {
          if (e?.name === "AbortError") break;
          fallos++;
        }
        // Se cortó sin terminar (el móvil se bloqueó, el túnel…): se vuelve a pedir desde
        // el último evento visto, con algo de espera para que el estado se asiente.
        await esperar(Math.min(1500 * Math.max(fallos, 1), 15000));
      }
    } finally {
      seguidos.current.delete(trabajoId);
    }
  }, [aplicar]);

  // Al abrir: lo que quedó en marcha sigue en caja; se vuelve a enganchar.
  useEffect(() => {
    const vivos = seguidos.current;
    for (const s of sesionesRef.current) {
      for (const m of s.mensajes) {
        if (m.rol === "assistant" && m.estado === "en_marcha" && m.trabajo) seguir(s.id, m.trabajo, m.n + 1);
      }
    }
    // Al salir se deja de LEER; el trabajo sigue en caja.
    return () => { for (const c of vivos.values()) c.abort(); };
  }, [seguir]);

  // ── Sesiones ─────────────────────────────────────────────────────────────
  function nueva() {
    setBorrador(nuevaSesion());
    setActivaId(null);
    setTexto("");
    if (estrecho) setLateral(false);
    setTimeout(() => areaRef.current?.focus(), 0);
  }

  function abrir(id) {
    setActivaId(id);
    if (estrecho) setLateral(false);
  }

  function borrar(id) {
    setSesiones(prev => prev.filter(s => s.id !== id));
    if (id === activaId) { setActivaId(null); setBorrador(nuevaSesion()); }
  }

  // ── Enviar ───────────────────────────────────────────────────────────────
  async function enviar() {
    const limpio = texto.trim();
    if (!limpio || enviando || enMarcha) return;
    const id = activaId || borrador.id;
    const proyecto = prefs.proyecto && (proyectos || []).includes(prefs.proyecto) ? prefs.proyecto : "";
    const anadir = (...extra) => setSesiones(prev => {
      const lista = prev.some(s => s.id === id) ? prev : [{ ...borrador, id }, ...prev];
      return lista.map(s => (s.id !== id ? s : {
        ...s, mensajes: [...s.mensajes, ...extra], actualizada: Date.now(), titulo: s.titulo || tituloDe(limpio),
      }));
    });
    setEnviando(true);
    try {
      const r = await apiFetch(`${API}/router/trabajos`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ texto: limpio, modo: prefs.modo, proyecto,
                               sesion_claude: sesionParaReanudar(mensajes, proyecto),
                               historial: historialDe(mensajes) }),
      });
      const json = await r.json().catch(() => ({}));
      setActivaId(id);
      if (!r.ok || !json.id) {
        const detalle = Array.isArray(json.detail) ? "petición no válida" : json.detail;
        anadir({ rol: "user", texto: limpio }, { rol: "aviso", texto: "No se pudo: " + (detalle || `error ${r.status}`) });
        return;
      }
      setTexto("");
      anadir({ rol: "user", texto: limpio }, { ...nuevoTrabajo(json.id), proyecto });
      seguir(id, json.id, 0);
    } catch {
      setActivaId(id);
      anadir({ rol: "user", texto: limpio }, { rol: "aviso", texto: "No se pudo: sin conexión con el servidor" });
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar(m) {
    try {
      await apiFetch(`${API}/router/trabajos/${m.trabajo}/cancelar`, { method: "POST", headers: authHeaders() });
    } catch {
      // si no llega, el trabajo sigue y se ve
    }
  }

  // ── Estilos ──────────────────────────────────────────────────────────────
  const botonIcono = { background: "none", border: "none", color: t.suave, cursor: "pointer", padding: 6,
                       borderRadius: 6, display: "inline-flex", alignItems: "center" };
  const fila = { display: "flex", alignItems: "center", gap: 8 };
  const consulta = buscar.trim().toLowerCase();
  const grupos = agruparPorFecha(sesiones.filter(s => !consulta
    || (s.titulo + " " + s.mensajes.map(m => m.texto || "").join(" ")).toLowerCase().includes(consulta)));
  const puedeEnviar = texto.trim() && !enviando && !enMarcha;
  const qwenEncendido = !!estado?.qwen?.encendido;
  const piloto = !estado ? "comprobando…" : !estado.router ? "router sin conexión"
    : `Qwen ${qwenEncendido ? "en línea" : "apagado"}${estado.en_marcha ? ` · ${estado.en_marcha} en marcha` : ""}`;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 96, background: t.fondo, color: t.texto, display: "flex",
                  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif", fontSize: 15 }}>
      {lateral && estrecho && <div onClick={() => setLateral(false)} style={{ position: "absolute", inset: 0, zIndex: 2, background: "rgba(0,0,0,.35)" }} />}
      {lateral && (
        <aside aria-label="Conversaciones"
               style={{ width: 268, flexShrink: 0, background: t.lateral, borderRight: `1px solid ${t.borde}`, display: "flex", flexDirection: "column",
                        ...(estrecho ? { position: "absolute", inset: "0 auto 0 0", zIndex: 3, boxShadow: "0 0 40px rgba(0,0,0,.4)" } : {}) }}>
          <div style={{ ...fila, padding: "12px 10px 8px", justifyContent: "space-between" }}>
            <button onClick={() => setLateral(false)} style={botonIcono} title="Ocultar la barra" aria-label="Ocultar la barra"><Icono d={I.lateral} /></button>
            <button onClick={nueva} style={botonIcono} title="Nueva conversación" aria-label="Nueva conversación"><Icono d={I.nuevo} /></button>
          </div>
          <div style={{ padding: "0 10px 8px" }}>
            <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar" aria-label="Buscar conversaciones"
                   style={{ width: "100%", boxSizing: "border-box", background: "transparent", color: t.texto,
                            border: `1px solid ${t.borde}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, outline: "none" }} />
          </div>
          <nav style={{ flex: 1, overflowY: "auto", padding: "0 6px 10px" }}>
            {grupos.map(([nombre, lista]) => (
              <div key={nombre} style={{ marginTop: 10 }}>
                <div style={{ fontSize: 11, color: t.suave, padding: "4px 8px" }}>{nombre}</div>
                {lista.map(s => {
                  const vivo = s.mensajes.some(m => m.rol === "assistant" && m.estado === "en_marcha");
                  return (
                    <div key={s.id} onClick={() => abrir(s.id)}
                         style={{ ...fila, gap: 6, padding: "7px 8px", borderRadius: 8, cursor: "pointer", fontSize: 13.5,
                                  background: s.id === activaId ? t.hover : "transparent" }}>
                      {vivo && <span title="En marcha" style={{ width: 6, height: 6, borderRadius: "50%", background: t.texto, flexShrink: 0, animation: "routerLatido 1.4s ease-in-out infinite" }} />}
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.titulo || "Nueva conversación"}</span>
                      {s.id === activaId && !vivo && (
                        <button onClick={e => { e.stopPropagation(); if (window.confirm("¿Borrar esta conversación?")) borrar(s.id); }}
                                style={{ ...botonIcono, padding: 3 }} title="Borrar" aria-label="Borrar conversación"><Icono d={I.papelera} tam={14} /></button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {!sesiones.length && <div style={{ fontSize: 13, color: t.suave, padding: "12px 8px" }}>Aún no hay conversaciones.</div>}
          </nav>
          <div style={{ ...fila, padding: 10, borderTop: `1px solid ${t.borde}`, fontSize: 12, color: t.suave }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: estado?.router && qwenEncendido ? t.texto : "transparent", border: `1px solid ${t.suave}` }} />
            <span style={{ flex: 1 }}>{piloto}</span>
            <button onClick={() => cambiarPrefs({ tema: (prefs.tema || temaDelSistema()) === "oscuro" ? "claro" : "oscuro" })}
                    style={botonIcono} title="Blanco o negro" aria-label="Cambiar tema"><Icono d={I.tema} tam={16} /></button>
          </div>
        </aside>
      )}

      <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <header style={{ ...fila, padding: "10px 12px", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={fila}>
            {!lateral && <button onClick={() => setLateral(true)} style={botonIcono} title="Conversaciones" aria-label="Conversaciones"><Icono d={I.lateral} /></button>}
            {!lateral && <button onClick={nueva} style={botonIcono} title="Nueva conversación" aria-label="Nueva conversación"><Icono d={I.nuevo} /></button>}
            <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: ".06em", padding: "0 4px" }}>ROUTER</span>
            <label style={{ ...fila, gap: 4, color: t.suave, fontSize: 13 }} title="Dónde trabaja Opus (las carpetas de ~/claude en caja)">
              <Icono d={I.carpeta} tam={15} />
              <select value={prefs.proyecto} onChange={e => cambiarPrefs({ proyecto: e.target.value })} aria-label="Proyecto"
                      style={{ background: "transparent", color: t.texto, border: "none", fontSize: 13, fontFamily: "inherit", cursor: "pointer", maxWidth: 160 }}>
                <option value="" style={{ color: "#000" }}>Sin proyecto</option>
                {(proyectos || []).map(p => <option key={p} value={p} style={{ color: "#000" }}>{p}</option>)}
              </select>
            </label>
          </div>
          <div style={fila}>
            <div role="radiogroup" aria-label="Quién lo hace" style={{ display: "flex", border: `1px solid ${t.borde}`, borderRadius: 999, padding: 2 }}>
              {MODOS.map(([valor, rotulo, ayuda]) => (
                <button key={valor} role="radio" aria-checked={prefs.modo === valor} title={ayuda} onClick={() => cambiarPrefs({ modo: valor })}
                        style={{ background: prefs.modo === valor ? t.texto : "transparent", color: prefs.modo === valor ? t.fondo : t.suave,
                                 border: "none", borderRadius: 999, padding: "4px 10px", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>{rotulo}</button>
              ))}
            </div>
            <button onClick={onSalir} style={botonIcono} title="Salir" aria-label="Salir del router"><Icono d={I.cerrar} /></button>
          </div>
        </header>

        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={{ maxWidth: 780, margin: "0 auto", padding: "8px 20px 24px" }}>
            {!mensajes.length && (
              <div style={{ textAlign: "center", marginTop: "16vh" }}>
                <div style={{ fontSize: 26, fontWeight: 600, marginBottom: 10 }}>¿Qué hay que hacer, señor?</div>
                <div style={{ color: t.suave, fontSize: 14, maxWidth: 520, margin: "0 auto 22px", lineHeight: 1.55 }}>
                  Haiku decide quién lo hace. Lo sencillo lo contesta <strong style={{ color: t.texto }}>Qwen</strong>, gratis y en casa.
                  Lo demás, <strong style={{ color: t.texto }}>Opus</strong> pensando, que reparte lo mecánico a la cuadrilla.
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                  {SUGERENCIAS.map(s => (
                    <button key={s} onClick={() => { setTexto(s.replace("…", " ")); areaRef.current?.focus(); }}
                            style={{ background: "none", border: `1px solid ${t.borde}`, color: t.suave, borderRadius: 999, padding: "7px 14px", fontSize: 13, cursor: "pointer" }}>{s}</button>
                  ))}
                </div>
              </div>
            )}

            {mensajes.map((m, i) => {
              if (m.rol === "aviso") return <div key={i} style={{ textAlign: "center", fontSize: 12.5, color: t.suave, margin: "14px 0" }}>{m.texto}</div>;
              if (m.rol === "user") {
                return (
                  <div key={i} style={{ display: "flex", justifyContent: "flex-end", margin: "22px 0 8px" }}>
                    <div style={{ background: t.burbuja, borderRadius: 18, padding: "9px 15px", maxWidth: "80%", whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.5 }}>{m.texto}</div>
                  </div>
                );
              }
              return <Trabajo key={m.trabajo || i} m={m} t={t} ahora={ahora} onCancelar={() => cancelar(m)} />;
            })}
            <div ref={finRef} />
          </div>
        </div>

        <div style={{ padding: "0 16px 16px" }}>
          <div style={{ maxWidth: 780, margin: "0 auto", border: `1px solid ${t.borde}`, borderRadius: 22, padding: "8px 10px 8px 14px" }}>
            <textarea ref={areaRef} value={texto} rows={1} aria-label="Mensaje"
                      placeholder={enMarcha ? "Esperando a que termine…" : prefs.modo === "auto" ? "¿Qué hay que hacer?" : `Para ${prefs.modo === "qwen" ? "Qwen" : "Opus"}…`}
                      onChange={e => setTexto(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); enviar(); } }}
                      style={{ width: "100%", boxSizing: "border-box", resize: "none", border: "none", outline: "none", background: "transparent",
                               color: t.texto, fontSize: 15, lineHeight: 1.5, fontFamily: "inherit", padding: "6px 0", maxHeight: 220 }} />
            <div style={{ ...fila, justifyContent: "space-between" }}>
              <span style={{ fontSize: 12, color: t.suave, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {prefs.proyecto ? `En ${prefs.proyecto}` : "Sin proyecto"} · {MODOS.find(x => x[0] === prefs.modo)[2]}
              </span>
              {enMarcha ? (
                <button onClick={() => cancelar(enMarcha)} aria-label="Detener" title="Detener el trabajo"
                        style={{ width: 34, height: 34, borderRadius: "50%", border: "none", background: t.boton, color: t.botonTexto, cursor: "pointer", display: "grid", placeItems: "center", flexShrink: 0 }}>
                  <Icono d={I.parar} tam={14} /></button>
              ) : (
                <button onClick={enviar} disabled={!puedeEnviar} aria-label="Enviar" title="Enviar"
                        style={{ width: 34, height: 34, borderRadius: "50%", border: "none", cursor: puedeEnviar ? "pointer" : "default", display: "grid", placeItems: "center", flexShrink: 0,
                                 background: puedeEnviar ? t.boton : t.borde, color: puedeEnviar ? t.botonTexto : t.suave }}>
                  <Icono d={I.enviar} tam={16} /></button>
              )}
            </div>
          </div>
          <div style={{ textAlign: "center", fontSize: 11, color: t.suave, marginTop: 8 }}>
            El trabajo sigue en caja aunque cierre esto. Nada se publica: Opus no hace push.
          </div>
        </div>
      </main>
      <style>{"@keyframes routerLatido{0%,100%{opacity:.4}50%{opacity:1}}"}</style>
    </div>
  );
}

function Insignia({ ruta, t }) {
  const r = RUTAS[ruta];
  if (!r) return <span style={{ fontSize: 11.5, color: t.suave, letterSpacing: ".08em" }}>DECIDIENDO…</span>;
  const lleno = ruta === "opus";
  return (
    <span title={r.nota} style={{ fontSize: 11, letterSpacing: ".1em", fontWeight: 600, borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap",
                                 border: `1px solid ${t.texto}`, background: lleno ? t.texto : "transparent", color: lleno ? t.fondo : t.texto }}>
      {r.nombre.toUpperCase()} · {r.lugar}
    </span>
  );
}

function Trabajo({ m, t, ahora, onCancelar }) {
  const vivo = m.estado === "en_marcha";
  const { total, cuadrilla, errores } = cuentaPasos(m);
  const segundos = Math.max(0, Math.round((ahora - (m.inicio || ahora)) / 1000));
  const actividad = m.pasos.length > 0 && (
    <ul style={{ listStyle: "none", margin: "8px 0 6px", padding: "0 0 0 12px", borderLeft: `2px solid ${t.borde}`, fontSize: 13, color: t.suave }}>
      {m.pasos.map((p, j) => (p.tipo === "nota" ? (
        <li key={j} style={{ margin: "5px 0", fontStyle: "italic", whiteSpace: "pre-wrap" }}>{p.texto.length > 400 ? p.texto.slice(0, 400) + "…" : p.texto}</li>
      ) : (
        <li key={j} title={p.resumen || ""} style={{ margin: "4px 0", display: "flex", gap: 8, color: p.nombre?.startsWith("mcp__cuadrilla__") ? t.texto : t.suave }}>
          <span aria-hidden="true" style={{ width: 12, flexShrink: 0, ...(p.estado === "en_curso" ? { animation: "routerLatido 1.4s ease-in-out infinite" } : {}) }}>
            {p.estado === "ok" ? "✓" : p.estado === "error" ? "✗" : "•"}</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.detalle}</span>
        </li>
      )))}
    </ul>
  );
  return (
    <div style={{ margin: "10px 0 22px", lineHeight: 1.65 }} aria-busy={vivo}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Insignia ruta={m.ruta} t={t} />
        {m.motivo && <span style={{ fontSize: 12.5, color: t.suave }}>{m.forzada ? "elegido a mano" : m.motivo}</span>}
      </div>
      {m.avisos.map((a, j) => <div key={j} style={{ fontSize: 12.5, color: t.suave, marginTop: 6 }}>{a}</div>)}
      {vivo || total <= 5 ? actividad : (
        <details style={{ marginTop: 6 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: t.suave }}>
            {total} pasos{cuadrilla ? ` · ${cuadrilla} encargo${cuadrilla > 1 ? "s" : ""} a Qwen` : ""}{errores ? ` · ${errores} con error` : ""}
          </summary>
          {actividad}
        </details>
      )}
      {m.razonamiento && m.ruta === "qwen" && (
        <details style={{ margin: "4px 0 8px", color: t.suave, fontSize: 13 }}>
          <summary style={{ cursor: "pointer" }}>Razonamiento</summary>
          <div style={{ whiteSpace: "pre-wrap", borderLeft: `2px solid ${t.borde}`, paddingLeft: 12, marginTop: 6 }}>{m.razonamiento}</div>
        </details>
      )}
      {m.texto && <div style={{ marginTop: 8 }}><Markdown texto={m.texto} t={t} /></div>}
      {vivo && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: t.suave, fontSize: 13.5, marginTop: 8 }} aria-live="polite">
          <span style={{ animation: "routerLatido 1.4s ease-in-out infinite" }}>{queHace(m)}… {segundos} s</span>
          <button onClick={onCancelar} style={{ background: "none", border: `1px solid ${t.borde}`, color: t.suave, borderRadius: 999, padding: "2px 10px", fontSize: 12, cursor: "pointer" }}>Detener</button>
        </div>
      )}
      {m.estado === "error" && <div style={{ fontSize: 13, color: t.suave, marginTop: 6 }}>No se pudo: {m.error}</div>}
      {m.estado === "cancelado" && <div style={{ fontSize: 13, color: t.suave, marginTop: 6 }}>Detenido.</div>}
      {m.estado === "hecho" && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, color: t.suave, fontSize: 12, marginTop: 4, flexWrap: "wrap" }}>
          <button onClick={() => navigator.clipboard?.writeText(m.texto)} title="Copiar" aria-label="Copiar respuesta"
                  style={{ background: "none", border: "none", color: t.suave, cursor: "pointer", padding: 4, display: "inline-flex" }}><Icono d={I.copiar} tam={15} /></button>
          <span>{m.modelo}{m.segundos ? ` · ${formatoDuracion(m.segundos)}` : ""}
            {m.tps ? ` · ${m.tokens} tokens a ${String(m.tps).replace(".", ",")} t/s` : ""}</span>
          {typeof m.coste === "number" && (
            <span title="Lo que costaría por API. Con la suscripción no se cobra: gasta cupo.">· ≈{formatoCoste(m.coste)} de cupo</span>
          )}
        </div>
      )}
    </div>
  );
}
