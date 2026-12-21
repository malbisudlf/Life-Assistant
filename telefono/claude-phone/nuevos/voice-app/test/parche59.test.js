/**
 * Parche 59 (2026-12-21): la llamada, a más. Dictado con un solo sí, audios de WhatsApp de
 * verdad, el saludo que adivina, los trabajos aparte, los tonos y el corpus.
 *
 * Lo de los bucles va de punta a punta con la sesión de audio de verdad (audio-fork.js) y PCM
 * sintético, en los DOS bucles (el entrante y el saliente): son dos copias, y lo que se
 * engancha en uno se olvida en el otro. `node --test test/parche59.test.js`, sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

const requireDeVerdad = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === 'ws') return { Server: function () {} };
  return requireDeVerdad.apply(this, arguments);
};
for (const nivel of ['log', 'warn', 'error']) console[nivel] = function () {};
process.env.CONFIRMAR_TOKEN = 'confirmar';
process.env.LECTURA_TOKEN = 'lectura';
process.env.PROSODIA = '0';
process.env.ESPERA_FRASE_MS = '60000';
process.env.DICTADO_SILENCIO_MS = '400';
process.env.CORPUS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-'));

const opus = require('../lib/ogg-opus');
const tonos = require('../lib/tonos');
const dictado = require('../lib/dictado');
const notaVoz = require('../lib/nota-voz');
const saludo = require('../lib/saludo');
const corpus = require('../lib/corpus');
const entrenoOido = require('../lib/entreno-oido');
const { Trabajos, FRASE_FONDO } = require('../lib/trabajos');
const { AudioForkSession } = require('../lib/audio-fork');
const { resolverConfirmacion } = require('../lib/confirmacion');
const { handleInvite } = require('../lib/sip-handler');
const { runConversationLoop } = require('../lib/conversation-loop');

const espera = (ms) => new Promise((r) => setTimeout(r, ms || 0));
const ID = '0b6f7a52-2f5c-4b7e-9a51-6c2d1e0f9a11';

function pcm(ms, amplitud) {
  const n = ms * 16;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(amplitud * Math.sin(2 * Math.PI * 220 * i / 16000)), i * 2);
  return b;
}

/** Una sesión de audio real con un micro de mentira: `hablar` mete voz y su silencio. */
function microfono() {
  const ws = new EventEmitter();
  const s = new AudioForkSession({ ws, callUuid: 'll-1' });
  const meter = (b) => { for (let i = 0; i < b.length; i += 640) ws.emit('message', b.subarray(i, i + 640)); };
  meter(pcm(400, 20));
  return { s, ws, hablar: (ms, silencio) => { meter(pcm(ms || 700, 9000)); meter(pcm(silencio === undefined ? 1300 : silencio, 20)); } };
}

// ── Opus ─────────────────────────────────────────────────────────────────────

test('59, opus: ida y vuelta, con su duración y su onda', function () {
  const voz = pcm(1530, 8000);
  const ogg = opus.codificar(voz);
  assert.strictEqual(ogg.toString('latin1', 0, 4), 'OggS');
  assert.ok(ogg.length < voz.length / 5);
  const vuelta = opus.descodificar(ogg);
  assert.ok(Math.abs(vuelta.length - voz.length) < 1600, 'dura lo mismo (±50 ms)');
  let e = 0;
  for (let i = 8000; i < 24000; i += 2) e += Math.abs(vuelta.readInt16LE(i));
  assert.ok(e / 8000 > 3000, 'y suena');
  const o = opus.onda(voz);
  assert.strictEqual(o.length, 64);
  assert.ok(Math.max(...o) === 100);
});

