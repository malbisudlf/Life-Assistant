/**
 * Parche 55: el oído rápido de jacobo (servicio `veloz`, puerto 8775, por CPU).
 *
 * En la pausa de una frase le manda lo dicho y recibe, a la vez, el texto (Parakeet TDT
 * 0.6B v3, ~0,45 s, WER 3,7 % frente al 3,5 % de turbo en el banco del oído) y la
 * probabilidad de que la frase haya acabado (Smart Turn v3.2, por el audio). Hasta aquí
 * el texto de verdad lo daba turbo DESPUÉS de small (parche 51): llegaba ~1,27 s tras
 * cerrar la frase. Con esto llega con el cierre. Ver «El parche 55» en telefono/PARCHES.md.
 *
 * - VELOZ_URL (http://<jacobo>:8775) y la llave del oído (OIDO_TOKEN). VELOZ=0 lo apaga.
 * - Se sondea `/salud` cada VELOZ_SONDEO_MS: si está caído se sabe antes de necesitarlo, y
 *   la voice-app sigue por el camino de siempre (small + turbo, u OpenAI) sin esperar.
 * - Si una petición falla o tarda más de VELOZ_TIMEOUT_MS, lo mismo, y se aparta
 *   VELOZ_PAUSA_MS hasta que el sondeo diga que ha vuelto.
 */
'use strict';

const TIMEOUT_MS = parseInt(process.env.VELOZ_TIMEOUT_MS || '1500', 10);
const SONDEO_MS = parseInt(process.env.VELOZ_SONDEO_MS || '8000', 10);
const PAUSA_MS = parseInt(process.env.VELOZ_PAUSA_MS || '30000', 10);

let caidoHasta = 0;
let sano = null;          // null: aún no se sabe; se le da una oportunidad

function configurado() {
  return !!(process.env.VELOZ_URL && process.env.OIDO_TOKEN) && process.env.VELOZ !== '0';
}

function base() {
  return process.env.VELOZ_URL.replace(/\/+$/, '');
}

function disponible() {
  return configurado() && sano !== false && Date.now() >= caidoHasta;
}

async function sondear() {
  if (!configurado()) return;
  try {
    const r = await fetch(base() + '/salud', {
      headers: { 'X-Auth-Token': process.env.OIDO_TOKEN }, signal: AbortSignal.timeout(3000)
    });
    sano = r.ok;
    if (r.ok) caidoHasta = 0;
  } catch {
    sano = false;
  }
}
const reloj = setInterval(sondear, SONDEO_MS);
if (reloj.unref) reloj.unref();
sondear();

/**
 * @param {Buffer} pcm - PCM s16le mono
 * @param {number} [hz=16000]
 * @returns {Promise<{texto: string, fin: number|null, ms: number}>}
 */
async function pausa(pcm, hz) {
  if (!disponible()) throw new Error('veloz no disponible');
  const t0 = Date.now();
  try {
    const r = await fetch(base() + '/pausa', {
      method: 'POST',
      headers: { 'X-Auth-Token': process.env.OIDO_TOKEN, 'X-Hz': String(hz || 16000),
                 'Content-Type': 'application/octet-stream' },
      body: pcm,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const fin = typeof d.fin === 'number' && isFinite(d.fin) ? d.fin : null;
    return { texto: String(d.texto || '').trim(), fin: fin, ms: Date.now() - t0 };
  } catch (e) {
    caidoHasta = Date.now() + PAUSA_MS;
    const motivo = e.name === 'TimeoutError' ? 'sin respuesta en ' + TIMEOUT_MS + ' ms' : (e.cause && e.cause.code) || e.message;
    console.warn('[VELOZ] falla (' + motivo + '): el camino de siempre durante ' + Math.round(PAUSA_MS / 1000) + ' s');
    throw e;
  }
}

// Solo para los tests.
function _reiniciar() { caidoHasta = 0; sano = null; }

module.exports = { pausa, disponible, configurado, _reiniciar };
