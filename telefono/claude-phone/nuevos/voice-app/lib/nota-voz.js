/**
 * Parche 59: audios de WhatsApp de verdad, en los dos sentidos.
 *
 *   🎙️ GRABAR: <id>   → la llamada le graba y, con su sí, manda SU voz (no una transcripción:
 *                        da igual que el oído no le entienda).
 *   🔊 AUDIO: <id>    → le pone el audio original que le mandaron.
 *
 * Claude solo elige a quién o cuál; el audio va y viene entre esto y el backend con
 * CONFIRMAR_TOKEN, que Claude no tiene. El sí lo decide la lista cerrada de siempre
 * (`siONo`). Nada se guarda: vive en memoria mientras dura (el que se escucha pasa por la
 * caché de FreeSWITCH, en la misma máquina).
 */
'use strict';

const crypto = require('crypto');
const { decirInterrumpible } = require('./turno-rapido');
const { siONo } = require('./confirmacion');
const { transcribirFrase, OPCIONES } = require('./anticipo');
const opus = require('./ogg-opus');

const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const MARCA_GRABAR = new RegExp('GRABAR:\\s*' + UUID, 'i');
const MARCA_OIR = new RegExp('AUDIO:\\s*' + UUID, 'i');
const SILENCIO_MS = 2500;            // una pausa para pensar no acaba el audio
const EMPEZAR_MS = 12000;
const VIDA_MS = 10 * 60000;
const PREGUNTAS_MAX = 5;

const REPITE = /\b(repit\w*|repet\w*|otra vez|de nuevo|graba\w*|desde el principio|me he liado|me he equivocado)\b/;
const OIRLO = /\b(ponlo|ponmelo|escuchar\w*|escucho|oirlo|oigo|reproduc\w*|como ha quedado)\b/;

function plano(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 'si', 'no', 'repite', 'oir' o null. */
function decision(texto) {
  const t = plano(texto);
  if (REPITE.test(t)) return 'repite';
  if (OIRLO.test(t)) return 'oir';
  return siONo(texto, 'lo mando el audio');
}

// ── Lo que FreeSWITCH pide por http, en memoria ──────────────────────────────
const servidos = new Map();

function publicar(wav) {
  const ahora = Date.now();
  for (const [k, v] of servidos) if (v.caduca < ahora) servidos.delete(k);
  const id = crypto.randomBytes(12).toString('hex');
  servidos.set(id, { wav: wav, caduca: ahora + VIDA_MS });
  return 'http://127.0.0.1:' + (process.env.HTTP_PORT || 3000) + '/nota-voz/' + id + '.wav';
}

/** GET /nota-voz/:id — lo monta index.js antes del 404. */
function servir(req, res) {
  const v = servidos.get(String(req.params.id || '').replace(/\.wav$/, ''));
  if (!v) return res.status(404).end();
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'no-store');
  res.end(v.wav);
}