test('59, opus: el CRC de cada página cuadra y un paquete largo cabe', function () {
  const ogg = opus.codificar(pcm(2500, 8000));
  let i = 0;
  let paginas = 0;
  while (i < ogg.length) {
    const n = ogg[i + 26];
    let largo = 27 + n;
    for (let k = 0; k < n; k++) largo += ogg[i + 27 + k];
    const p = Buffer.from(ogg.subarray(i, i + largo));
    const crc = p.readUInt32LE(22);
    p.writeUInt32LE(0, 22);
    assert.strictEqual(opus.crc(p), crc);
    i += largo; paginas++;
  }
  assert.strictEqual(paginas, 5);
  assert.throws(() => opus.descodificar(Buffer.from('no soy un ogg, de verdad que no lo soy')));
  assert.throws(() => opus.codificar(Buffer.alloc(10)));
});

// ── Tonos ────────────────────────────────────────────────────────────────────

test('59, tonos: se pegan, se separan y uno inventado no existe', function () {
  const r = '🗣️ VOICE_RESPONSE: Buenas noches.\n🎭 TONO: Irónico';
  assert.strictEqual(tonos.conTono(() => 'Buenas noches.')(r), '⟦ironico⟧Buenas noches.');
  assert.deepStrictEqual(tonos.separar('⟦susurro⟧Hola'), { tono: 'susurro', texto: 'Hola' });
  assert.deepStrictEqual(tonos.separar('Hola'), { tono: null, texto: 'Hola' });
  assert.strictEqual(tonos.marcar('Hola', 'furioso'), 'Hola');
  assert.strictEqual(tonos.marcar('', 'susurro'), '');
});

test('59, tonos: una llamada en voz baja, salvo lo que ya trae el suyo', async function () {
  const dicho = [];
  let tono = null;
  const t = tonos.ttsConTono({ generateSpeech: async (x) => { dicho.push(x); return x; }, otra: 1 }, () => tono);
  await t.generateSpeech('uno');
  tono = 'susurro';
  await t.generateSpeech('dos');
  await t.generateSpeech('⟦urgente⟧tres');
  assert.deepStrictEqual(dicho, ['uno', '⟦susurro⟧dos', '⟦urgente⟧tres']);
  assert.strictEqual(t.otra, 1);
});

// ── Dictado: qué lo empieza y qué lo acaba ───────────────────────────────────

test('59, dictado: lo que lo empieza', function () {
  for (const f of ['Toma nota.', 'Tome nota, por favor.', 'Jarvis, toma nota de todo', 'Oye, ve apuntando',
    'Te voy a dictar unas cosas', 'Apunta varias cosas', 'modo dictado']) {
    assert.deepStrictEqual(dictado.pideDictado(f), { resto: '' }, f);
  }
  assert.deepStrictEqual(dictado.pideDictado('Toma nota: mañana dentista a las diez.'),
    { resto: 'mañana dentista a las diez.' });
  for (const f of ['Toma nota de que mañana tengo dentista', 'Apunta que mañana voy al médico', 'Apunta eso',
    'Mándale una nota a Ane', '¿Qué notas tengo?', '']) {
    assert.strictEqual(dictado.pideDictado(f), null, f);
  }
});

test('59, dictado: lo que lo acaba', function () {
  assert.deepStrictEqual(dictado.leerTrozo('Y ponme una alarma a las siete, y ya está.'),
    { texto: 'Y ponme una alarma a las siete', fin: true, cancela: false });
  assert.deepStrictEqual(dictado.leerTrozo('Eso es todo, Jarvis.'), { texto: '', fin: true, cancela: false });
  assert.strictEqual(dictado.leerTrozo('Lo de Ane ya está hecho, así que quítalo').fin, false);
  assert.strictEqual(dictado.leerTrozo('Cancela.').cancela, true);
  assert.strictEqual(dictado.leerTrozo('Cancela el pádel del jueves').fin, false);
});

// ── Trabajos ─────────────────────────────────────────────────────────────────

