// Los archivos que se adjuntan en la sección Jacobo, listos para mandar.
//
// Qwen no ve imágenes ni lee PDF: todo le llega como texto. El texto plano (código, CSV,
// Markdown…) se lee aquí mismo; PDF, Word y PowerPoint los convierte `/jacobo/extraer`;
// y las imágenes se reducen y se mandan en base64 para que el backend las describa.
import { API, apiFetch, authHeaders } from "../../lib/api";

const LADO_MAXIMO = 1600;           // px: de sobra para leer una captura
export const MAX_ARCHIVOS = 8;
const MAX_TEXTO = 120000;           // el mismo tope que JACOBO_MAX_TEXTO en el backend

const EXT_TEXTO = new Set(("txt md markdown csv tsv json jsonl yaml yml toml ini cfg conf log xml html htm css " +
  "js jsx ts tsx mjs cjs py rb go rs java kt c h cpp hpp cs php sh bash zsh ps1 bat sql r m swift lua pl " +
  "env gitignore dockerfile makefile tex srt vtt").split(" "));
const EXT_DOCUMENTO = new Set(["pdf", "docx", "pptx"]);

const extension = nombre => (nombre.includes(".") ? nombre.split(".").pop().toLowerCase() : nombre.toLowerCase());

export function tipoDe(archivo) {
  if (archivo.type?.startsWith("image/")) return "imagen";
  const ext = extension(archivo.name || "");
  if (EXT_DOCUMENTO.has(ext)) return "documento";
  if (archivo.type?.startsWith("text/") || EXT_TEXTO.has(ext)) return "texto";
  return "desconocido";
}

function leerComoTexto(archivo) {
  return new Promise((resolver, rechazar) => {
    const r = new FileReader();
    r.onload = () => resolver(String(r.result || ""));
    r.onerror = () => rechazar(new Error("no se pudo leer"));
    r.readAsText(archivo);
  });
}

function reducirImagen(archivo) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, LADO_MAXIMO / Math.max(img.width, img.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(img.width * escala);
      lienzo.height = Math.round(img.height * escala);
      lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
      URL.revokeObjectURL(url);
      const dataUrl = lienzo.toDataURL("image/jpeg", 0.85);
      resolver({ imagen: dataUrl.split(",")[1], mime: "image/jpeg", vista: dataUrl });
    };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error("no es una imagen válida")); };
    img.src = url;
  });
}

// Un archivo del disco → { nombre, tipo, texto?, imagen?, mime?, vista?, aviso? }.
// Lanza Error con un mensaje para el usuario si no se puede adjuntar.
export async function prepararAdjunto(archivo) {
  const nombre = archivo.name || "archivo";
  const tipo = tipoDe(archivo);
  if (tipo === "imagen") {
    return { nombre, tipo, ...(await reducirImagen(archivo)) };
  }
  if (tipo === "texto") {
    const texto = await leerComoTexto(archivo);
    return { nombre, tipo, texto: texto.slice(0, MAX_TEXTO),
             aviso: texto.length > MAX_TEXTO ? "recortado" : "" };
  }
  if (tipo === "documento") {
    const datos = new FormData();
    datos.append("archivo", archivo, nombre);
    const r = await apiFetch(`${API}/jacobo/extraer`, { method: "POST", headers: authHeaders(), body: datos });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(json.detail || `No he podido leer «${nombre}»`);
    return { nombre, tipo, texto: json.texto, aviso: json.recortado ? "recortado" : "" };
  }
  throw new Error(`«${nombre}»: de momento solo texto, código, PDF, Word, PowerPoint e imágenes`);
}

// Lo que viaja al backend (sin la vista previa).
export function paraEnviar(adjunto) {
  return adjunto.tipo === "imagen"
    ? { nombre: adjunto.nombre, imagen: adjunto.imagen, mime: adjunto.mime }
    : { nombre: adjunto.nombre, texto: adjunto.texto };
}
