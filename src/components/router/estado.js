// La lógica pura de la sección Router (docs/ROUTER.md): cómo cambia un mensaje con cada
// evento del trabajo, y las conversaciones guardadas en este navegador.
//
// Un mensaje del asistente ES un trabajo del router: lleva su `trabajo` (el id) y el
// último evento visto (`n`). Así, si se corta la conexión o se cierra la pestaña, se vuelve
// a pedir `desde = n + 1` y se sigue donde se quedó: el trabajo vive en caja, no aquí.

const CLAVE = "la_router_sesiones";
const CLAVE_PREFS = "la_router_prefs";
const MAX_SESIONES = 60;

export const RUTAS = {
  qwen: { nombre: "Qwen", lugar: "jacobo", nota: "gratis, en casa" },
  opus: { nombre: "Opus", lugar: "jefe", nota: "piensa y reparte a la cuadrilla" },
};

export function nuevoTrabajo(id) {
  return { rol: "assistant", trabajo: id, estado: "en_marcha", n: -1, ruta: "", motivo: "",
           forzada: false, pasos: [], texto: "", razonamiento: "", pensando: false, avisos: [],
           inicio: Date.now() };
}

// Aplica un evento del router a un mensaje. Pura: devuelve otro objeto.
export function aplicarEvento(m, ev) {
  if (!ev || typeof ev !== "object") return m;
  if (typeof ev.n === "number" && ev.n <= m.n) return m;     // ya visto (al reengancharse)
  const r = { ...m, n: typeof ev.n === "number" ? ev.n : m.n };
  switch (ev.tipo) {
    case "ruta":
      return { ...r, ruta: ev.ruta, motivo: ev.motivo || "", forzada: !!ev.forzada, segundosRuta: ev.segundos };
    case "aviso":
      return { ...r, avisos: [...r.avisos, ev.texto] };
    case "mensaje":
      // Lo que dijo antes de usar una herramienta («voy a mirar…») pasa a la línea de
      // actividad; el texto principal es el del último mensaje.
      if (!r.texto.trim()) return r;
      return { ...r, pasos: [...r.pasos, { tipo: "nota", texto: r.texto.trim() }], texto: "" };
    case "pensando":
      return { ...r, pensando: true, razonamiento: r.razonamiento + (ev.texto || "") };
    case "texto":
      return { ...r, pensando: false, texto: r.texto + (ev.texto || "") };
    case "herramienta":
      return { ...r, pensando: false,
               pasos: [...r.pasos, { tipo: "herramienta", id: ev.id, nombre: ev.nombre, detalle: ev.detalle || ev.nombre, estado: "en_curso" }] };
    case "herramienta_fin":
      return { ...r, pasos: r.pasos.map(p => (p.tipo === "herramienta" && p.id === ev.id
        ? { ...p, estado: ev.error ? "error" : "ok", resumen: ev.resumen || "" } : p)) };
    case "fin":
      return { ...r, estado: "hecho", pensando: false, texto: ev.respuesta || r.texto, modelo: ev.modelo,
               segundos: ev.segundos, tokens: ev.tokens, tps: ev.tps, coste: ev.coste_usd,
               sesionClaude: ev.sesion_claude || "" };
    case "error":
      return { ...r, estado: "error", pensando: false, error: ev.error || "error" };
    case "cancelado":
      return { ...r, estado: "cancelado", pensando: false };
    default:
      return r;
  }
}

// Qué está haciendo ahora, en una frase, para la línea que late mientras trabaja.
export function queHace(m) {
  if (!m.ruta) return "Decidiendo quién lo hace";
  const abierto = [...m.pasos].reverse().find(p => p.tipo === "herramienta" && p.estado === "en_curso");
  if (abierto) return abierto.detalle;
  if (m.pensando) return m.ruta === "opus" ? "Opus está pensando" : "Qwen está pensando";
  if (m.texto) return "Escribiendo";
  return m.ruta === "opus" ? "Opus está mirando" : "Qwen está escribiendo";
}

export function cuentaPasos(m) {
  const h = m.pasos.filter(p => p.tipo === "herramienta");
  return { total: h.length, cuadrilla: h.filter(p => p.nombre?.startsWith("mcp__cuadrilla__encargar")).length,
           errores: h.filter(p => p.estado === "error").length };
}

// El historial que viaja con la petición: lo que se dijo, sin pasos ni metadatos.
export function historialDe(mensajes, max = 12) {
  return mensajes.filter(m => (m.rol === "user" || (m.rol === "assistant" && m.estado === "hecho")) && m.texto?.trim())
    .slice(-max).map(m => ({ rol: m.rol, texto: m.texto.slice(0, 20000) }));
}

// La sesión de Claude que se reanuda: la del último trabajo de Opus en este mismo
// proyecto. Si se cambió de proyecto, se empieza otra (la sesión vive en su carpeta).
export function sesionParaReanudar(mensajes, proyecto) {
  for (let k = mensajes.length - 1; k >= 0; k--) {
    const m = mensajes[k];
    if (m.rol === "assistant" && m.ruta === "opus" && m.sesionClaude) {
      return (m.proyecto || "") === (proyecto || "") ? m.sesionClaude : "";
    }
  }
  return "";
}

export function nuevaSesion() {
  const ahora = Date.now();
  return { id: `r${ahora.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
           titulo: "", creada: ahora, actualizada: ahora, mensajes: [] };
}

export function cargarSesiones() {
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE) || "null");
    if (Array.isArray(datos?.sesiones)) return datos.sesiones;
  } catch {
    // localStorage roto o bloqueado: se empieza de cero
  }
  return [];
}

export function guardarSesiones(sesiones) {
  let lista = sesiones.filter(s => s.mensajes.length > 0)
    .sort((a, b) => b.actualizada - a.actualizada).slice(0, MAX_SESIONES);
  for (let intento = 0; intento < 6; intento++) {
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ sesiones: lista }));
      return true;
    } catch {
      if (lista.length <= 1) return false;
      lista = lista.slice(0, -1);
    }
  }
  return false;
}

export function cargarPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE_PREFS) || "{}");
    return { tema: p.tema || "", modo: ["auto", "qwen", "opus"].includes(p.modo) ? p.modo : "auto",
             proyecto: typeof p.proyecto === "string" ? p.proyecto : "" };
  } catch {
    return { tema: "", modo: "auto", proyecto: "" };
  }
}

export function guardarPrefs(prefs) {
  try { localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs)); } catch { /* sin sitio: da igual */ }
}

export function formatoCoste(usd) {
  if (typeof usd !== "number" || !isFinite(usd)) return "";
  return usd < 0.01 ? "<0,01 $" : `${usd.toFixed(2).replace(".", ",")} $`;
}

export function formatoDuracion(s) {
  if (typeof s !== "number" || !isFinite(s)) return "";
  if (s < 60) return `${String(Math.round(s * 10) / 10).replace(".", ",")} s`;
  const min = Math.floor(s / 60);
  return `${min} min ${Math.round(s - min * 60)} s`;
}