test('59, trabajos: espera, avisa y al contarlo lo dice', async function () {
  const pedidas = [];
  let vueltas = 0;
  const http = {
    get: async (u) => { pedidas.push(u); return { data: ++vueltas < 3 ? { listo: false } : { listo: true, bien: true, response: '🗣️ VOICE_RESPONSE: Tres.' } }; },
    post: async (u) => { pedidas.push(u); return { data: {} }; }
  };
  const t = new Trabajos('ll-1', { http });
  let avisado = 0;
  t.alAcabar = () => { avisado++; };
  await t.seguir('t-1', 'busca tazas');
  assert.strictEqual(avisado, 1);
  assert.strictEqual(t.siguiente().respuesta, '🗣️ VOICE_RESPONSE: Tres.');
  assert.match(pedidas[pedidas.length - 1], /\/trabajo\/t-1\/contado$/);
  assert.strictEqual(t.siguiente(), null);
});

test('59, trabajos: colgado, no se cuenta aquí', async function () {
  let soltar;
  const http = { get: () => new Promise((r) => { soltar = () => r({ data: { listo: true, bien: true, response: 'x' } }); }) };
  const t = new Trabajos('ll-1', { http });
  t.alAcabar = () => { throw new Error('no debía'); };
  const p = t.seguir('t-1', 'x');
  await espera(5);
  t.cerrar();
  soltar();
  await p;
  assert.strictEqual(t.hayListo(), false);
});

// ── Saludo ───────────────────────────────────────────────────────────────────

test('59, saludo: a tiempo sustituye al de siempre; tarde va detrás; nada, el de siempre', async function () {
  const con = async (pedido) => {
    const dicho = [];
    const r = await saludo.saludar({ pedido, deSiempre: 'A su servicio, señor.', esperaMs: 20,
      decir: async (t) => { dicho.push(t); await espera(60); } });
    return { dicho, r };
  };
  const s = { ok: true, motivo: 'parking', frase: 'Señor, quedan 12 plazas.' };
  assert.deepStrictEqual((await con(Promise.resolve(s))).dicho, ['Señor, quedan 12 plazas.']);
  assert.deepStrictEqual((await con(espera(40).then(() => s))).dicho, ['A su servicio, señor.', 'Señor, quedan 12 plazas.']);
  for (const nada of [null, { ok: true, motivo: '', frase: '' }]) {
    const { dicho, r } = await con(Promise.resolve(nada));
    assert.deepStrictEqual(dicho, ['A su servicio, señor.']);
    assert.deepStrictEqual(r, { pendiente: null, aviso: '' });
  }
  assert.deepStrictEqual((await con(new Promise(() => {}))).dicho, ['A su servicio, señor.']);
});

test('59, saludo: si pide otra cosa, ni segunda escucha ni insistencia', async function () {
  let reoidas = 0;
  const c = { reoir: async () => { reoidas++; return 'sí'; }, ttsService: {}, endpoint: {}, session: {} };
  const pendiente = { id: ID, frase: 'Abrir', pregunta: '¿Abro la puerta del garaje?', gracia: true, deSaludo: true };
  const r = await resolverConfirmacion(pendiente, 'qué tengo mañana por la mañana', c);
  assert.deepStrictEqual(r, { resuelta: false, interrumpio: false, pendiente: null, aviso: '' });
  assert.strictEqual(reoidas, 0);
});

// ── La sesión de audio ───────────────────────────────────────────────────────

test('59, oído: se le interrumpe la espera solo si nadie habla', async function () {
  const { s, ws } = microfono();
  s.setCaptureEnabled(true);
  const p = s.waitForUtterance({ timeoutMs: 1000 });
  s.interrumpirEspera();
  await assert.rejects(p, /interrumpida/);
  const q = s.waitForUtterance({ timeoutMs: 60 });
  for (let i = 0; i < 20; i++) ws.emit('message', pcm(20, 9000));
  assert.strictEqual(s.interrumpirEspera(), false);
  await assert.rejects(q, /Timed out/);
});

