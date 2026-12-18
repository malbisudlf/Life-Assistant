/**
 * Cómo suena Mikel (2026-12-18): el tono, el ritmo y las pausas de cada frase que le dice
 * a Jarvis, medidos aquí mismo y sin modelo, para que el backend sepa cuándo viene
 * cansado o tenso (`backend/animo.py`, «LE NOTA EL DÍA» en `backend/main.py`).
 *
 * - **Solo sus turnos.** `anticipo.transcribirFrase` apunta el audio de cada frase con su
 *   texto en un cajón de memoria (`apuntar`); solo sale de ahí la que llega a
 *   `reflejos.atender` (`alTurno`), que es la puerta por la que pasan sus turnos y nunca
 *   lo que dice un tercero en una llamada por él. Lo que no se reclama caduca a los
 *   CAJON_MS y no se manda a ningún sitio.
 * - **Sale un puñado de números, nunca el audio.** Duración, cuánto es habla, tono medio
 *   (F0) y cuánto varía, volumen, pausas y sílabas por segundo. El texto no viaja.
 * - **Fuera del camino de la respuesta.** Se calcula con `setImmediate` cuando el turno ya
 *   ha arrancado, y son ~20-40 ms de CPU por frase; si falla, no pasa nada.
 * - El tono es por autocorrelación a 8 kHz (el teléfono no da más), 50-400 Hz. El volumen
 *   se apunta pero no se usa para juzgar: depende de si llama del coche o del altavoz.
 * - PROSODIA=0 lo apaga.
 *
 * `rasgos()` es pura, para probarla con audio sintético (test/prosodia.test.js).
 */
'use strict';

const CAJON_MS = 120000;
const CAJON_MAX = 16;
const MAX_SEGUNDOS = 20;
const FS = 8000;            // se trabaja a 8 kHz: el teléfono no trae nada por encima
const VENTANA = 256;        // 32 ms
const SALTO = 160;          // 20 ms
const LAG_MIN = Math.floor(FS / 400);
const LAG_MAX = Math.ceil(FS / 50);
const SONORA_MIN = 0.5;
const SUELO_DB = -55;       // dBFS: por debajo, nadie está hablando     // autocorrelación normalizada a partir de la que hay tono

function activo() {
  return process.env.PROSODIA !== '0';
}

/** Del PCM de 16 bits (LE) a muestras en coma flotante a 8 kHz. */
function a8k(pcm, frecuencia) {
  const n = Math.floor(pcm.length / 2);
  const paso = Math.max(1, Math.round((frecuencia || 16000) / FS));
  const tope = Math.min(n, (frecuencia || 16000) * MAX_SEGUNDOS);
  const fuera = new Float32Array(Math.floor(tope / paso));
  for (let i = 0; i < fuera.length; i++) {
    let s = 0;
    for (let k = 0; k < paso; k++) s += pcm.readInt16LE((i * paso + k) * 2);
    fuera[i] = s / paso / 32768;
  }
  return fuera;
}

function percentil(ordenados, p) {
  if (!ordenados.length) return NaN;
  const i = Math.min(ordenados.length - 1, Math.max(0, Math.round(p * (ordenados.length - 1))));
  return ordenados[i];
}

/** Sílabas aproximadas del español: grupos de vocales. Basta para comparar días. */
function silabas(texto) {
  const t = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const grupos = t.match(/[aeiouy]+/g);
  return grupos ? grupos.length : 0;
}

/** El tono de una ventana, o 0 si no lo hay. */
function tonoDe(x, desde) {
  let energia = 0;
  for (let i = 0; i < VENTANA; i++) energia += x[desde + i] * x[desde + i];
  if (energia <= 0) return 0;
  let mejor = 0;
  let lagMejor = 0;
  for (let lag = LAG_MIN; lag <= LAG_MAX && lag < VENTANA; lag++) {
    let r = 0;
    let e2 = 0;
    for (let i = 0; i + lag < VENTANA; i++) {
      r += x[desde + i] * x[desde + i + lag];
      e2 += x[desde + i + lag] * x[desde + i + lag];
    }
    const norm = r / Math.sqrt(energia * e2 || 1);
    if (norm > mejor) { mejor = norm; lagMejor = lag; }
  }
  return mejor >= SONORA_MIN && lagMejor ? FS / lagMejor : 0;
}

/**
 * Los rasgos de una frase. null si es demasiado corta o no hay voz para medir.
 * @param {Buffer} pcm - PCM de 16 bits LE, mono
 * @param {number} frecuencia - de muestreo (16000 en la voice-app)
 * @param {string} texto - lo transcrito, solo para contar sílabas
 */
