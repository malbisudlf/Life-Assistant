// El lienzo: saca del texto de Jacobo el programa que trae y lo deja listo para correr
// encerrado. Lógica pura; la pantalla es Lienzo.jsx.

// Un bloque ```html, cerrado o todavía escribiéndose. Lo de dentro no puede llevar una valla
// al principio de línea, que es lo que lo cierra.
const RE_BLOQUE = /(^|\n)[ \t]*```(?:html|HTML)[ \t]*\n([\s\S]*?)(?:\n[ \t]*```[ \t]*(?=\n|$)|$)/;

/** ¿Es un programa de verdad y no un trocito de ejemplo («usa <b>así</b>»)? */
export const esPrograma = codigo => /<(!doctype|html|body|script|canvas|svg|style)\b/i.test(codigo || "");

/** El programa de un mensaje: { codigo, cerrado, titulo, lineas }, o null si no trae. */
export function paginaDe(texto) {
  const m = RE_BLOQUE.exec(String(texto || "").replace(/\r\n/g, "\n"));
  if (!m || !esPrograma(m[2])) return null;
  const codigo = m[2];
  const titulo = /<title>([^<]{1,80})<\/title>/i.exec(codigo)?.[1]?.trim() || "Sin título";
  return { codigo, cerrado: /\n[ \t]*```[ \t]*$/.test(m[0]), titulo, lineas: codigo.split("\n").length };
}

/** Las versiones de una conversación, de la primera a la última. */
export function versionesDe(mensajes) {
  return (mensajes || []).flatMap((m, i) => {
    const p = m.rol === "assistant" ? paginaDe(m.texto) : null;
    return p ? [{ ...p, mensaje: i }] : [];
  });
}

// Lo escribe un modelo que puede haber leído webs y mensajes de cualquiera, así que corre en
// un iframe `sandbox` SIN `allow-same-origin`: otro origen, sin el token, sin las cookies y sin
// tocar el dashboard. Y con esta política tampoco puede pedir nada a internet.
export const SANDBOX = "allow-scripts allow-pointer-lock";
const POLITICA = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
  + "img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";

// En ese origen `localStorage` lanza una excepción, y casi todos los juegos guardan ahí el
// récord: se les da uno de mentira que dura lo que la partida. Y los errores se cuentan a la
// página de fuera, para poder decir «que lo arregle».
const AYUDA = `(()=>{const m=()=>{const d=new Map();return{getItem:k=>d.has(String(k))?d.get(String(k)):null,`
  + `setItem:(k,v)=>{d.set(String(k),String(v))},removeItem:k=>{d.delete(String(k))},clear:()=>d.clear(),`
  + `key:i=>[...d.keys()][i]??null,get length(){return d.size}}};`
  + `for(const n of["localStorage","sessionStorage"])try{Object.defineProperty(window,n,{value:m(),configurable:true})}catch{}`
  + `let n=0;const c=t=>{if(n++<3)parent.postMessage({lienzo:"error",texto:String(t).slice(0,300)},"*")};`
  + `addEventListener("error",e=>c((e.message||"error")+(e.lineno?" (línea "+e.lineno+")":"")));`
  + `addEventListener("unhandledrejection",e=>c(e.reason?.message||e.reason));})()`;

/** El documento que va en `srcdoc`: la política y la ayuda por delante de todo lo suyo. */
export function documento(codigo) {
  // Sin saltos de línea delante: así el número de línea de un error es el de su código.
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLITICA}">`
    + `<script>${AYUDA}</script>` + String(codigo || "").replace(/^\s*<!doctype[^>]*>/i, "");
}

export function nombreArchivo(titulo) {
  const limpio = String(titulo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return `${limpio || "lienzo"}.html`;
}
