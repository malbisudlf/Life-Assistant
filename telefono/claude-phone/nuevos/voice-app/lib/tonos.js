/**
 * Parche 59: la voz con estados de ánimo.
 *
 * Claude pone, si viene a cuento, una línea `🎭 TONO: susurro` (o urgente, ironico), y la
 * frase viaja con el tono pegado delante («⟦susurro⟧Buenas noches»): así no hay que tocar a
 * los que ya llaman a `generateSpeech(texto, voz)`. Quien sintetiza lo separa (tts-service.js):
 *   - con VOZ_ANIMOS (una voz de Piper entrenada para cada tono), la dice jacobo;
 *   - mientras no exista, la dice Fish, que entiende el tono escrito entre corchetes;
 *   - si ninguna de las dos puede, sale con la voz de siempre: un tono nunca deja muda la
 *     llamada.
 * Además, una llamada entera puede tener su tono (`ttsConTono`): de madrugada y en casa,
 * susurra. En el coche no: por eso lo decide quien sabe dónde está (el saludo).
 */
'use strict';

const ETIQUETAS = {
  susurro: '[whispering softly] ',
  urgente: '[urgent, tense, speaking quickly] ',
  ironico: '[dry, sarcastic, deadpan] '
};
const MARCA = /^⟦([a-z]+)⟧/;
const LINEA = /🎭\s*TONO:\s*([a-záéíóú]+)/i;

function valido(tono) {
  const t = String(tono || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return Object.prototype.hasOwnProperty.call(ETIQUETAS, t) ? t : null;
}

function activos() { return process.env.TONOS !== '0'; }

/** {tono, texto} de una frase que puede traerlo pegado. */
function separar(frase) {
  const t = String(frase || '');
  const m = MARCA.exec(t);
  return m ? { tono: valido(m[1]), texto: t.slice(m[0].length) } : { tono: null, texto: t };
}

function marcar(texto, tono) {
  const v = valido(tono);
  const s = separar(texto);
  return v && activos() && s.texto ? '⟦' + v + '⟧' + s.texto : s.texto;
}

/** El tono que pide la respuesta de Claude, o null. */
function deRespuesta(respuesta) {
  const m = LINEA.exec(String(respuesta || ''));
  return m ? valido(m[1]) : null;
}

/** Un `extractVoiceLine` que además le pega el tono a la frase. */
function conTono(extraer) {
  return function (respuesta) { return marcar(extraer(respuesta), deRespuesta(respuesta)); };
}

/**
 * El mismo tts-service, con un tono por defecto para toda la llamada. `tono` es una
 * función: se puede saber a mitad (el saludo llega un poco después de descolgar).
 */
function ttsConTono(tts, tono) {
  const propio = Object.create(tts);
  const poner = function (texto) {
    return separar(texto).tono ? texto : marcar(texto, tono());
  };
  propio.generateSpeech = function (texto, voz) { return tts.generateSpeech(poner(texto), voz); };
  if (tts.anticipar) propio.anticipar = function (texto, voz) { return tts.anticipar(poner(texto), voz); };
  return propio;
}

module.exports = { ETIQUETAS, valido, separar, marcar, deRespuesta, conTono, ttsConTono, activos };