function base() {
  return (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}
function cabeceras(mas) {
  return Object.assign({ Authorization: 'Bearer ' + (process.env.CONFIRMAR_TOKEN || '') }, mas || {});
}

/** El silencio del final fuera, menos un poco: es lo que se esperó para darlo por acabado. */
function recortar(audio, sobraMs) {
  const quitar = Math.max(0, sobraMs - 300) * 32;
  return audio.subarray(0, Math.max(6400, audio.length - quitar));
}

async function grabar(c, maxSeg) {
  const s = c.session;
  const soltar = s.modoLargo({ silencioMs: SILENCIO_MS, maxMs: maxSeg * 1000 });
  try {
    if (c.pitido) await c.endpoint.play(c.pitido).catch(function () {});
    s.setCaptureEnabled(true);
    const u = await s.waitForUtterance({ timeoutMs: EMPEZAR_MS + maxSeg * 1000 });
    return recortar(u.audio, u.reason === 'end_silence' ? SILENCIO_MS : 0);
  } catch (e) {
    return null;
  } finally {
    soltar();
    s.setCaptureEnabled(false);
  }
}

async function oirRespuesta(c) {
  const s = c.session;
  if (s.esperarRespuestaCorta) s.esperarRespuestaCorta();
  s.setCaptureEnabled(true);
  let u;
  try { u = await s.waitForUtterance({ timeoutMs: 15000 }); } catch (e) { return { como: null, callado: true }; }
  finally { s.setCaptureEnabled(false); }
  const texto = await transcribirFrase(c.whisperClient, u, c.log).catch(function () { return ''; });
  let como = decision(texto);
  if (!como && typeof c.whisperClient.reoir === 'function') {
    como = decision(await c.whisperClient.reoir(u.audio, OPCIONES).catch(function () { return ''; }));
  }
  return { como: como, callado: false };
}

async function mandar(id, audio, c) {
  const ogg = opus.codificar(audio);
  const segundos = Math.max(1, Math.round(audio.length / 32000));
  const r = await (c.fetch || fetch)(base() + '/telefono/nota-voz?id=' + id + '&segundos=' + segundos, {
    method: 'POST', body: ogg, signal: AbortSignal.timeout(30000),
    headers: cabeceras({ 'Content-Type': 'audio/ogg', 'X-Onda': opus.onda(audio).toString('base64') })
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

const NADA = { interrumpio: false, aviso: '' };

async function hacerGrabacion(id, c) {
  const log = c.log || function () {};
  const sigue = c.sigueActiva || function () { return true; };
  const decir = async function (t) {
    if (sigue()) await c.endpoint.play(await c.ttsService.generateSpeech(t, c.voiceId));
  };
  let d = null;
  try {
    const r = await (c.fetch || fetch)(base() + '/telefono/nota-voz?id=' + id,
      { headers: cabeceras(), signal: AbortSignal.timeout(6000) });
    d = r.ok ? await r.json() : null;
  } catch (e) { log('NOTA-VOZ: el backend no contesta (' + e.message + ')'); }
  if (!d || !d.ok) {
    await decir('No he podido preparar el audio, señor.');
    return { interrumpio: false, aviso: '[El audio de WhatsApp no se ha podido preparar; ya se lo has dicho.] ' };
  }
  let audio = null;
  let como = 'repite';
  for (let i = 0; i < PREGUNTAS_MAX && sigue(); i++) {
    if (como === 'repite') {
      await decir(i ? 'Otra vez, tras la señal.' : 'Audio ' + d.a + ', tras la señal.');
      audio = await grabar(c, d.max_seg || 180);
      if (!sigue()) break;
      if (!audio) {
        await decir('No he oído nada, señor. Lo dejo.');
        return { interrumpio: false, aviso: '[Ibas a grabarle un audio ' + d.a + ' y no ha dicho nada: no se ha mandado.] ' };
      }
      log('NOTA-VOZ: grabados ' + (audio.length / 32000).toFixed(1) + ' s');
      await decir('¿Lo mando?');
    } else if (como === 'oir') {
      if (sigue()) await c.endpoint.play(publicar(opus.aWav(audio)));
      await decir('¿Lo mando?');
    } else {
      await decir('¿Lo mando, señor? Sí, no, o repetir.');
    }
    const r = await oirRespuesta(c);
    como = r.como;
    if (como === 'si') {
      let frase = 'No ha salido, señor.';
      let bien = false;
      try { const m = await mandar(id, audio, c); frase = m.frase || frase; bien = Boolean(m.ok); }
      catch (e) { log('NOTA-VOZ: no salió (' + e.message + ')'); }
      log('NOTA-VOZ: ' + (bien ? 'enviada' : 'sin enviar'));
      await decir(frase);
      return { interrumpio: false, aviso: '[Le has grabado un audio ' + d.a + ' y ' +
        (bien ? 'se ha mandado' : 'NO se ha podido mandar') + '; ya se lo has dicho.] ' };
    }
    if (como === 'no') {
      await decir('De acuerdo, no lo mando.');
      return { interrumpio: false, aviso: '[Le has grabado un audio ' + d.a + ' y ha dicho que no se mande.] ' };
    }
  }
  if (sigue()) await decir('No lo mando, señor. Si lo quiere, pídamelo otra vez.');
  return { interrumpio: false, aviso: '[Le has grabado un audio ' + d.a + ' y no ha quedado claro si mandarlo: NO se ha mandado.] ' };
}

async function ponerAudio(id, c) {
  const log = c.log || function () {};
  let wav;
  try {
    const r = await (c.fetch || fetch)(base() + '/telefono/nota-voz/oir?id=' + id,
      { headers: cabeceras(), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    wav = opus.aWav(opus.descodificar(Buffer.from(await r.arrayBuffer())));
  } catch (e) {
    log('NOTA-VOZ: no se pudo poner (' + e.message + ')');
    await c.endpoint.play(await c.ttsService.generateSpeech('No he podido traer ese audio, señor.', c.voiceId));
    return { interrumpio: false, aviso: '[El audio no se ha podido poner; ya se lo has dicho.] ' };
  }
  log('NOTA-VOZ: pongo uno de ' + ((wav.length - 44) / 32000).toFixed(0) + ' s');
  const interrumpio = await decirInterrumpible(c.endpoint, c.session, publicar(wav), log);
  return { interrumpio: interrumpio, aviso: '[Le has puesto el audio' + (interrumpio ? ' y te ha cortado antes del final' : ' entero') +
    '. Tú no sabes qué decía: si te pregunta, whatsapp_leer.] ' };
}

/** Si la respuesta de Claude pide grabar o poner un audio, lo hace. */
async function siLoPide(respuesta, c) {
  const t = String(respuesta || '');
  const g = MARCA_GRABAR.exec(t);
  const o = g ? null : MARCA_OIR.exec(t);
  if ((!g && !o) || (c.sigueActiva && !c.sigueActiva())) return NADA;
  if (!process.env.CONFIRMAR_TOKEN || typeof c.session.modoLargo !== 'function') return NADA;
  return g ? hacerGrabacion(g[1].toLowerCase(), c) : ponerAudio(o[1].toLowerCase(), c);
}

module.exports = { siLoPide, decision, servir, publicar, recortar };
