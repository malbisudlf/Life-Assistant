/**
 * Parche 59: el audio de lo que dice Mikel, para entrenar un oído con su voz (2026-12-21,
 * pedido por él). Ver «El oído con su voz» en docs/LLAMADAS_PLUS.md.
 *
 * - Solo sus turnos: lo que le dice a Jarvis. Nunca lo oído dormido sin nombrarle, ni lo
 *   que dice otra persona en una llamada a terceros o a tres.
 * - A `CORPUS_DIR` (/corpus, montada en caja), un WAV y un JSON con lo que se entendió. Un
 *   temporizador de caja los lleva a jacobo cada noche y los borra de aquí.
 * - Los ficheros van legibles porque el contenedor es root y quien los recoge no; lo que los
 *   guarda es la carpeta, que en caja es 700 de su dueño.
 * - Sin la carpeta montada, o con CORPUS=0, no guarda nada. Fuera del camino de la
 *   respuesta: si falla, la llamada ni se entera.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { aWav } = require('./ogg-opus');

const MAX_BYTES = 32000 * 60;      // un minuto por frase

function dir() { return process.env.CORPUS_DIR || '/corpus'; }

function activo() {
  if (process.env.CORPUS === '0') return false;
  try { return fs.statSync(dir()).isDirectory(); } catch (e) { return false; }
}

/** Guarda una frase. Devuelve una promesa con la ruta o null; no lanza nunca. */
function guardar(audio, texto, p) {
  const o = p || {};
  if (!audio || audio.length < 3200 || !activo()) return Promise.resolve(null);
  return new Promise(function (resolve) {
    setImmediate(async function () {
      try {
        const ahora = new Date();
        const nombre = ahora.toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
        const ruta = path.join(dir(), nombre);
        await fs.promises.writeFile(ruta + '.wav.tmp', aWav(audio.subarray(0, MAX_BYTES), 16000), { mode: 0o644 });
        await fs.promises.writeFile(ruta + '.json', JSON.stringify({
          texto: String(texto || ''), fecha: ahora.toISOString(), tipo: o.tipo || 'turno',
          // En las leídas, `texto` es lo que tenía que decir y `oido`, lo que se le entendió.
          ...(o.oido === undefined ? {} : { oido: String(o.oido) }),
          llamada: String(o.llamada || '').slice(0, 64), segundos: Math.round(audio.length / 320) / 100
        }), { mode: 0o644 });
        // El WAV, el último y de golpe: quien los recoge solo mira los .wav acabados.
        await fs.promises.rename(ruta + '.wav.tmp', ruta + '.wav');
        resolve(ruta + '.wav');
      } catch (e) {
        console.warn('[CORPUS] No se pudo guardar (' + e.message + ')');
        resolve(null);
      }
    });
  });
}

module.exports = { guardar, activo };
