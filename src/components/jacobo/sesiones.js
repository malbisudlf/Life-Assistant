// Las conversaciones de la sección Jacobo y sus preferencias, en este navegador.
//
// Viven en localStorage y no en el backend a propósito: el backend no guarda
// conversaciones (ver `_jarvis_turno_bruto`), y así no hay nada que purgar el día que se
// quieran borrar. Cada sesión guarda sus mensajes tal como se ven Y tal como se mandaron
// (`enviado`, con la hora y los adjuntos dentro): es lo que vuelve como historial.

const CLAVE = "la_jacobo_sesiones";
const CLAVE_VIEJA = "la_jacobo_chat";
const CLAVE_PREFS = "la_jacobo_prefs";
const MAX_SESIONES = 60;

export function nuevaSesion() {
  const ahora = Date.now();
  return { id: `s${ahora.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
           titulo: "", creada: ahora, actualizada: ahora, mensajes: [] };
}

export function cargarSesiones() {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (crudo) {
      const datos = JSON.parse(crudo);
      if (Array.isArray(datos?.sesiones)) return datos.sesiones;
    }
    // La sección antigua guardaba una sola conversación: pasa a ser la primera sesión.
    const vieja = JSON.parse(localStorage.getItem(CLAVE_VIEJA) || "null");
    if (Array.isArray(vieja) && vieja.length) {
      const s = { ...nuevaSesion(), mensajes: vieja };
      s.titulo = tituloDe(vieja.find(m => m.rol === "user")?.texto || "");
      return [s];
    }
  } catch {
    // localStorage roto o bloqueado: se empieza de cero
  }
  return [];
}

export function guardarSesiones(sesiones) {
  // Las vacías no se guardan: abrir «Nueva conversación» y salir no deja basura.
  let lista = sesiones.filter(s => s.mensajes.length > 0)
    .sort((a, b) => b.actualizada - a.actualizada).slice(0, MAX_SESIONES);
  for (let intento = 0; intento < 6; intento++) {
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ sesiones: lista }));
      localStorage.removeItem(CLAVE_VIEJA);
      return true;
    } catch {
      // Sin sitio (los adjuntos pesan): fuera la más antigua y se reintenta.
      if (lista.length <= 1) return false;
      lista = lista.slice(0, -1);
    }
  }
  return false;
}

export function tituloDe(texto) {
  const limpio = String(texto || "").replace(/\s+/g, " ").trim();
  if (!limpio) return "Nueva conversación";
  return limpio.length > 48 ? limpio.slice(0, 47) + "…" : limpio;
}

// Para la barra lateral: «Hoy», «Ayer», «Últimos 7 días», «Antes».
export function agruparPorFecha(sesiones, ahora = Date.now()) {
  const inicioHoy = new Date(ahora); inicioHoy.setHours(0, 0, 0, 0);
  const hoy = inicioHoy.getTime(), dia = 86400000;
  const grupos = [["Hoy", []], ["Ayer", []], ["Últimos 7 días", []], ["Antes", []]];
  for (const s of [...sesiones].sort((a, b) => b.actualizada - a.actualizada)) {
    const t = s.actualizada;
    const i = t >= hoy ? 0 : t >= hoy - dia ? 1 : t >= hoy - 7 * dia ? 2 : 3;
    grupos[i][1].push(s);
  }
  return grupos.filter(([, lista]) => lista.length);
}

const PREFS_POR_DEFECTO = {
  modelo: { motor: "jacobo", id: "" },   // id vacío = el que sirva jacobo
  esfuerzo: "rapido",
  tema: "",                              // "" = el del sistema; "claro" u "oscuro"
  ocultos: [],                           // modelos quitados del selector ("motor:id")
  extra: [],                             // modelos de OpenAI añadidos a mano
};

export function cargarPrefs() {
  try {
    return { ...PREFS_POR_DEFECTO, ...JSON.parse(localStorage.getItem(CLAVE_PREFS) || "{}") };
  } catch {
    return { ...PREFS_POR_DEFECTO };
  }
}

export function guardarPrefs(prefs) {
  try {
    localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs));
  } catch {
    // sin sitio: las preferencias son lo de menos
  }
}

// «qwen3.8-27b» → «Qwen 3.8 27B»; los de OpenAI se quedan como son.
export function nombreModelo(id) {
  const q = /^qwen([\d.]+)-(\d+)b/i.exec(id || "");
  if (q) return `Qwen ${q[1]} ${q[2]}B`;
  return id || "Jacobo";
}

// Qwen piensa más o menos; de OpenAI, solo los razonadores (gpt-5, o3…). GPT-6 con
// herramientas solo admite «none», así que con él no se ofrece.
export function admiteEsfuerzo(m) {
  return m.motor === "jacobo" || (/^(gpt-5|o\d)/i.test(m.id || "") && !/^gpt-6/i.test(m.id || ""));
}
