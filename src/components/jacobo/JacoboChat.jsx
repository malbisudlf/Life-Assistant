// La sección Jacobo: un chat como los de siempre (ChatGPT, Claude, Ollama…) para hablar con
// el Qwen de casa o con un modelo de OpenAI, con las herramientas de Jarvis.
//
// Sesiones en la barra lateral (en este navegador, ver sesiones.js), archivos adjuntos
// (adjuntos.js), selector de modelo con «Gestionar modelos», esfuerzo (rápido, pensar, a
// fondo) y el turno retransmitido por `/jacobo/chat`: se ve cada herramienta según se usa.
// Se le ve escribir, y si lo que escribe es un programa, sale al lado funcionando (Lienzo.jsx).
// Blanco o negro, sin colores: lo pidió Mikel (2026-12-02).
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { API, apiFetch, authHeaders, jsonHeaders } from "../../lib/api";
import { ventanaHistorial } from "./ventanaHistorial";
import Markdown from "./Markdown";
import { leerEventos } from "./flujo";
import Lienzo from "./Lienzo";
import { paginaDe, versionesDe, esPrograma } from "./programa";
import { prepararAdjunto, paraEnviar, MAX_ARCHIVOS } from "./adjuntos";
import { cargarSesiones, guardarSesiones, nuevaSesion, tituloDe, agruparPorFecha,
         cargarPrefs, guardarPrefs, nombreModelo, admiteEsfuerzo } from "./sesiones";

const TEMAS = {
  oscuro: { fondo: "#000", lateral: "#0b0b0b", texto: "#ececec", suave: "#8b8b8b", borde: "#262626",
            codigo: "#111", burbuja: "#1c1c1c", hover: "#161616", boton: "#fff", botonTexto: "#000", velo: "rgba(0,0,0,.9)" },
  claro:  { fondo: "#fff", lateral: "#f8f8f8", texto: "#0d0d0d", suave: "#6e6e6e", borde: "#e6e6e6",
            codigo: "#f5f5f5", burbuja: "#f2f2f2", hover: "#efefef", boton: "#000", botonTexto: "#fff", velo: "rgba(255,255,255,.9)" },
};

const ESFUERZOS = [["rapido", "Rápido"], ["pensar", "Pensar"], ["a_fondo", "A fondo"]];
const SUGERENCIAS = ["¿Qué tengo mañana?", "Resume este archivo", "¿Cómo está la casa?", "Prográmame un juego de…"];
const claveModelo = m => `${m.motor}:${m.id}`;

// Fuera del componente: la regla de pureza de React no deja llamar a Date.now() en él.
const ahoraMs = () => Date.now();

function temaDelSistema() {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "claro" : "oscuro";
}

function ultimoIndice(lista, prueba) {
  for (let k = lista.length - 1; k >= 0; k--) if (prueba(lista[k])) return k;
  return -1;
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
  clip: "M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8L10 17.9a1.7 1.7 0 0 1-2.4-2.4l8-8",
  enviar: "M12 19V5|M5 12l7-7 7 7",
  parar: "M7 7h10v10H7z",
  cerrar: "M6 6l12 12|M18 6L6 18",
  copiar: "M9 9h11v11H9z|M5 15H4V4h11v1",
  repetir: "M4 4v6h6|M20 20v-6h-6|M20 9a8 8 0 0 0-14-3L4 10|M4 15a8 8 0 0 0 14 3l2-4",
  tema: "M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z",
  abajo: "M6 9l6 6 6-6",
  lapiz: "M4 20h4L19 9l-4-4L4 16z",
  papelera: "M4 7h16|M10 11v6|M14 11v6|M6 7l1 13h10l1-13|M9 7V4h6v3",
};