test('59, oído: una nota de voz aguanta las pausas y lo deja todo como estaba', async function () {
  const { s, hablar } = microfono();
  const antes = [s.endSilenceMs, s.maxUtteranceMs, s._anticipoMs];
  const soltar = s.modoLargo({ silencioMs: 2500, maxMs: 180000 });
  s.setCaptureEnabled(true);
  const p = s.waitForUtterance({ timeoutMs: 1000 });
  // Como se habla: tramos con sus pausas, y más de los 25 s de un turno normal.
  for (let i = 0; i < 14; i++) hablar(1500, 700 + (i % 3) * 700);
  hablar(700, 2600);
  const u = await p;
  assert.ok(u.durationMs > 36000, 'duró ' + u.durationMs);
  soltar();
  assert.deepStrictEqual([s.endSilenceMs, s.maxUtteranceMs, s._anticipoMs], antes);
});

// ── Las notas de voz ─────────────────────────────────────────────────────────

test('59, nota: qué contesta a «¿lo mando?»', function () {
  const casos = { 'Sí, mándalo': 'si', 'vale': 'si', 'No, déjalo': 'no', 'No, repítelo': 'repite',
    'Otra vez, me he liado': 'repite', 'Ponlo a ver': 'oir', '¿Puedo escucharlo?': 'oir', 'Mañana es martes': null };
  for (const f of Object.keys(casos)) assert.strictEqual(notaVoz.decision(f), casos[f], f);
});

function paraNota(respuestas) {
  const m = microfono();
  const dicho = [];
  const pedidas = [];
  const c = {
    session: m.s, voiceId: 'v', pitido: 'pitido', whisperClient: { transcribe: async () => respuestas.shift() || '' },
    ttsService: { generateSpeech: async (t) => 'tts:' + t },
    endpoint: { uuid: 'u', api: async () => {}, play: async (u) => {
      dicho.push(u);
      // Tras el pitido y tras cada pregunta, habla.
      if (u === 'pitido') setTimeout(() => m.hablar(2000, 2600), 5);
      if (/¿Lo mando/.test(u)) setTimeout(() => m.hablar(500), 5);
    } },
    fetch: async (url, op) => {
      pedidas.push({ url, op: op || {} });
      const cuerpo = op && op.method === 'POST' ? { ok: true, frase: 'Enviado.' } : { ok: true, a: 'a Aimar', max_seg: 180 };
      return { ok: true, json: async () => cuerpo };
    }
  };
  return { c, dicho, pedidas };
}

test('59, nota: graba, pregunta, y con el sí manda SU audio', async function () {
  const { c, dicho, pedidas } = paraNota(['Sí.']);
  const r = await notaVoz.siLoPide('🗣️ VOICE_RESPONSE: Cuando quiera, señor.\n🎙️ GRABAR: ' + ID, c);
  assert.deepStrictEqual(dicho, ['tts:Audio a Aimar, tras la señal.', 'pitido', 'tts:¿Lo mando?', 'tts:Enviado.']);
  const envio = pedidas[1];
  assert.match(envio.url, new RegExp('/telefono/nota-voz\\?id=' + ID + '&segundos=[23]$'));
  assert.strictEqual(envio.op.headers.Authorization, 'Bearer confirmar');
  const sonido = opus.descodificar(envio.op.body);
  assert.ok(sonido.length > 60000 && sonido.length < 90000, 'sin los 2,5 s de silencio del final');
  assert.match(r.aviso, /se ha mandado/);
});

test('59, nota: repetir, oírla y decir que no', async function () {
  const { c, dicho, pedidas } = paraNota(['otra vez', 'ponlo', 'no']);
  const r = await notaVoz.siLoPide('🎙️ GRABAR: ' + ID, c);
  assert.strictEqual(dicho.filter((d) => d === 'pitido').length, 2);
  assert.strictEqual(dicho.filter((d) => /\/nota-voz\/[0-9a-f]+\.wav$/.test(d)).length, 1);
  assert.strictEqual(pedidas.length, 1, 'no se manda nada');
  assert.match(r.aviso, /no se mande/);
});

