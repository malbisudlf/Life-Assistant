/**
 * Parche 59: «Jarvis, entrena el oído». Jarvis dice una frase y Mikel la repite: queda su voz
 * con el texto exacto, que es lo que hace falta para afinar el oído (ver corpus.js). Con lo
 * que habla normalmente salen ~10 minutos de audio al mes; así, eso son dos sesiones.
 *
 * Las frases las da el backend (`GET /telefono/frases-oido`): órdenes de las suyas con los
 * nombres de su gente y sus sitios, que es donde el oído falla. «Para» o «ya está» lo acaba.
 */
'use strict';

const { transcribirFrase } = require('./anticipo');
const corpus = require('./corpus');

const ORDEN = /^(?:(?:oye|vale|venga|jarvis|vamos a|quiero)\s)*(?:entren(?:a|ar|emos|ame|arte)(?:te)?(?: a)?(?: el| mi| tu)? oido|entrenamiento (?:del|de) oido)(?:\s(?:jarvis|por favor|porfa|un rato))*$/;
const PARA = /^(?:para|parala|basta|ya esta|ya vale|dejalo|vale ya|cancela|eso es todo|para jarvis)$/;
const SALTA = /^(?:siguiente|otra|pasa|salta|sal[tl]ala)$/;

function plano(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Qué parte de las palabras de la frase se han oído: para saber si ha dicho otra cosa. */
function parecido(frase, oido) {
  const a = plano(frase).split(' ').filter(Boolean);
  const b = plano(oido).split(' ').filter(Boolean);
  if (!a.length || !b.length) return 0;
  return a.filter(function (p) { return b.includes(p); }).length / a.length;
}

function pide(texto) {
  return process.env.CORPUS !== '0' && ORDEN.test(plano(texto));
}

async function traerFrases(c) {
  const base = (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const r = await (c.fetch || fetch)(base + '/telefono/frases-oido?n=30', {
    headers: { Authorization: 'Bearer ' + (process.env.LECTURA_TOKEN || '') }, signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return ((await r.json()).frases || []).filter(function (f) { return typeof f === 'string' && f; });
}

/** Devuelve true si era esto (y ya está hecho). */
async function atender(transcript, c) {
  if (!pide(transcript)) return false;
  const log = c.log || function () {};
  const sigue = c.sigueActiva || function () { return true; };
  const decir = async function (t) {
    if (sigue()) await c.endpoint.play(await c.ttsService.generateSpeech(t, c.voiceId));
  };
  if (!corpus.activo()) { await decir('No tengo dónde guardar su voz, señor. Falta la carpeta en caja.'); return true; }
  let frases;
  try { frases = await traerFrases(c); } catch (e) { log('ENTRENO: sin frases (' + e.message + ')'); frases = []; }
  if (!frases.length) { await decir('No he podido preparar las frases, señor.'); return true; }
  await decir('Repita lo que yo diga, señor. Diga «para» cuando se canse.');
  let hechas = 0;
  let callado = 0;
  for (const frase of frases) {
    let buena = false;
    for (let intento = 0; intento < 2 && !buena && sigue(); intento++) {
      await decir(frase);
      if (c.pitido && sigue()) await c.endpoint.play(c.pitido).catch(function () {});
      c.session.setCaptureEnabled(true);
      let u = null;
      try { u = await c.session.waitForUtterance({ timeoutMs: 9000 }); } catch (e) { /* no ha dicho nada */ }
      c.session.setCaptureEnabled(false);
      if (!u) { if (++callado >= 2) break; continue; }
      callado = 0;
      const oido = await transcribirFrase(c.whisperClient, u, log).catch(function () { return ''; });
      if (PARA.test(plano(oido))) { frases.length = 0; break; }
      if (SALTA.test(plano(oido))) break;
      // El umbral es bajo a propósito: lo que el oído entiende mal es justo lo que interesa.
      if (parecido(frase, oido) >= 0.3 || intento === 1) {
        await corpus.guardar(u.audio, frase, { llamada: c.callUuid, tipo: 'leida', oido: oido });
        buena = true;
        hechas++;
      }
    }
    if (!sigue() || callado >= 2 || !frases.length) break;
    if (hechas && hechas % 10 === 0 && buena) await decir('Van ' + hechas + '.');
  }
  log('ENTRENO: ' + hechas + ' frases');
  await decir(hechas ? 'Guardadas ' + hechas + ', señor. Gracias.' : 'Lo dejamos para otro rato, señor.');
  return true;
}

module.exports = { atender, pide, parecido };