function rasgos(pcm, frecuencia, texto) {
  if (!pcm || pcm.length < 3200) return null;
  const x = a8k(pcm, frecuencia);
  const ventanas = [];
  for (let d = 0; d + VENTANA <= x.length; d += SALTO) {
    let e = 0;
    for (let i = 0; i < VENTANA; i++) e += x[d + i] * x[d + i];
    ventanas.push({ d: d, db: 10 * Math.log10(e / VENTANA + 1e-10) });
  }
  if (ventanas.length < 10) return null;
  const dbs = ventanas.map(function (v) { return v.db; }).sort(function (a, b) { return a - b; });
  // Habla: por encima del suelo de ruido (hasta 9 dB sobre él, menos si casi no hay
  // silencio en la frase), a menos de 30 dB del pico y nunca por debajo de SUELO_DB.
  const suelo = percentil(dbs, 0.1);
  const pico = percentil(dbs, 0.95);
  if (pico < SUELO_DB) return null;
  const umbral = Math.max(SUELO_DB, pico - 30, suelo + Math.min(9, (pico - suelo) / 2));
  const habla = ventanas.map(function (v) { return v.db >= umbral; });
  const primero = habla.indexOf(true);
  const ultimo = habla.lastIndexOf(true);
  const nHabla = habla.filter(Boolean).length;
  const segHabla = nHabla * SALTO / FS;
  if (segHabla < 1) return null;

  const tonos = [];
  const dbHabla = [];
  ventanas.forEach(function (v, i) {
    if (!habla[i]) return;
    dbHabla.push(v.db);
    const f = tonoDe(x, v.d);
    if (f) tonos.push(f);
  });
  if (tonos.length < 20) return null;
  tonos.sort(function (a, b) { return a - b; });
  dbHabla.sort(function (a, b) { return a - b; });
  const p25 = percentil(tonos, 0.25);
  const p75 = percentil(tonos, 0.75);
  const tramo = ultimo - primero + 1;
  const sil = silabas(texto);
  const r = function (n, d) { const m = Math.pow(10, d); return Math.round(n * m) / m; };
  return {
    segundos: r(x.length / FS, 2),
    habla: r(segHabla, 2),
    sonora: r(tonos.length / nHabla, 3),
    tono: r(percentil(tonos, 0.5), 1),                       // Hz
    tono_var: r(12 * Math.log2(p75 / p25), 2),              // semitonos (IQR)
    volumen: r(percentil(dbHabla, 0.5), 1),                 // dBFS, solo se apunta
    pausas: r(tramo > 0 ? 1 - nHabla / tramo : 0, 3),        // silencio dentro de la frase
    silabas: sil,
    ritmo: sil ? r(sil / segHabla, 2) : null,               // sílabas por segundo de habla
  };
}

// ── El cajón: de transcribirFrase a reflejos.atender ─────────────────────────

const cajon = new Map();

function limpiarCajon(ahora) {
  for (const [k, v] of cajon) {
    if (ahora - v.t > CAJON_MS) cajon.delete(k);
  }
  while (cajon.size > CAJON_MAX) cajon.delete(cajon.keys().next().value);
}

/** Lo llama transcribirFrase con cada frase transcrita. Solo guarda; no calcula ni manda. */
function apuntar(audio, frecuencia, texto) {
  if (!activo() || !audio || !texto) return;
  const ahora = Date.now();
  cajon.set(String(texto).trim(), { audio: audio, frecuencia: frecuencia || 16000, t: ahora });
  limpiarCajon(ahora);
}

async function mandar(cuerpo, fetchImpl) {
  const base = (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  await (fetchImpl || fetch)(base + '/telefono/voz-rasgos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Auth-Token': process.env.LECTURA_TOKEN || '' },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(8000),
  });
}

/**
 * Un turno suyo de verdad: si su audio está en el cajón, se mide y se manda, después.
 * Nunca lanza ni hace esperar. Devuelve la promesa para los tests.
 */
function alTurno(transcript, llamada, p) {
  p = p || {};
  if (!activo()) return Promise.resolve(null);
  const clave = String(transcript || '').trim();
  const visto = cajon.get(clave);
  if (!visto) return Promise.resolve(null);
  cajon.delete(clave);
  return new Promise(function (resolve) {
    setImmediate(function () {
      let r = null;
      try { r = rasgos(visto.audio, visto.frecuencia, clave); } catch (e) { r = null; }
      if (!r) return resolve(null);
      mandar({ llamada: String(llamada || '').slice(0, 64), rasgos: r }, p.fetchImpl)
        .catch(function () {})
        .then(function () { resolve(r); });
    });
  });
}

module.exports = { rasgos, silabas, apuntar, alTurno, _cajon: cajon };