test('59, nota: sin un sí claro no sale', async function () {
  const { c, pedidas } = paraNota(['mañana es martes', 'el tiempo', 'qué frío', 'pues eso', 'no sé yo']);
  const r = await notaVoz.siLoPide('🎙️ GRABAR: ' + ID, c);
  assert.strictEqual(pedidas.length, 1);
  assert.match(r.aviso, /NO se ha mandado/);
});

test('59, nota: poner un audio recibido', async function () {
  const { c, dicho } = paraNota([]);
  c.fetch = async (url, op) => {
    assert.match(url, /\/telefono\/nota-voz\/oir\?id=/);
    assert.strictEqual(op.headers.Authorization, 'Bearer confirmar');
    const b = opus.codificar(pcm(800, 8000));
    return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  };
  await notaVoz.siLoPide('🔊 AUDIO: ' + ID, c);
  const url = dicho[0];
  let cuerpo = null;
  const res = { setHeader() {}, status() { return this; }, end(b) { cuerpo = b; } };
  notaVoz.servir({ params: { id: url.split('/').pop() } }, res);
  assert.strictEqual(cuerpo.toString('latin1', 0, 4), 'RIFF');
  cuerpo = null;
  notaVoz.servir({ params: { id: 'noexiste.wav' } }, res);
  assert.ok(!cuerpo);
});

// ── De punta a punta, en los dos bucles ──────────────────────────────────────

/**
 * Una llamada entera. `guion`: lo que dice Mikel, por turnos: una frase, o una lista de
 * trozos (un dictado). `claude(prompt, opciones)`: lo que contesta.
 */
async function llamada(bucle, guion, claude, o) {
  const op = o || {};
  const m = microfono();
  const dicho = [];
  const consultas = [];
  const cola = [];
  const dialog = new EventEmitter();
  dialog.destroy = () => {};
  const ep = new EventEmitter();
  Object.assign(ep, {
    uuid: 'll-1', api: async () => {}, forkAudioStart: async () => {}, forkAudioStop: async () => {}, destroy: async () => {},
    play: async (u) => {
      dicho.push(u.replace(/^tts:/, ''));
      if (op.alSonar) op.alSonar(u, m);
      if (/ready-beep/.test(u) || /Tomo nota/.test(u)) {
        const turno = guion.shift();
        if (turno === undefined) return;
        const trozos = [].concat(turno);
        setTimeout(async () => {
          for (const t of trozos) { cola.push(t); m.hablar(); await espera(5); }
        }, 5);
      }
    }
  });
  const opciones = {
    ttsService: { generateSpeech: async (t) => 'tts:' + t },
    whisperClient: { transcribe: async () => cola.shift() || '' },
    claudeBridge: { query: async (p, q) => { if (q.isSystemPrime) return ''; consultas.push(p); return claude(p, q, m); }, endSession: async () => {} },
    audioForkServer: { expectSession: async () => m.s, cancelExpectation() {} }, wsPort: 1
  };
  const red = global.fetch;
  global.fetch = async (url, x) => (op.fetch || (async () => ({ ok: false, json: async () => ({}) })))(String(url), x);
  try {
    const tope = new Promise((_, mal) => setTimeout(() => mal(new Error('la llamada no acaba: ' + dicho.slice(-4).join(' | '))), 8000).unref());
    const hecha = bucle === 'entrante'
      ? handleInvite({ get: () => '<sip:11411@x>', body: '' }, { send() {} }, Object.assign({
        mediaServer: { connectCaller: async () => ({ endpoint: ep, dialog }) },
        deviceRegistry: { get: () => ({ name: 'Jarvis', voiceId: 'v' }), getDefault: () => null } }, opciones))
      : runConversationLoop(ep, dialog, 'll-1', Object.assign({ skipGreeting: true, confirmar: op.confirmar }, opciones));
    await Promise.race([hecha, tope]);
  } finally {
    global.fetch = red;
  }
  return { dicho: dicho.filter((d) => !/beep|hold-music/.test(d)), consultas, sesion: m.s };
}

