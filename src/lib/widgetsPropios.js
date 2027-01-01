// Lógica pura de los widgets que cada uno le pide a Jarvis (docs/WIDGETS.md): cómo entran en
// la configuración del dashboard y cómo se encierra su código. El código lo escribe un modelo,
// así que se trata como de fuera: va en un iframe sin nuestro origen (ni token, ni
// localStorage, ni DOM), con una CSP que no lo deja salir, y todo lo que lee se lo damos
// nosotros por mensaje. `index.html` pone además `frame-src 'none'`, que le corta el truco de
// irse él a otra página con los datos en la dirección.

export const PREFIJO = "propio:";

// Lo que se puede leer, y de dónde. Las mismas claves que `FUENTES` de backend/widgets.py.
export const FUENTES = {
  agenda:   "/calendar/events",
  alarmas:  "/alarmas",
  casa:     "/casa/estado",
  clima:    "/weather",
  entregas: "/moodle/entregas",
  finanzas: "/finanzas/resumen",
  ideas:    "/ideas",
  libros:   "/libros",
  salud:    "/health/metrics",
  tareas:   "/tareas",
};

const VARIABLES = ["--bg", "--surface", "--surface2", "--border", "--border2", "--text", "--muted",
  "--muted2", "--accent", "--accent2", "--green"];
const COLOR = /^#[0-9a-f]{6}$/i;

/** La configuración de siempre con los widgets propios de ahora: los nuevos, al final de su
 *  columna; los que ya no existen, fuera; el resto, donde y como los dejó. */
export function conPropios(config, propios) {
  const lista = Array.isArray(propios) ? propios : [];
  const porId = new Map(lista.map(w => [PREFIJO + w.clave, w]));
  const queda = config
    .filter(w => !String(w.id).startsWith(PREFIJO) || porId.has(w.id))
    .map(w => (porId.has(w.id) && w.label !== porId.get(w.id).titulo
      ? { ...w, label: porId.get(w.id).titulo } : w));
  const nuevos = [...porId].filter(([id]) => !queda.some(w => w.id === id))
    .map(([id, w]) => ({ id, label: w.titulo, visible: true, column: w.columna === "right" ? "right" : "left" }));
  const igual = nuevos.length === 0 && queda.length === config.length && queda.every((w, i) => w === config[i]);
  return igual ? config : [...queda, ...nuevos];
}

/** Solo variables que conocemos y colores de verdad: esto acaba en el estilo de la página. */
export function coloresSanos(aspecto) {
  return Object.fromEntries(Object.entries(aspecto || {})
    .filter(([k, v]) => VARIABLES.includes(k) && COLOR.test(String(v))));
}

export function leerVariables(estilo) {
  return Object.fromEntries(VARIABLES.map(v => [v, estilo.getPropertyValue(v).trim()]).filter(([, x]) => x));
}

const PUENTE = `(()=>{let n=0;const e=new Map();
addEventListener("message",m=>{if(m.source!==parent||!m.data||m.data.jarvis!==1)return;
const p=e.get(m.data.id);if(!p)return;e.delete(m.data.id);
m.data.error?p[1](new Error(m.data.error)):p[0](m.data.valor)});
const di=(que,arg,id)=>parent.postMessage({jarvis:1,que,arg,id},"*");
const pide=(que,arg)=>new Promise((s,f)=>{const id=++n;e.set(id,[s,f]);di(que,arg,id)});
window.jarvis=Object.freeze({leer:f=>pide("leer",f),datos:()=>pide("datos"),guardar:d=>pide("guardar",d)});
addEventListener("error",x=>di("error",String(x.message)));
addEventListener("unhandledrejection",x=>di("error",String(x.reason&&x.reason.message||x.reason)));
addEventListener("DOMContentLoaded",()=>{const alto=()=>di("alto",Math.ceil(document.body.getBoundingClientRect().height));
new ResizeObserver(alto).observe(document.body);alto()})})();`;

/** El documento del iframe. Con datos suyos, ni una petición fuera; con internet, solo https. */
export function documentoDe(widget, variables) {
  const fuera = widget.internet && (widget.lee || []).length === 0;
  const csp = ["default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
    `img-src data: blob:${fuera ? " https:" : ""}`, "font-src data:", "base-uri 'none'", "form-action 'none'",
    ...(fuera ? ["connect-src https:", "media-src https:"] : [])].join("; ");
  const vars = Object.entries(variables || {}).map(([k, v]) => `${k}:${String(v).replace(/[<>{};]/g, "")}`).join(";");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
    + `<style>:root{${vars}}*{box-sizing:border-box}html{background:transparent}`
    + `body{margin:0;color:var(--text);font:14px/1.45 "DM Sans",system-ui,sans-serif;overflow-wrap:anywhere}`
    + `button{font:inherit;color:var(--text);background:var(--surface2);border:1px solid var(--border2);`
    + `border-radius:8px;padding:6px 12px;cursor:pointer}</style>`
    + `<script>${PUENTE}</script></head><body>${widget.codigo || ""}</body></html>`;
}

/** Qué hacer con un mensaje del iframe: `{ tipo, … }`, o null si no es de los nuestros. */
export function leerMensaje(datos, widget) {
  if (!datos || typeof datos !== "object" || datos.jarvis !== 1) return null;
  const { que, arg, id } = datos;
  if (que === "alto") {
    return Number.isFinite(arg) ? { tipo: "alto", alto: Math.min(900, Math.max(24, Math.round(arg))) } : null;
  }
  if (que === "error") return { tipo: "error", texto: String(arg).slice(0, 200) };
  if (!Number.isInteger(id)) return null;
  if (que === "datos") return { tipo: "datos", id };
  if (que === "guardar") {
    return arg === null || (typeof arg === "object" && !Array.isArray(arg))
      ? { tipo: "guardar", id, datos: arg } : { tipo: "no", id, motivo: "jarvis.guardar espera un objeto" };
  }
  if (que === "leer") {
    const puede = (widget.lee || []).includes(arg) && Object.hasOwn(FUENTES, arg);
    return puede ? { tipo: "leer", id, ruta: FUENTES[arg] }
      : { tipo: "no", id, motivo: `Este widget no puede leer «${String(arg).slice(0, 40)}»` };
  }
  return null;
}
