/**
 * Los reflejos aprendidos (2026-12-18): lo que Mikel pide siempre igual y siempre acaba
 * igual, cumplido sin pasar por Claude. Los fijos están en `reflejos.js`, escritos a
 * mano; estos los descubre el repaso de la noche en sus llamadas
 * (`telefono/simulador/aprender.js`) y solo se encienden cuando él dice que sí a la
 * pregunta del móvil. Ver «Los reflejos que se aprenden» en `docs/REFLEJOS.md`.
 *
 * - **La lista la guarda el backend** (`GET /telefono/reflejos`, solo los activos) y se
 *   trae cada REFRESCO_MS sin hacer esperar a nadie: la primera frase tras arrancar usa
 *   lo que haya (nada) y pide la lista para la siguiente.
 * - **Casa la frase ENTERA**, limpia con el mismo `frase.limpiar` que usó el repaso al
 *   aprenderla. Nada de parecidos: un reflejo que salta cuando no toca es peor que uno
 *   que no salta (el mismo criterio que `reflejos.js`).
 * - **Dos clases.** `accion`: el backend hace la herramienta guardada, con sus
 *   argumentos exactos y la misma frontera que Claude (`POST /telefono/reflejo/<id>`).
 *   `lectura`: la llamada lee lo de siempre (`📖 LEER: <qué>`) sin esperar a que Claude
 *   lo pida.
 * - REFLEJOS_APRENDIDOS=0 lo apaga (y REFLEJOS=0, todos).
 */
'use strict';

const { limpiar } = require('./frase.cjs');
const { decirInterrumpible } = require('./turno-rapido');

const REFRESCO_MS = parseInt(process.env.REFLEJOS_REFRESCO_MS || '300000', 10);
const TIMEOUT_MS = 4000;

const estado = { frases: new Map(), ts: 0, pidiendo: null };

function activo() {
  return process.env.REFLEJOS_APRENDIDOS !== '0' && !!process.env.LECTURA_TOKEN;
}

function base() {
  return (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

function cabeceras() {
  return { 'Content-Type': 'application/json', 'X-Auth-Token': process.env.LECTURA_TOKEN || '' };
}

/** Pone la lista (la del backend o la de un test). Solo entran los que se pueden cumplir. */
function cargar(lista) {
  const frases = new Map();
  (Array.isArray(lista) ? lista : []).forEach(function (r) {
    if (!r || !r.id || (r.tipo !== 'accion' && r.tipo !== 'lectura')) return;
    if (r.tipo === 'lectura' && !/^[a-z]+$/.test(String(r.que || ''))) return;
    (r.frases || []).forEach(function (f) {
      const t = limpiar(f);
      if (t) frases.set(t, r);
    });
  });
  estado.frases = frases;
  estado.ts = Date.now();
  return frases.size;
}

/** Trae la lista del backend. Nunca lanza: si falla, se queda la que había. */
function refrescar(fetchImpl) {
  if (estado.pidiendo) return estado.pidiendo;
  estado.pidiendo = (fetchImpl || fetch)(base() + '/telefono/reflejos', {
    headers: cabeceras(), signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then(function (r) { return r.json(); })
    .then(function (d) { if (d && d.ok) cargar(d.reflejos); else estado.ts = Date.now(); })
    .catch(function () { estado.ts = Date.now(); })
    .then(function () { estado.pidiendo = null; });
  return estado.pidiendo;
}

/** El reflejo aprendido que es esta frase, o null. No espera a la red. */
function buscar(transcript) {
  if (!activo()) return null;
  if (Date.now() - estado.ts > REFRESCO_MS) refrescar();
  return estado.frases.get(limpiar(transcript)) || null;
}

async function cumplirAccion(reflejo, fetchImpl) {
  try {
    const r = await (fetchImpl || fetch)(base() + '/telefono/reflejo/' + encodeURIComponent(reflejo.id), {
      method: 'POST', headers: cabeceras(), body: '{}', signal: AbortSignal.timeout(10000),
    });
    const d = await r.json();
    if (d && d.ok) return { ok: true, frase: String(d.frase || 'Hecho, señor.') };
    return { ok: false, frase: 'No se ha podido, señor: ' + String((d && (d.motivo || d.error)) || 'el backend no contesta') + '.' };
  } catch (e) {
    return { ok: false, frase: 'No he podido hacerlo, señor: el backend no contesta.' };
  }
}

/**
 * Si lo dicho es un reflejo aprendido, lo cumple. null si no lo es (lo piensa Claude).
 * @param {Object} p - { endpoint, session, ttsService, voiceId, log, sigueActiva, fetchImpl }
 * @returns {Promise<null|{interrumpio: boolean, aviso: string}>}
 */
async function atender(transcript, p) {
  const reflejo = buscar(transcript);
  if (!reflejo) return null;
  const log = p.log || function () {};
  const t0 = Date.now();
  if (reflejo.tipo === 'lectura') {
    // Con require aquí: lectura.js es grande y solo hace falta si hay un reflejo de leer.
    const { leerSiLoPide } = require('./lectura');
    log('REFLEJO APRENDIDO ' + reflejo.id + ' → leer ' + reflejo.que);
    const r = await leerSiLoPide('📖 LEER: ' + reflejo.que, Object.assign({}, p));
    return {
      interrumpio: !!r.interrumpio,
      aviso: '[La llamada ha leído «' + reflejo.que + '» sin pasar por ti, porque él lo pide siempre así.] ' + (r.aviso || ''),
    };
  }
  const r = await cumplirAccion(reflejo, p.fetchImpl);
  log('REFLEJO APRENDIDO ' + reflejo.id + ' → ' + (r.ok ? 'hecho' : 'falló') + ' en ' + (Date.now() - t0) + ' ms: «' + r.frase + '»');
  let interrumpio = false;
  if (p.sigueActiva()) {
    const url = await p.ttsService.generateSpeech(r.frase, p.voiceId);
    interrumpio = await decirInterrumpible(p.endpoint, p.session, url, log);
  }
  const que = String(reflejo.resumen || reflejo.herramienta || 'lo de siempre');
  return {
    interrumpio: interrumpio,
    aviso: r.ok
      ? '[Mientras tanto, la llamada ha cumplido un reflejo aprendido (' + que + ') sin pasar por ti, y ya se lo ha dicho.] '
      : '[Un reflejo aprendido (' + que + ') ha fallado; ya se lo ha dicho: «' + r.frase + '».] ',
  };
}

module.exports = { atender, buscar, cargar, refrescar, _estado: estado };
