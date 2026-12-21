/**
 * Parche 59: descolgar sabiendo a qué llama. El backend (`GET /telefono/saludo`) mira dónde
 * está, la hora y sus costumbres; si lo tiene claro, el saludo es ya la respuesta («Señor,
 * quedan 12 plazas en el parking general de Deusto») o la pregunta («¿Abro la puerta del
 * garaje?», que espera su sí como cualquier otra).
 *
 * No retrasa nada: se espera SALUDO_ESPERA_MS (700); si no ha llegado, suena el saludo de
 * siempre y, si llega mientras suena, va detrás. Sin respuesta, la llamada es la de siempre.
 */
'use strict';

const ESPERA_MS = parseInt(process.env.SALUDO_ESPERA_MS || '700', 10);
const TOPE_MS = 4000;

function esperar(promesa, ms) {
  let reloj;
  return Promise.race([promesa, new Promise(function (r) { reloj = setTimeout(function () { r(null); }, ms); })])
    .then(function (x) { clearTimeout(reloj); return x; });
}

/** Nunca lanza: null si no hay nada que decir. */
async function pedir(callUuid, fetchImpl) {
  if (process.env.SALUDO === '0' || !process.env.CONFIRMAR_TOKEN) return null;
  const base = (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  try {
    const r = await (fetchImpl || fetch)(base + '/telefono/saludo?llamada=' + encodeURIComponent(callUuid), {
      headers: { Authorization: 'Bearer ' + process.env.CONFIRMAR_TOKEN }, signal: AbortSignal.timeout(TOPE_MS)
    });
    const d = r.ok ? await r.json() : null;
    return d && d.ok ? d : null;
  } catch (e) {
    return null;
  }
}

function tienePregunta(s) {
  return Boolean(s && s.confirmar && s.confirmar.id && s.confirmar.pregunta);
}

/**
 * Saluda. Devuelve { pendiente, aviso }: la pregunta que espera respuesta, o null, y lo que
 * Claude tiene que saber de lo que ya se ha dicho.
 *
 * @param {Object}   p
 * @param {Promise}  p.pedido    - lo de `pedir`
 * @param {string}   p.deSiempre - el saludo normal
 * @param {Function} p.decir     - async (texto) => void
 * @param {Function} [p.log]
 */
async function saludar(p) {
  let s = await esperar(p.pedido, p.esperaMs === undefined ? ESPERA_MS : p.esperaMs);
  if (!s || !s.frase) {
    await p.decir(p.deSiempre);
    if (s) return { pendiente: null, aviso: '' };      // contestó, y no había nada
    s = await esperar(p.pedido, 0);
    if (!s || !s.frase) return { pendiente: null, aviso: '' };
  }
  if (p.log) p.log('SALUDO: ' + s.motivo);
  const pregunta = tienePregunta(s) ? s.confirmar.pregunta : '';
  const dicho = s.frase + (pregunta ? ' ' + pregunta : '');
  await p.decir(dicho);
  return {
    // `deSaludo`: si contesta otra cosa no hay que insistirle, venía a otra cosa.
    pendiente: pregunta ? { id: s.confirmar.id, frase: s.confirmar.frase, pregunta: pregunta,
                            gracia: true, deSaludo: true } : null,
    aviso: '[Al descolgar, antes de que hablara, ya le has dicho: «' + dicho + '». No lo repitas; si pide ' +
           'otra cosa, atiende a eso.] '
  };
}

module.exports = { pedir, saludar, esperar };
