/**
 * Parche 61: contestar en cuanto acaba la herramienta, sin esperar la segunda vuelta de Claude.
 *
 * Un turno con herramienta son dos vueltas al modelo, decidir y redactar, y la segunda cuesta
 * ~1,2-1,5 s. Muchas veces lo que redacta ya se sabía: «De acuerdo.» al proponer algo, o el
 * «Hecho, señor: …» que Claude ha dejado escrito al pedir la herramienta. En esos casos el
 * backend pone en el resultado `atajo: {decir, confirmar?}` (`backend/llamada.py`, «El
 * atajo») y aquí se convierte en la respuesta del turno. Claude acaba su vuelta igual, y lo
 * que escriba no lo oye nadie: su conversación queda entera.
 *
 * Se apaga con ATAJO=0 (o TELEFONO_ATAJO=0 en el backend).
 */
'use strict';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MARCAS = /[🗣✅📖🎙🔊⏳🎭📞🎯⟦⟧]/u;
const FRASE_MAX = 300;

function activo() {
  return process.env.ATAJO !== '0';
}

/** El texto de un `tool_result`, venga como cadena o como trozos. */
function textoDe(contenido) {
  if (typeof contenido === 'string') return contenido;
  if (!Array.isArray(contenido)) return '';
  return contenido.map(function (c) { return c && c.type === 'text' ? String(c.text || '') : ''; }).join('');
}

/** La respuesta del turno, con el formato de siempre, o null si este resultado no trae atajo. */
function respuestaDe(contenido) {
  let datos;
  try { datos = JSON.parse(textoDe(contenido)); } catch { return null; }
  const a = datos && typeof datos === 'object' ? datos.atajo : null;
  if (!a || typeof a !== 'object' || typeof a.decir !== 'string') return null;
  const decir = a.decir.replace(/\s+/g, ' ').trim();
  if (!decir || decir.length > FRASE_MAX || MARCAS.test(decir)) return null;
  if (a.confirmar !== undefined && !(typeof a.confirmar === 'string' && UUID.test(a.confirmar))) return null;
  return '🗣️ VOICE_RESPONSE: ' + decir + (a.confirmar ? '\n✅ CONFIRMAR: ' + a.confirmar : '');
}

/**
 * Lo que se quedó sin oír, para decírselo a Claude en la frase siguiente; '' si nada.
 * Claude dijo que con esa herramienta bastaba: si después ha usado más, no era verdad.
 */
function loQueFalta(dicho, final, despues) {
  if (!despues) return '';
  const limpio = function (t) { return String(t || '').replace(/[[\]«»]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400); };
  return '[De tu respuesta anterior solo oyó «' + limpio(dicho.replace(/^🗣️ VOICE_RESPONSE: /u, '').split('\n')[0]) +
    '». Lo que escribiste después no lo ha oído: «' + limpio(final) + '». Si aún viene a cuento, díselo ahora.] ';
}

module.exports = { activo, respuestaDe, loQueFalta, textoDe };