export default function JacoboChat({ onSalir }) {
  const [prefs, setPrefs] = useState(cargarPrefs);
  const [sesiones, setSesiones] = useState(cargarSesiones);
  const [activaId, setActivaId] = useState(() => cargarSesiones()[0]?.id || null);
  const [borrador, setBorrador] = useState(nuevaSesion);
  const [texto, setTexto] = useState("");
  const [adjuntos, setAdjuntos] = useState([]);
  const [preparando, setPreparando] = useState(0);
  const [trabajando, setTrabajando] = useState(null);   // { inicio, pasos: [] }
  const [segundos, setSegundos] = useState(0);
  const [vivo, setVivo] = useState(null);               // lo que va escribiendo: { texto, pensado, tokensS }
  const [lienzo, setLienzo] = useState(null);           // { sesion, indice } abierto, { cerrado } si lo cerró a mitad, o null
  const [pendiente, setPendiente] = useState(null);
  const [catalogo, setCatalogo] = useState(null);       // lo de /jacobo/modelos
  const [menuModelo, setMenuModelo] = useState(false);
  const [gestionar, setGestionar] = useState(false);
  const [buscar, setBuscar] = useState("");
  const [renombrando, setRenombrando] = useState(null);
  const [estrecho, setEstrecho] = useState(() => window.innerWidth < 820);
  const [lateral, setLateral] = useState(() => window.innerWidth >= 820);
  const [arrastrando, setArrastrando] = useState(false);
  const finRef = useRef(null);
  const areaRef = useRef(null);
  const archivoRef = useRef(null);
  const abortRef = useRef(null);
  const menuRef = useRef(null);

  const t = TEMAS[prefs.tema || temaDelSistema()];
  const sesion = sesiones.find(s => s.id === activaId) || borrador;
  const mensajes = sesion.mensajes;

  const cambiarPrefs = useCallback(cambio => {
    setPrefs(p => { const n = { ...p, ...cambio }; guardarPrefs(n); return n; });
  }, []);

  useEffect(() => { guardarSesiones(sesiones); }, [sesiones]);

  useEffect(() => {
    const alCambiar = () => {
      const e = window.innerWidth < 820;
      setEstrecho(e);
      if (e) setLateral(false);
    };
    window.addEventListener("resize", alCambiar);
    return () => window.removeEventListener("resize", alCambiar);
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await apiFetch(`${API}/jacobo/modelos`, { headers: authHeaders() });
        if (!vivo) return;
        setCatalogo(r.ok ? await r.json() : { jacobo: { encendido: false, modelos: [] }, openai: [] });
      } catch {
        if (vivo) setCatalogo({ jacobo: { encendido: false, modelos: [] }, openai: [] });
      }
    })();
    return () => { vivo = false; };
  }, []);

  useEffect(() => {
    if (!trabajando) return;
    const id = setInterval(() => setSegundos(Math.round((Date.now() - trabajando.inicio) / 1000)), 500);
    return () => clearInterval(id);
  }, [trabajando]);

  useEffect(() => { finRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); },
            [mensajes.length, trabajando?.pasos.length, pendiente]);
  // Escribiendo se sigue sin animar: diez desplazamientos suaves por segundo se pisan.
  useEffect(() => { if (vivo) finRef.current?.scrollIntoView?.({ block: "end" }); }, [vivo]);

  // ── El lienzo ────────────────────────────────────────────────────────────
  const versiones = useMemo(() => versionesDe(mensajes), [mensajes]);
  const escribiendo = useMemo(() => (vivo ? paginaDe(vivo.texto) : null), [vivo]);
  const lienzoAbierto = escribiendo ? !lienzo?.cerrado : lienzo?.sesion === sesion.id && versiones.length > 0;
  const indiceLienzo = Math.min(lienzo?.indice ?? versiones.length - 1, versiones.length - 1);

  // El menú de modelos se cierra con Escape o pulsando fuera de él.
  useEffect(() => {
    if (!menuModelo) return;
    const alTeclear = e => { if (e.key === "Escape") setMenuModelo(false); };
    const alPulsar = e => { if (!menuRef.current?.contains(e.target)) setMenuModelo(false); };
    document.addEventListener("keydown", alTeclear);
    document.addEventListener("mousedown", alPulsar);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.removeEventListener("mousedown", alPulsar);
    };
  }, [menuModelo]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [texto]);

  // ── Modelos ──────────────────────────────────────────────────────────────
  const todos = useMemo(() => {
    const lista = [];
    for (const id of catalogo?.jacobo?.modelos || []) lista.push({ motor: "jacobo", id });
    for (const id of [...(catalogo?.openai || []), ...prefs.extra]) {
      if (!lista.some(m => m.motor === "openai" && m.id === id)) lista.push({ motor: "openai", id });
    }
    return lista;
  }, [catalogo, prefs.extra]);
  const visibles = todos.filter(m => !prefs.ocultos.includes(claveModelo(m)));
  const elegido = visibles.find(m => m.motor === prefs.modelo.motor && (!prefs.modelo.id || m.id === prefs.modelo.id))
    || visibles[0] || { motor: "jacobo", id: "" };
  const jacoboEncendido = !!catalogo?.jacobo?.encendido;
  const etiqueta = m => (m.motor === "jacobo" ? nombreModelo(m.id) : m.id);

  // ── Sesiones ─────────────────────────────────────────────────────────────
  function actualizarSesion(id, cambio) {
    setSesiones(prev => {
      const base = prev.some(s => s.id === id) ? prev : [{ ...borrador, id }, ...prev];
      return base.map(s => (s.id === id ? { ...s, ...cambio(s), actualizada: Date.now() } : s));
    });
  }

  function nueva() {
    if (trabajando) return;
    setBorrador(nuevaSesion());
    setActivaId(null);
    setPendiente(null);
    setTexto("");
    setAdjuntos([]);
    if (estrecho) setLateral(false);
    setTimeout(() => areaRef.current?.focus(), 0);
  }

  function abrir(id) {
    if (trabajando) return;
    setActivaId(id);
    setPendiente(null);
    if (estrecho) setLateral(false);
  }

  function borrar(id) {
    setSesiones(prev => prev.filter(s => s.id !== id));
    if (id === activaId) { setActivaId(null); setBorrador(nuevaSesion()); }
  }

  function avisar(aviso) {
    const id = activaId || borrador.id;
    if (!activaId) setActivaId(id);
    actualizarSesion(id, s => ({ mensajes: [...s.mensajes, { rol: "aviso", texto: aviso }] }));
  }

  // ── Adjuntos ─────────────────────────────────────────────────────────────
  async function anadirArchivos(lista) {
    const archivos = [...lista].slice(0, Math.max(0, MAX_ARCHIVOS - adjuntos.length));
    if (!archivos.length) return;
    setPreparando(n => n + archivos.length);
    for (const archivo of archivos) {
      try {
        const a = await prepararAdjunto(archivo);
        setAdjuntos(prev => [...prev, a]);
      } catch (e) {
        avisar(e.message);
      } finally {
        setPreparando(n => n - 1);
      }
    }
  }

  // ── El turno ─────────────────────────────────────────────────────────────
  async function enviar(textoForzado, historialBase) {
    const repitiendo = textoForzado !== undefined;
    const limpio = (repitiendo ? textoForzado : texto).trim();
    const enviados = repitiendo ? [] : adjuntos;
    if ((!limpio && !enviados.length) || trabajando || preparando) return;
    const id = activaId || borrador.id;
    const base = historialBase ?? mensajes;
    const nuevo = { rol: "user", texto: limpio, adjuntos: enviados.map(a => ({ nombre: a.nombre, tipo: a.tipo })) };
    const historial = ventanaHistorial(base);
    setActivaId(id);
    setSesiones(prev => {
      const lista = prev.some(s => s.id === id) ? prev : [{ ...borrador, id }, ...prev];
      return lista.map(s => (s.id !== id ? s : {
        ...s, mensajes: [...base, nuevo], actualizada: Date.now(),
        titulo: s.titulo || tituloDe(limpio || enviados[0]?.nombre),
      }));
    });
    if (!repitiendo) { setTexto(""); setAdjuntos([]); }
    setPendiente(null);
    setLienzo(l => (l?.cerrado ? null : l));
    const inicio = ahoraMs();
    setTrabajando({ inicio, pasos: [] });
    setSegundos(0);
    const control = new AbortController();
    abortRef.current = control;
    const anadir = (...extra) => actualizarSesion(id, s => ({ mensajes: [...s.mensajes, ...extra] }));
    // Lo que llega se junta aquí y se pinta diez veces por segundo: a 140 t/s, una vez por
    // trozo sería rehacer el chat entero 140 veces por segundo.
    const llegando = { texto: "", pensado: "", tokensS: 0, sucio: false };
    const pintar = setInterval(() => {
      if (llegando.sucio) { llegando.sucio = false; setVivo({ ...llegando }); }
    }, 100);
    try {
      const r = await apiFetch(`${API}/jacobo/chat`, {
        method: "POST", headers: jsonHeaders(), signal: control.signal,
        body: JSON.stringify({ mensaje: limpio, historial, adjuntos: enviados.map(paraEnviar),
                               motor: elegido.motor, modelo: elegido.id,
                               esfuerzo: admiteEsfuerzo(elegido) ? prefs.esfuerzo : "" }),
      });
      if (!r.ok) {
        const json = await r.json().catch(() => ({}));
        const detalle = Array.isArray(json.detail) ? "petición no válida" : json.detail;
        anadir({ rol: "aviso", texto: "No se pudo: " + (detalle || `error ${r.status}`) });
        return;
      }
      for await (const [tipo, datos] of leerEventos(r)) {
        if (tipo === "texto" || tipo === "pensando") {
          const donde = tipo === "texto" ? "texto" : "pensado";
          llegando[donde] = (datos.nuevo ? "" : llegando[donde]) + (datos.delta || "");
          llegando.tokensS = datos.tokens_s || llegando.tokensS;
          llegando.sucio = true;
        } else if (tipo === "herramienta") {
          setTrabajando(w => w && { ...w, pasos: [...w.pasos, datos.nombre || datos.herramienta || "herramienta"] });
        } else if (tipo === "adjuntos") {
          setTrabajando(w => w && { ...w, pasos: [...w.pasos, "adjuntos leídos"] });
        } else if (tipo === "aviso") {
          anadir({ rol: "aviso", texto: datos.texto });
        } else if (tipo === "error") {
          anadir({ rol: "aviso", texto: "No se pudo: " + (datos.detalle || "error") });
        } else if (tipo === "fin") {
          clearInterval(pintar);
          setVivo(null);
          if (paginaDe(datos.respuesta)) setLienzo(l => (l?.cerrado ? null : { sesion: id }));
          actualizarSesion(id, s => {
            const ms = [...s.mensajes];
            // El texto tal como llegó al modelo (hora y adjuntos dentro): es el que vuelve
            // en el historial para que jacobo reaproveche lo ya leído.
            const u = ultimoIndice(ms, m => m.rol === "user");
            if (u >= 0 && datos.mensaje_enviado) ms[u] = { ...ms[u], enviado: datos.mensaje_enviado };
            ms.push({ rol: "assistant", texto: datos.respuesta || "(sin respuesta)",
                      herramientas: datos.herramientas || [], razonamiento: datos.razonamiento || "",
                      modelo: datos.modelo || elegido.id, motor: datos.motor || elegido.motor,
                      segundos: Math.round((Date.now() - inicio) / 100) / 10, tokensS: datos.tokens_s || 0 });
            return { mensajes: ms };
          });
          setPendiente(datos.pendiente || null);
        }
      }
    } catch (e) {
      // Lo que ya había escrito no se pierde al detenerlo.
      if (llegando.texto.trim()) anadir({ rol: "assistant", texto: llegando.texto, motor: elegido.motor, modelo: elegido.id, tokensS: llegando.tokensS });
      anadir({ rol: "aviso", texto: e?.name === "AbortError" ? "Detenido." : "No se pudo: sin conexión con el servidor" });
    } finally {
      abortRef.current = null;
      clearInterval(pintar);
      setVivo(null);
      setTrabajando(null);
    }
  }

  function repetir() {
    const u = ultimoIndice(mensajes, m => m.rol === "user");
    if (u < 0 || trabajando) return;
    enviar(mensajes[u].texto, mensajes.slice(0, u));
  }

  async function confirmar(si) {
    const p = pendiente;
    setPendiente(null);
    const id = activaId || borrador.id;
    const anadir = m => actualizarSesion(id, s => ({ mensajes: [...s.mensajes, m] }));
    if (!si) { anadir({ rol: "aviso", texto: "Cancelado." }); return; }
    try {
      const r = await apiFetch(`${API}/jarvis/ejecutar`, { method: "POST", headers: jsonHeaders(), body: JSON.stringify(p) });
      const json = await r.json();
      if (r.ok && json.ok) anadir({ rol: "assistant", texto: json.resultado?.dile_al_usuario_literalmente || "Hecho." });
      else anadir({ rol: "aviso", texto: "No se pudo: " + (json.resultado?.motivo || json.resultado?.error || "error del servidor") });
    } catch {
      anadir({ rol: "aviso", texto: "No se pudo: sin conexión con el servidor" });
    }
  }

  // ── Estilos comunes ──────────────────────────────────────────────────────
  const botonIcono = { background: "none", border: "none", color: t.suave, cursor: "pointer", padding: 6,
                       borderRadius: 6, display: "inline-flex", alignItems: "center" };
  const fila = { display: "flex", alignItems: "center", gap: 8 };
  const consulta = buscar.trim().toLowerCase();
  const grupos = agruparPorFecha(sesiones.filter(s => !consulta
    || (s.titulo + " " + s.mensajes.map(m => m.texto).join(" ")).toLowerCase().includes(consulta)));
  const puedeEnviar = (texto.trim() || adjuntos.length) && !preparando;

  // Donde iría el código de un programa, una tarjeta que abre el lienzo.
  const tarjeta = mensaje => (lenguaje, codigo, clave) => {
    if (!/^html$/i.test(lenguaje) || !esPrograma(codigo)) return null;
    const indice = versiones.findIndex(v => v.mensaje === mensaje);
    const p = mensaje < 0 ? escribiendo : versiones[indice];
    if (!p) return null;
    return (
      <button key={clave} type="button" disabled={mensaje < 0} onClick={() => setLienzo({ sesion: sesion.id, indice })}
              style={{ display: "block", width: "100%", textAlign: "left", background: t.codigo, color: t.texto, border: `1px solid ${t.borde}`,
                       borderRadius: 12, padding: "11px 14px", margin: "10px 0", cursor: mensaje < 0 ? "default" : "pointer", fontFamily: "inherit" }}>
        <span style={{ display: "block", fontSize: 14, fontWeight: 600 }}>{p.titulo}</span>
        <span style={{ fontSize: 12.5, color: t.suave }}>
          {mensaje < 0 ? `Escribiendo · ${p.lineas} líneas` : `${p.lineas} líneas${versiones.length > 1 ? ` · v${indice + 1}` : ""} · Abrir en el lienzo`}</span>
      </button>
    );
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 96, background: t.fondo, color: t.texto, display: "flex",
                  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif", fontSize: 15 }}
         onDragOver={e => { e.preventDefault(); setArrastrando(true); }}
         onDragLeave={e => { if (e.currentTarget === e.target) setArrastrando(false); }}
         onDrop={e => { e.preventDefault(); setArrastrando(false); anadirArchivos(e.dataTransfer.files); }}>

      {lateral && estrecho && (
        <div onClick={() => setLateral(false)} style={{ position: "absolute", inset: 0, zIndex: 2, background: "rgba(0,0,0,.35)" }} />
      )}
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
                {lista.map(s => (
                  <div key={s.id} onClick={() => abrir(s.id)}
                       style={{ ...fila, gap: 2, padding: "7px 8px", borderRadius: 8, cursor: "pointer", fontSize: 13.5,
                                background: s.id === activaId ? t.hover : "transparent" }}>
                    {renombrando === s.id ? (
                      <input autoFocus defaultValue={s.titulo} onClick={e => e.stopPropagation()} aria-label="Nuevo título"
                             onBlur={e => { const v = e.target.value.trim(); if (v) actualizarSesion(s.id, () => ({ titulo: v })); setRenombrando(null); }}
                             onKeyDown={e => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") setRenombrando(null); }}
                             style={{ flex: 1, background: "transparent", color: t.texto, border: `1px solid ${t.borde}`, borderRadius: 4, fontSize: 13, padding: "2px 4px" }} />
                    ) : (
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.titulo || "Nueva conversación"}</span>
                    )}
                    {s.id === activaId && renombrando !== s.id && (
                      <>
                        <button onClick={e => { e.stopPropagation(); setRenombrando(s.id); }} style={{ ...botonIcono, padding: 3 }} title="Renombrar" aria-label="Renombrar"><Icono d={I.lapiz} tam={14} /></button>
                        <button onClick={e => { e.stopPropagation(); if (window.confirm("¿Borrar esta conversación?")) borrar(s.id); }} style={{ ...botonIcono, padding: 3 }} title="Borrar" aria-label="Borrar conversación"><Icono d={I.papelera} tam={14} /></button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))}
            {!sesiones.length && <div style={{ fontSize: 13, color: t.suave, padding: "12px 8px" }}>Aún no hay conversaciones.</div>}
          </nav>
          <div style={{ ...fila, padding: 10, borderTop: `1px solid ${t.borde}`, fontSize: 12, color: t.suave }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: jacoboEncendido ? t.texto : "transparent", border: `1px solid ${t.suave}` }} />
            <span style={{ flex: 1 }}>{catalogo ? (jacoboEncendido ? "jacobo en línea" : "jacobo apagado") : "comprobando…"}</span>
            <button onClick={() => cambiarPrefs({ tema: (prefs.tema || temaDelSistema()) === "oscuro" ? "claro" : "oscuro" })}
                    style={botonIcono} title="Blanco o negro" aria-label="Cambiar tema"><Icono d={I.tema} tam={16} /></button>
          </div>
        </aside>
      )}

      <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, position: "relative" }}>
        <header style={{ ...fila, padding: "10px 12px", justifyContent: "space-between" }}>
          <div style={fila}>
            {!lateral && <button onClick={() => setLateral(true)} style={botonIcono} title="Conversaciones" aria-label="Conversaciones"><Icono d={I.lateral} /></button>}
            {!lateral && <button onClick={nueva} style={botonIcono} title="Nueva conversación" aria-label="Nueva conversación"><Icono d={I.nuevo} /></button>}
            <div style={{ position: "relative" }} ref={menuRef}>
              <button onClick={() => setMenuModelo(v => !v)} aria-haspopup="menu" aria-expanded={menuModelo}
                      style={{ ...fila, gap: 4, background: "none", border: "none", color: t.texto, cursor: "pointer",
                               fontSize: estrecho ? 15 : 16, fontWeight: 600, padding: "6px 8px", borderRadius: 8, whiteSpace: "nowrap" }}>
                {etiqueta(elegido)}
                <span style={{ color: t.suave, display: "inline-flex" }}><Icono d={I.abajo} tam={16} /></span>
              </button>
              {menuModelo && (
                <div role="menu"
                     style={{ position: "absolute", top: "100%", left: 0, zIndex: 5, minWidth: 270, background: t.fondo,
                              border: `1px solid ${t.borde}`, borderRadius: 10, padding: 6, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
                  {[["jacobo", "En casa · jacobo"], ["openai", "OpenAI"]].map(([motor, rotulo]) => {
                    const deEste = visibles.filter(m => m.motor === motor);
                    if (!deEste.length) return null;
                    return (
                      <div key={motor}>
                        <div style={{ fontSize: 11, color: t.suave, padding: "6px 10px 4px" }}>{rotulo}</div>
                        {deEste.map(m => (
                          <button key={claveModelo(m)} role="menuitem"
                                  onClick={() => { cambiarPrefs({ modelo: { motor: m.motor, id: m.id } }); setMenuModelo(false); }}
                                  style={{ ...fila, width: "100%", justifyContent: "space-between", background: "none", border: "none",
                                           color: t.texto, cursor: "pointer", padding: "8px 10px", borderRadius: 6, fontSize: 14, textAlign: "left" }}>
                            <span>{etiqueta(m)}
                              {m.motor === "jacobo" && <span style={{ color: t.suave, fontSize: 12 }}> · {jacoboEncendido ? "gratis, en casa" : "apagado"}</span>}
                            </span>
                            {claveModelo(m) === claveModelo(elegido) && <span aria-label="elegido">✓</span>}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                  <div style={{ borderTop: `1px solid ${t.borde}`, margin: "6px 0" }} />
                  <button role="menuitem" onClick={() => { setGestionar(true); setMenuModelo(false); }}
                          style={{ width: "100%", background: "none", border: "none", color: t.suave, cursor: "pointer",
                                   padding: "8px 10px", fontSize: 13, textAlign: "left", borderRadius: 6 }}>Gestionar modelos…</button>
                </div>
              )}
            </div>
          </div>
          <div style={fila}>
            {admiteEsfuerzo(elegido) && estrecho && (
              <select value={prefs.esfuerzo} onChange={e => cambiarPrefs({ esfuerzo: e.target.value })} aria-label="Esfuerzo"
                      style={{ background: "transparent", color: t.texto, border: `1px solid ${t.borde}`, borderRadius: 999,
                               padding: "4px 8px", fontSize: 12, fontFamily: "inherit" }}>
                {ESFUERZOS.map(([valor, rotulo]) => <option key={valor} value={valor} style={{ color: "#000" }}>{rotulo}</option>)}
              </select>
            )}
            {admiteEsfuerzo(elegido) && !estrecho && (
              <div role="radiogroup" aria-label="Esfuerzo" style={{ display: "flex", border: `1px solid ${t.borde}`, borderRadius: 999, padding: 2 }}>
                {ESFUERZOS.map(([valor, rotulo]) => (
                  <button key={valor} role="radio" aria-checked={prefs.esfuerzo === valor} onClick={() => cambiarPrefs({ esfuerzo: valor })}
                          style={{ background: prefs.esfuerzo === valor ? t.texto : "transparent", color: prefs.esfuerzo === valor ? t.fondo : t.suave,
                                   border: "none", borderRadius: 999, padding: "4px 10px", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>{rotulo}</button>
                ))}
              </div>
            )}
            <button onClick={onSalir} style={botonIcono} title="Salir" aria-label="Salir de Jacobo"><Icono d={I.cerrar} /></button>
          </div>
        </header>

        <div style={{ flex: 1, overflowY: "auto" }}>
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "8px 20px 24px" }}>
            {!mensajes.length && !trabajando && (
              <div style={{ textAlign: "center", marginTop: "18vh" }}>
                <div style={{ fontSize: 26, fontWeight: 600, marginBottom: 22 }}>¿En qué le ayudo, señor?</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                  {SUGERENCIAS.map(s => (
                    <button key={s} onClick={() => { setTexto(s.replace("…", " ")); areaRef.current?.focus(); }}
                            style={{ background: "none", border: `1px solid ${t.borde}`, color: t.suave, borderRadius: 999,
                                     padding: "7px 14px", fontSize: 13, cursor: "pointer" }}>{s}</button>
                  ))}
                </div>
              </div>
            )}

            {mensajes.map((m, i) => {
              if (m.rol === "aviso") {
                return <div key={i} style={{ textAlign: "center", fontSize: 12.5, color: t.suave, margin: "14px 0" }}>{m.texto}</div>;
              }
              if (m.rol === "user") {
                return (
                  <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", margin: "22px 0 8px" }}>
                    {!!m.adjuntos?.length && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end", marginBottom: 6 }}>
                        {m.adjuntos.map((a, j) => (
                          <span key={j} style={{ fontSize: 12, color: t.suave, border: `1px solid ${t.borde}`, borderRadius: 8, padding: "4px 8px" }}>
                            {a.tipo === "imagen" ? "▣ " : "▤ "}{a.nombre}</span>
                        ))}
                      </div>
                    )}
                    {m.texto && (
                      <div style={{ background: t.burbuja, borderRadius: 18, padding: "9px 15px", maxWidth: "80%",
                                    whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.5 }}>{m.texto}</div>
                    )}
                  </div>
                );
              }
              const ultimo = i === mensajes.length - 1;
              return (
                <div key={i} style={{ margin: "8px 0 18px", lineHeight: 1.65 }}>
                  {m.razonamiento && (
                    <details style={{ margin: "4px 0 8px", color: t.suave, fontSize: 13 }}>
                      <summary style={{ cursor: "pointer" }}>Razonamiento</summary>
                      <div style={{ whiteSpace: "pre-wrap", borderLeft: `2px solid ${t.borde}`, paddingLeft: 12, marginTop: 6 }}>{m.razonamiento}</div>
                    </details>
                  )}
                  <Markdown texto={m.texto} t={t} bloque={tarjeta(i)} />
                  <div style={{ ...fila, gap: 2, color: t.suave, fontSize: 12, marginTop: 4, flexWrap: "wrap" }}>
                    <button onClick={() => navigator.clipboard?.writeText(m.texto)} style={{ ...botonIcono, padding: 4 }} title="Copiar" aria-label="Copiar respuesta"><Icono d={I.copiar} tam={15} /></button>
                    {ultimo && !trabajando && <button onClick={repetir} style={{ ...botonIcono, padding: 4 }} title="Volver a generar" aria-label="Volver a generar"><Icono d={I.repetir} tam={15} /></button>}
                    {(m.modelo || m.segundos) && (
                      <span style={{ marginLeft: 6 }}>
                        {m.motor === "jacobo" ? nombreModelo(m.modelo) : m.modelo}{m.segundos ? ` · ${String(m.segundos).replace(".", ",")} s` : ""}
                        {m.tokensS ? ` · ${Math.round(m.tokensS)} t/s` : ""}
                        {!!m.herramientas?.length && ` · ${m.herramientas.join(", ")}`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {trabajando && (
              <div style={{ color: t.suave, fontSize: 13.5, margin: "10px 0 18px" }} aria-live="polite">
                {trabajando.pasos.map((p, j) => <div key={j} style={{ margin: "2px 0" }}>✓ {p}</div>)}
                {vivo?.texto && <div aria-live="off" style={{ color: t.texto, fontSize: 15, lineHeight: 1.65 }}><Markdown texto={vivo.texto} t={t} bloque={tarjeta(-1)} /></div>}
                {vivo?.pensado && !vivo.texto && (
                  <div aria-live="off" style={{ borderLeft: `2px solid ${t.borde}`, paddingLeft: 12, margin: "4px 0 8px", whiteSpace: "pre-wrap" }}>{vivo.pensado.slice(-400)}</div>
                )}
                {/* El latido va con el contador y no con una animación CSS: infinita, repintaba la ventana a los
                    165 Hz del monitor mientras Jacobo piensa, con YouTube en la otra pantalla. */}
                <div style={{ opacity: segundos % 2 ? 0.55 : 1 }}>
                  {vivo?.texto ? "Escribiendo" : admiteEsfuerzo(elegido) && prefs.esfuerzo !== "rapido" ? "Pensando" : "Trabajando"}… {segundos} s
                  {vivo?.tokensS ? ` · ${Math.round(vivo.tokensS)} t/s` : ""}
                </div>
              </div>
            )}

            {pendiente && (
              <div style={{ border: `1px solid ${t.borde}`, borderRadius: 12, padding: "12px 14px", margin: "8px 0 18px" }}>
                <div style={{ fontSize: 14, marginBottom: 6 }}>¿Lo hago? <strong>{pendiente.herramienta}</strong></div>
                <pre style={{ fontSize: 12, color: t.suave, whiteSpace: "pre-wrap", margin: "0 0 10px", fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>
                  {JSON.stringify(pendiente.argumentos || {}, null, 2)}</pre>
                <div style={fila}>
                  <button onClick={() => confirmar(true)} style={{ background: t.boton, color: t.botonTexto, border: "none", borderRadius: 8, padding: "7px 14px", cursor: "pointer", fontSize: 13 }}>Sí, hazlo</button>
                  <button onClick={() => confirmar(false)} style={{ background: "none", color: t.texto, border: `1px solid ${t.borde}`, borderRadius: 8, padding: "7px 14px", cursor: "pointer", fontSize: 13 }}>No</button>
                </div>
              </div>
            )}
            <div ref={finRef} />
          </div>
        </div>

        <div style={{ padding: "0 16px 16px" }}>
          <div style={{ maxWidth: 760, margin: "0 auto", border: `1px solid ${t.borde}`, borderRadius: 22, background: t.fondo, padding: "8px 10px 8px 14px" }}>
            {(adjuntos.length > 0 || preparando > 0) && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "4px 0 8px" }}>
                {adjuntos.map((a, j) => (
                  <div key={j} style={{ ...fila, gap: 6, border: `1px solid ${t.borde}`, borderRadius: 10, padding: a.vista ? 3 : "6px 8px", fontSize: 12.5 }}>
                    {a.vista ? <img src={a.vista} alt={a.nombre} style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 7 }} />
                             : <span style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>▤ {a.nombre}{a.aviso ? " (recortado)" : ""}</span>}
                    <button onClick={() => setAdjuntos(prev => prev.filter((_, k) => k !== j))} style={{ ...botonIcono, padding: 2 }} aria-label={`Quitar ${a.nombre}`}><Icono d={I.cerrar} tam={13} /></button>
                  </div>
                ))}
                {preparando > 0 && <span style={{ fontSize: 12.5, color: t.suave, alignSelf: "center" }}>Leyendo {preparando} archivo{preparando > 1 ? "s" : ""}…</span>}
              </div>
            )}
            <textarea ref={areaRef} value={texto} rows={1} placeholder={`Escriba a ${elegido.motor === "jacobo" ? "Jacobo" : elegido.id}…`}
                      aria-label="Mensaje"
                      onChange={e => setTexto(e.target.value)}
                      onPaste={e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); anadirArchivos(f); } }}
                      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); enviar(); } }}
                      style={{ width: "100%", boxSizing: "border-box", resize: "none", border: "none", outline: "none", background: "transparent",
                               color: t.texto, fontSize: 15, lineHeight: 1.5, fontFamily: "inherit", padding: "6px 0", maxHeight: 220 }} />
            <div style={{ ...fila, justifyContent: "space-between" }}>
              <button onClick={() => archivoRef.current?.click()} style={botonIcono} title="Adjuntar archivos" aria-label="Adjuntar archivos"><Icono d={I.clip} /></button>
              <input ref={archivoRef} type="file" multiple hidden data-testid="jacobo-archivo"
                     onChange={e => { anadirArchivos(e.target.files); e.target.value = ""; }} />
              {trabajando ? (
                <button onClick={() => abortRef.current?.abort()} aria-label="Detener" title="Detener"
                        style={{ width: 34, height: 34, borderRadius: "50%", border: "none", background: t.boton, color: t.botonTexto, cursor: "pointer", display: "grid", placeItems: "center" }}>
                  <Icono d={I.parar} tam={14} /></button>
              ) : (
                <button onClick={() => enviar()} disabled={!puedeEnviar} aria-label="Enviar" title="Enviar"
                        style={{ width: 34, height: 34, borderRadius: "50%", border: "none", cursor: puedeEnviar ? "pointer" : "default", display: "grid", placeItems: "center",
                                 background: puedeEnviar ? t.boton : t.borde, color: puedeEnviar ? t.botonTexto : t.suave }}>
                  <Icono d={I.enviar} tam={16} /></button>
              )}
            </div>
          </div>
          <div style={{ textAlign: "center", fontSize: 11, color: t.suave, marginTop: 8 }}>
            {elegido.motor === "jacobo" ? "Qwen corre en jacobo, en casa. " : ""}Puede equivocarse: lo importante, compruébelo.
          </div>
        </div>

        {arrastrando && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: t.velo,
                        border: `2px dashed ${t.suave}`, fontSize: 16, pointerEvents: "none" }}>Suelte los archivos para adjuntarlos</div>
        )}
      </main>

      {lienzoAbierto && (
        <div style={estrecho ? { position: "absolute", inset: 0, zIndex: 4 } : { flex: "1.25 1 0", minWidth: 0, borderLeft: `1px solid ${t.borde}` }}>
          <Lienzo t={t} versiones={versiones} indice={indiceLienzo} alElegir={indice => setLienzo({ sesion: sesion.id, indice })}
                  escribiendo={escribiendo} tokensS={vivo?.tokensS} ocupado={!!trabajando}
                  alArreglar={fallo => enviar(`El programa da este error al ejecutarse: «${fallo}». Arréglalo.`, mensajes)}
                  alCerrar={() => setLienzo(escribiendo ? { cerrado: true } : null)} />
        </div>
      )}

      {gestionar && (
        <GestionarModelos t={t} todos={todos} prefs={prefs} cambiarPrefs={cambiarPrefs} catalogo={catalogo}
                          onCerrar={() => setGestionar(false)} />
      )}
    </div>
  );
}