for (const bucle of ['entrante', 'saliente']) {
  test('59, ' + bucle + ': un dictado llega junto, y no se contesta a cada trozo', async function () {
    const r = await llamada(bucle, ['Toma nota.', ['Mañana dentista a las diez.', 'No, a las once.', 'Y una alarma a las siete, ya está.'], 'adiós'],
      () => '🗣️ VOICE_RESPONSE: De acuerdo.');
    assert.strictEqual(r.consultas.length, 1);
    assert.match(r.consultas[0], /encargos_lote/);
    assert.match(r.consultas[0], /\] Mañana dentista a las diez\. No, a las once\. Y una alarma a las siete$/);
    assert.deepStrictEqual(r.dicho.slice(-3), ['Tomo nota, señor. Diga «ya está» cuando acabe.', 'De acuerdo.', 'Hasta luego. Llámame cuando quieras.']);
  });

  test('59, ' + bucle + ': cancelado no llega a Claude, y el silencio también lo acaba', async function () {
    const r = await llamada(bucle, ['toma nota', ['compra pan', 'olvídalo'], 'toma nota', ['compra leche'], 'adiós'],
      () => '🗣️ VOICE_RESPONSE: De acuerdo.');
    assert.ok(r.dicho.includes('Olvidado, señor.'));
    assert.strictEqual(r.consultas.length, 1);
    assert.match(r.consultas[0], /compra leche$/);
  });

  test('59, ' + bucle + ': lo que tarda sigue aparte y se cuenta entre frases', async function () {
    let vuelta = 0;
    let trabajos = null;
    const r = await llamada(bucle, ['busca tazas graciosas', '¿qué hora es?', undefined, 'adiós'].filter((x) => x !== undefined),
      (p, q) => {
        vuelta++;
        if (vuelta === 1) {
          assert.strictEqual(q.frase, 'busca tazas graciosas');
          assert.ok(q.fondoMs > 0);
          trabajos = q.trabajos;
          return FRASE_FONDO;
        }
        if (vuelta === 2) {
          trabajos.listos.push({ id: '', pedido: 'tazas', respuesta: '🗣️ VOICE_RESPONSE: Hay tres.' });
          return '🗣️ VOICE_RESPONSE: Las cinco.';
        }
        return '🗣️ VOICE_RESPONSE: x';
      });
    assert.deepStrictEqual(r.dicho.slice(-4), ['Esto me lleva un rato, señor. Sigo con ello; usted dígame, si necesita otra cosa.',
      'Las cinco.', 'Por cierto, señor, ya lo tengo. Hay tres.', 'Hasta luego. Llámame cuando quieras.']);
  });

  test('59, ' + bucle + ': si acaba mientras espera a que hable, se lo dice sin esperar', async function () {
    let puesto = false;
    const r = await llamada(bucle, ['busca tazas', undefined, 'gracias, adiós'], (p, q, m) => {
      setTimeout(() => {
        puesto = true;
        q.trabajos.listos.push({ id: '', pedido: 'tazas', respuesta: '🗣️ VOICE_RESPONSE: Hay tres.' });
        q.trabajos.alAcabar();
      }, 60);
      return FRASE_FONDO;
    });
    assert.ok(puesto);
    assert.ok(r.dicho.includes('Por cierto, señor, ya lo tengo. Hay tres.'));
    assert.ok(!r.dicho.some((d) => /Sigues ahí/.test(d)), 'no lo toma por silencio');
  });

  test('59, ' + bucle + ': si lo de aparte acaba en «se lo busco», lo busca', async function () {
    const leidas = [];
    let trabajos;
    const r = await llamada(bucle, ['mira varias cosas', 'adiós'], (p, q) => {
      trabajos = q.trabajos;
      trabajos.listos.push({ id: '', pedido: 'cosas', respuesta: '🗣️ VOICE_RESPONSE: Se lo busco.\n📖 LEER: internet pregunta=¿Lloverá mañana?' });
      return FRASE_FONDO;
    }, { fetch: async (url) => { leidas.push(url); return { ok: false, status: 500, json: async () => ({}) }; } });
    assert.ok(r.dicho.includes('Por cierto, señor, ya lo tengo. Se lo busco.'));
    assert.ok(leidas.some((u) => /telefono\/lectura/.test(u)), 'pide la lectura: ' + leidas.join(' '));
  });

  test('59, ' + bucle + ': el tono llega a la voz y no se oye la marca', async function () {
    const r = await llamada(bucle, ['cuéntame algo', 'adiós'], () => '🗣️ VOICE_RESPONSE: Brillante idea, señor.\n🎭 TONO: ironico');
    assert.ok(r.dicho.includes('⟦ironico⟧Brillante idea, señor.'));
  });

  test('59, ' + bucle + ': lo que dice queda en el corpus', async function () {
    await llamada(bucle, ['frase para ' + bucle, 'adiós'], () => '🗣️ VOICE_RESPONSE: Sí.');
    await espera(80);
    const textos = fs.readdirSync(process.env.CORPUS_DIR).filter((f) => /\.json$/.test(f))
      .map((f) => JSON.parse(fs.readFileSync(path.join(process.env.CORPUS_DIR, f))).texto);
    assert.ok(textos.includes('frase para ' + bucle));
  });
}

