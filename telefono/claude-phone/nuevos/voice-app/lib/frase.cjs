/**
 * La frase limpia (.cjs para que el repaso, que vive bajo un package.json de módulos ES,
 * pueda cargarla también): lo que se compara para saber si algo es un reflejo. Pura y sin
 * dependencias, porque la usan dos sitios que tienen que decir EXACTAMENTE lo mismo: la
 * llamada (`reflejos.js`, al oírla) y el repaso de la noche (`telefono/simulador/
 * aprender.js`, al aprenderla). Si cada uno limpiara a su manera, un reflejo aprendido
 * no casaría nunca con lo que se oye.
 */
'use strict';

function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9+ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Lo que se dice de más al pedir algo, por delante y por detrás
const DELANTE = /^(?:(?:oye|mira|venga|vale|hola|buenas|eh|em|ah|jarvis|harvis|senor|bueno|pues|y|ya|por favor|porfa|ahora|anda|a ver)\b ?)+/;
const PETICION = /^(?:(?:puedes|podrias|quiero que|me gustaria que|necesito que|haz el favor de|hazme el favor de)\b ?)+/;
const DETRAS = /(?: (?:por favor|porfa|jarvis|harvis|senor|ya|ahora|ahora mismo|anda|gracias))+$/;

function limpiar(texto) {
  let t = normalizar(texto);
  let antes;
  do {
    antes = t;
    t = t.replace(DELANTE, '').replace(PETICION, '').replace(DETRAS, '').trim();
  } while (t !== antes);
  return t;
}

module.exports = { normalizar, limpiar };