function GestionarModelos({ t, todos, prefs, cambiarPrefs, catalogo, onCerrar }) {
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState("");
  const delSistema = new Set([...(catalogo?.openai || []), ...(catalogo?.jacobo?.modelos || [])]);

  function anadir() {
    const id = nuevo.trim().toLowerCase();
    if (!/^(gpt-|o\d|chatgpt-)[a-z0-9.-]{1,60}$/.test(id)) { setError("Un id de OpenAI, como gpt-4.1-mini u o4-mini."); return; }
    if (!prefs.extra.includes(id)) cambiarPrefs({ extra: [...prefs.extra, id] });
    setNuevo("");
    setError("");
  }

  function alternar(clave) {
    cambiarPrefs({ ocultos: prefs.ocultos.includes(clave) ? prefs.ocultos.filter(c => c !== clave) : [...prefs.ocultos, clave] });
  }

  return (
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, zIndex: 97, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Gestionar modelos"
           style={{ width: "min(460px, 92vw)", maxHeight: "80vh", overflowY: "auto", background: t.fondo, color: t.texto,
                    border: `1px solid ${t.borde}`, borderRadius: 14, padding: 18, fontFamily: "inherit" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Modelos</div>
          <button onClick={onCerrar} style={{ background: "none", border: "none", color: t.suave, cursor: "pointer" }} aria-label="Cerrar"><Icono d={I.cerrar} /></button>
        </div>
        <div style={{ fontSize: 12.5, color: t.suave, marginBottom: 10 }}>
          Los marcados salen en el selector. Los de jacobo son los que sirve ahora mismo la P100.
        </div>
        {todos.map(m => {
          const clave = `${m.motor}:${m.id}`;
          const propio = m.motor === "openai" && prefs.extra.includes(m.id) && !delSistema.has(m.id);
          return (
            <label key={clave} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 2px", borderBottom: `1px solid ${t.borde}`, fontSize: 14 }}>
              <input type="checkbox" checked={!prefs.ocultos.includes(clave)} onChange={() => alternar(clave)} />
              <span style={{ flex: 1 }}>{m.motor === "jacobo" ? nombreModelo(m.id) : m.id}
                <span style={{ color: t.suave, fontSize: 12 }}> · {m.motor === "jacobo" ? "jacobo" : "OpenAI"}</span></span>
              {propio && (
                <button onClick={e => { e.preventDefault(); cambiarPrefs({ extra: prefs.extra.filter(x => x !== m.id) }); }}
                        style={{ background: "none", border: "none", color: t.suave, cursor: "pointer", fontSize: 12 }}>Quitar</button>
              )}
            </label>
          );
        })}
        <div style={{ marginTop: 14, fontSize: 13, fontWeight: 600 }}>Añadir un modelo de OpenAI</div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input value={nuevo} onChange={e => setNuevo(e.target.value)} onKeyDown={e => e.key === "Enter" && anadir()} placeholder="gpt-4.1-mini"
                 aria-label="Id del modelo"
                 style={{ flex: 1, background: "transparent", color: t.texto, border: `1px solid ${t.borde}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, outline: "none" }} />
          <button onClick={anadir} style={{ background: t.boton, color: t.botonTexto, border: "none", borderRadius: 8, padding: "7px 14px", cursor: "pointer", fontSize: 13 }}>Añadir</button>
        </div>
        {error && <div style={{ color: t.suave, fontSize: 12, marginTop: 6 }}>{error}</div>}
      </div>
    </div>
  );
}