test('59, entrante: el saludo pregunta por el garaje y vale su sí, sin Claude', async function () {
  const pedidas = [];
  const r = await llamada('entrante', ['Sí', 'adiós'], () => { throw new Error('no debía llegar a Claude'); }, {
    fetch: async (url, x) => {
      pedidas.push(url.replace(/^https?:\/\/[^/]+/, '') + (x && x.body ? ' ' + x.body : ''));
      const cuerpo = /saludo/.test(url)
        ? { ok: true, motivo: 'garaje', frase: 'Bienvenido, señor.', tono: 'susurro', confirmar: { id: ID, frase: 'Abrir la puerta.', pregunta: '¿Abro la puerta del garaje?' } }
        : { ok: true, frase: 'Hecho. Abriendo la puerta del garaje.' };
      return { ok: true, json: async () => cuerpo };
    }
  });
  assert.deepStrictEqual(r.dicho, ['⟦susurro⟧Bienvenido, señor. ¿Abro la puerta del garaje?',
    '⟦susurro⟧Hecho. Abriendo la puerta del garaje.', '⟦susurro⟧Hasta luego. Llámame cuando quieras.']);
  assert.deepStrictEqual(pedidas.filter((p) => /confirmar/.test(p)), ['/telefono/confirmar/' + ID + ' {"respuesta":"si"}']);
});

test('59, saliente: la pregunta que trae la llamada espera su sí', async function () {
  const r = await llamada('saliente', ['vale', 'adiós'], () => { throw new Error('no'); }, {
    confirmar: { id: ID, frase: 'Abrir la puerta.', pregunta: '¿Abro la puerta del garaje?' },
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, frase: 'Hecho.' }) })
  });
  assert.strictEqual(r.dicho[0], 'Hecho.');
});

test('59, corpus: sin carpeta no guarda ni se queja', async function () {
  const antes = process.env.CORPUS_DIR;
  process.env.CORPUS_DIR = path.join(antes, 'no-existe');
  assert.strictEqual(await corpus.guardar(pcm(500, 5000), 'x'), null);
  process.env.CORPUS_DIR = antes;
  const ruta = await corpus.guardar(pcm(500, 5000), 'Hola', { tipo: 'respuesta', llamada: 'll-9' });
  assert.strictEqual(JSON.parse(fs.readFileSync(ruta.replace(/wav$/, 'json'))).tipo, 'respuesta');
  assert.strictEqual(fs.readFileSync(ruta).toString('latin1', 0, 4), 'RIFF');
});

