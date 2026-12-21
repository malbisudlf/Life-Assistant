/**
 * Parche 59: Ogg/Opus, el formato de los audios de WhatsApp, de ida y de vuelta.
 *
 * La imagen de la voice-app no lleva ffmpeg, y no hace falta: `opusscript` es libopus
 * compilado a WebAssembly (sin nada nativo que construir) y el contenedor Ogg son cuatro
 * cabeceras. Todo en memoria. PCM siempre de 16 bits LE, mono, a 16 kHz, que es lo que da
 * el audio de la llamada.
 */
'use strict';

const HZ = 16000;
const TRAMA = 320;                 // 20 ms a 16 kHz
const GRANO = 960;                 // esos 20 ms, en las muestras a 48 kHz que cuenta Ogg
const PRESKIP = 312;               // lo que tarda libopus en arrancar, a 48 kHz
const BITRATE = 24000;

let Opus = null;
function codificador() {
  if (!Opus) Opus = require('opusscript');
  return new Opus(HZ, 1, Opus.Application.VOIP);
}

const TABLA = (function () {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();

function crc(buf) {
  let c = 0;
  for (let i = 0; i < buf.length; i++) c = ((c << 8) ^ TABLA[((c >>> 24) ^ buf[i]) & 0xff]) >>> 0;
  return c >>> 0;
}

/** Una página con paquetes enteros. `tipo`: 2 la primera, 4 la última, 0 las demás. */
function pagina(paquetes, grano, serie, numero, tipo) {
  const lazos = [];
  for (const p of paquetes) {
    let n = p.length;
    while (n >= 255) { lazos.push(255); n -= 255; }
    lazos.push(n);
  }
  const cab = Buffer.alloc(27 + lazos.length);
  cab.write('OggS', 0, 'latin1');
  cab[5] = tipo;
  cab.writeBigUInt64LE(BigInt(grano), 6);
  cab.writeUInt32LE(serie, 14);
  cab.writeUInt32LE(numero, 18);
  cab[26] = lazos.length;
  Buffer.from(lazos).copy(cab, 27);
  const todo = Buffer.concat([cab].concat(paquetes));
  todo.writeUInt32LE(crc(todo), 22);
  return todo;
}

/** PCM → Ogg/Opus. Lanza si no hay audio. */
function codificar(pcm) {
  const muestras = Math.floor(pcm.length / 2);
  if (muestras < TRAMA) throw new Error('sin audio que codificar');
  const enc = codificador();
  try {
    if (typeof enc.setBitrate === 'function') enc.setBitrate(BITRATE);
    const paquetes = [];
    for (let i = 0; i < muestras; i += TRAMA) {
      let trama = pcm.subarray(i * 2, (i + TRAMA) * 2);
      if (trama.length < TRAMA * 2) trama = Buffer.concat([trama, Buffer.alloc(TRAMA * 2 - trama.length)]);
      paquetes.push(Buffer.from(enc.encode(trama, TRAMA)));
    }
    const serie = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    const cabeza = Buffer.alloc(19);
    cabeza.write('OpusHead', 0, 'latin1');
    cabeza[8] = 1; cabeza[9] = 1;
    cabeza.writeUInt16LE(PRESKIP, 10);
    cabeza.writeUInt32LE(HZ, 12);
    const marca = Buffer.from('jarvis');
    const etiquetas = Buffer.concat([Buffer.from('OpusTags', 'latin1'),
      Buffer.from([marca.length, 0, 0, 0]), marca, Buffer.from([0, 0, 0, 0])]);
    const paginas = [pagina([cabeza], 0, serie, 0, 2), pagina([etiquetas], 0, serie, 1, 0)];
    const POR_PAGINA = 50;           // un segundo
    for (let i = 0; i < paquetes.length; i += POR_PAGINA) {
      const grupo = paquetes.slice(i, i + POR_PAGINA);
      const ultima = i + POR_PAGINA >= paquetes.length;
      const grano = ultima ? PRESKIP + muestras * 3 : (i + grupo.length) * GRANO;
      paginas.push(pagina(grupo, grano, serie, paginas.length, ultima ? 4 : 0));
    }
    return Buffer.concat(paginas);
  } finally {
    enc.delete();
  }
}

/** Los paquetes de un Ogg, en orden (uno puede seguir en la página siguiente). */
function paquetesDe(ogg) {
  const fuera = [];
  let trozos = [];
  let i = 0;
  while (i + 27 <= ogg.length) {
    if (ogg.toString('latin1', i, i + 4) !== 'OggS') throw new Error('no es un Ogg');
    const n = ogg[i + 26];
    let datos = i + 27 + n;
    for (let k = 0; k < n; k++) {
      const largo = ogg[i + 27 + k];
      if (datos + largo > ogg.length) return fuera;      // cortado: vale lo que haya
      trozos.push(ogg.subarray(datos, datos + largo));
      datos += largo;
      if (largo < 255) { fuera.push(Buffer.concat(trozos)); trozos = []; }
    }
    i = datos;
  }
  return fuera;
}

/** Ogg/Opus → PCM a 16 kHz mono. */
function descodificar(ogg) {
  const paquetes = paquetesDe(ogg);
  if (!paquetes.length || paquetes[0].toString('latin1', 0, 8) !== 'OpusHead') throw new Error('no es Opus');
  const salto = Math.round(paquetes[0].readUInt16LE(10) / 3) * 2;
  const dec = codificador();
  try {
    const trozos = [];
    for (const p of paquetes.slice(2)) {
      if (!p.length) continue;
      try { trozos.push(Buffer.from(dec.decode(p))); } catch (e) { /* un paquete roto es un chasquido */ }
    }
    const pcm = Buffer.concat(trozos);
    if (!pcm.length) throw new Error('sin audio dentro');
    return pcm.subarray(Math.min(salto, pcm.length));
  } finally {
    dec.delete();
  }
}

/** PCM → WAV, para que lo reproduzca FreeSWITCH. */
function aWav(pcm, hz) {
  const cab = Buffer.alloc(44);
  const frecuencia = hz || HZ;
  cab.write('RIFF', 0, 'latin1'); cab.writeUInt32LE(36 + pcm.length, 4); cab.write('WAVEfmt ', 8, 'latin1');
  cab.writeUInt32LE(16, 16); cab.writeUInt16LE(1, 20); cab.writeUInt16LE(1, 22);
  cab.writeUInt32LE(frecuencia, 24); cab.writeUInt32LE(frecuencia * 2, 28);
  cab.writeUInt16LE(2, 32); cab.writeUInt16LE(16, 34);
  cab.write('data', 36, 'latin1'); cab.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([cab, pcm]);
}

/** El dibujo de la onda que enseña WhatsApp: 64 alturas de 0 a 100. */
function onda(pcm) {
  const n = Math.floor(pcm.length / 2);
  const alturas = new Array(64).fill(0);
  for (let b = 0; b < 64; b++) {
    const desde = Math.floor(b * n / 64);
    const hasta = Math.max(desde + 1, Math.floor((b + 1) * n / 64));
    let suma = 0;
    for (let i = desde; i < hasta && i < n; i++) suma += Math.abs(pcm.readInt16LE(i * 2));
    alturas[b] = suma / (hasta - desde);
  }
  const pico = Math.max.apply(null, alturas) || 1;
  return Buffer.from(alturas.map(function (a) { return Math.round(100 * a / pico); }));
}

module.exports = { codificar, descodificar, aWav, onda, paquetesDe, crc, HZ };