test('59, entreno: qué lo pide, y qué cuenta como repetida', function () {
  for (const f of ['Entrena el oído.', 'Jarvis, vamos a entrenar el oído', 'Entrenemos tu oído un rato']) assert.ok(entrenoOido.pide(f), f);
  for (const f of ['¿Entreno hoy?', 'Apunta el entrenamiento', 'entrena a Teresa']) assert.ok(!entrenoOido.pide(f), f);
  assert.ok(entrenoOido.parecido('Llama a Arantzazu', 'Llama a Arantxa') > 0.5);
  assert.strictEqual(entrenoOido.parecido('Llama a Arantzazu', 'qué hora es'), 0);
});

test('59, entreno: guarda la frase que tocaba, no la que se entendió, y para cuando se lo dice', async function () {
  const m = microfono();
  const dicho = [];
  const oidas = ['Llama al Arantxa', 'nada que ver aquí', 'Pon la alarma', 'para'];
  const antes = fs.readdirSync(process.env.CORPUS_DIR).length;
  const c = {
    session: m.s, voiceId: 'v', pitido: 'pitido', callUuid: 'll-e', whisperClient: { transcribe: async () => oidas.shift() },
    ttsService: { generateSpeech: async (t) => t },
    endpoint: { play: async (u) => { dicho.push(u); if (u === 'pitido') setTimeout(() => m.hablar(), 5); } },
    fetch: async (url) => { assert.match(url, /\/telefono\/frases-oido\?n=30$/);
      return { ok: true, json: async () => ({ frases: ['Llama a Arantzazu', 'Pon una alarma a las siete', 'Otra', 'Y otra'] }) }; }
  };
  assert.strictEqual(await entrenoOido.atender('entrena el oído', c), true);
  assert.strictEqual(dicho[dicho.length - 1], 'Guardadas 2, señor. Gracias.');
  const nuevos = fs.readdirSync(process.env.CORPUS_DIR).filter((f) => /json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(path.join(process.env.CORPUS_DIR, f)))).filter((x) => x.tipo === 'leida');
  assert.strictEqual(fs.readdirSync(process.env.CORPUS_DIR).length, antes + 4);
  assert.deepStrictEqual(nuevos.map((x) => [x.texto, x.oido]).sort(), [['Llama a Arantzazu', 'Llama al Arantxa'], ['Pon una alarma a las siete', 'Pon la alarma']]);
});

test('59, voz: con tono habla Fish con su indicación; con voces entrenadas, jacobo', async function () {
  const axios = require('axios');
  const Mod = require('node:module');
  const pedidas = [];
  const cargar = function (entorno) {
    Object.assign(process.env, { VOZ_URL: 'http://j:1', VOZ_TOKEN: 't', FISH_AUDIO_API_KEY: 'f', TTS_ORDEN: 'jacobo,fish', TTS_EN_DIRECTO: '', VOZ_ANIMOS: '' }, entorno);
    const ruta = require.resolve('../lib/tts-service');
    delete Mod._cache[ruta];
    const falso = async (cfg) => { pedidas.push(cfg); return { data: Buffer.from('RIFFxxxx') }; };
    falso.defaults = {};
    const real = Mod._cache[require.resolve('axios')].exports;
    Mod._cache[require.resolve('axios')].exports = falso;
    try { const t = require('../lib/tts-service'); t.setAudioDir(fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'))); return t; }
    finally { Mod._cache[require.resolve('axios')].exports = real; }
  };
  let t = cargar({});
  await t.generateSpeech('⟦susurro⟧Descanse, señor.');
  assert.match(pedidas[0].url, /fish/);
  assert.strictEqual(pedidas[0].data.text, '[whispering softly] Descanse, señor.');
  await t.generateSpeech('Sin tono.');
  assert.strictEqual(pedidas[1].data.texto, 'Sin tono.');
  t = cargar({ VOZ_ANIMOS: 'piper:es_ES-jarvis-{tono}-medium' });
  await t.generateSpeech('⟦urgente⟧Salga ya.');
  assert.deepStrictEqual([pedidas[2].url, pedidas[2].data.voz, pedidas[2].data.texto], ['http://j:1/decir', 'piper:es_ES-jarvis-urgente-medium', 'Salga ya.']);
});
