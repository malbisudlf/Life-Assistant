/**
 * Parche 56 (2026-12-09): el sí con ruido. En el gimnasio, mandar un WhatsApp costó seis
 * preguntas: el oído rápido oía «T», «See.», «Steve.» y «Sh» donde whisper-1 había oído
 * «Sí.»; «¡Que lo mandes! ¡Hostia! ¡Sí, mándalo!» no contaba como sí; y «Mándalo, sí»
 * llegó cuando la pregunta ya no estaba en el aire.
 *
 * `node --test test/parche56.test.js`, dentro de la imagen y sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');

for (const nivel of ['log', 'warn', 'error']) console[nivel] = function () {};

const { resolverConfirmacion, siONo } = require('../lib/confirmacion');

const ID = '0b6f7a52-2f5c-4b7e-9a51-6c2d1e0f9a11';
const PEND = { id: ID, frase: 'Mandar a Ane: «¿Hoy vas a ir a NTT Data?».', pregunta: '¿Se lo mando?' };

function endpointFalso() {
  const ep = new EventEmitter();
  ep.hecho = [];
  ep.play = function (url) { ep.hecho.push('play ' + url); return Promise.resolve(); };
  ep.api = async function () {};
  return ep;
}

function sesionFalsa() {
  const s = new EventEmitter();
  s.armarBargeIn = function () {};
  s.setCaptureEnabled = function () {};
  return s;
}

function ctx(extra) {
  const pedidos = [];
  const c = Object.assign({
    endpoint: endpointFalso(), session: sesionFalsa(), voiceId: 'v',
    ttsService: { generateSpeech: async function (t) { return 'tts:' + t; } },
    fetchImpl: async function (url, op) {
      pedidos.push({ metodo: (op && op.method) || 'GET', cuerpo: op && op.body });
      return { ok: true, json: async function () { return { ok: true, frase: 'Hecho. Enviado.' }; } };
    }
  }, extra || {});
  c.pedidos = pedidos;
  return c;
}

function conToken(fn) {
  return async function () {
    const antes = process.env.CONFIRMAR_TOKEN;
    process.env.CONFIRMAR_TOKEN = 'confirmar';
    try { await fn(); } finally {
      if (antes === undefined) delete process.env.CONFIRMAR_TOKEN; else process.env.CONFIRMAR_TOKEN = antes;
    }
  };
}

test('56: «¡Que lo mandes! ¡Hostia! ¡Sí, mándalo!» es un sí', function () {
  assert.strictEqual(siONo('que lo mandes. hostia. sí, mándalo.', PEND.pregunta), 'si');
  assert.strictEqual(siONo('¡Que lo envíes!', PEND.pregunta), 'si');
  assert.strictEqual(siONo('Mándalo. sí.', PEND.pregunta), 'si');
});

test('56: «See.» solo es un sí; «Steve», «T» y «Sh» no se adivinan', function () {
  assert.strictEqual(siONo('See.', PEND.pregunta), 'si');
  for (const ruido of ['Steve.', 'T', 'Sh', 'See you later']) {
    assert.strictEqual(siONo(ruido, PEND.pregunta), null, ruido);
  }
});

test('56: lo que sigue sin ser sí ni no sigue sin serlo', function () {
  assert.strictEqual(siONo('que lo mandes pero mañana', PEND.pregunta), null);
  assert.strictEqual(siONo('no, que no lo mandes', PEND.pregunta), null);
});

test('56: con un «T», la segunda escucha oye «Sí.» y se confirma', conToken(async function () {
  let reoidas = 0;
  const c = ctx({ reoir: async function () { reoidas++; return 'Sí.'; } });
  const r = await resolverConfirmacion(PEND, 'T', c);
  assert.strictEqual(reoidas, 1);
  assert.strictEqual(r.resuelta, true);
  assert.deepStrictEqual(JSON.parse(c.pedidos[0].cuerpo), { respuesta: 'si' });
}));

test('56: un sí claro no gasta segunda escucha', conToken(async function () {
  const c = ctx({ reoir: async function () { throw new Error('no debía reoír'); } });
  const r = await resolverConfirmacion(PEND, 'Sí, adelante.', c);
  assert.strictEqual(r.resuelta, true);
}));

test('56: si la segunda escucha tampoco es clara, no se confirma nada', conToken(async function () {
  const c = ctx({ reoir: async function () { return '¡Suscríbete!'; } });
  const r = await resolverConfirmacion(PEND, 'Steve.', c);
  assert.strictEqual(r.resuelta, false);
  assert.strictEqual(c.pedidos.length, 0);
}));

test('56: una segunda escucha que falla o tarda no rompe nada', conToken(async function () {
  const falla = ctx({ reoir: async function () { throw new Error('OpenAI caído'); } });
  assert.strictEqual((await resolverConfirmacion(PEND, 'Sh', falla)).resuelta, false);
  const sin = ctx();
  assert.strictEqual((await resolverConfirmacion(PEND, 'Sh', sin)).resuelta, false);
}));

test('56: sin respuesta clara, la pregunta sigue un turno más, y solo uno', conToken(async function () {
  const r1 = await resolverConfirmacion(PEND, 'Steve.', ctx());
  assert.strictEqual(r1.resuelta, false);
  assert.ok(r1.pendiente && r1.pendiente.gracia, 'sigue en el aire');
  assert.match(r1.aviso, /sigue pendiente/);
  // El turno siguiente un sí la confirma…
  const c2 = ctx();
  const r2 = await resolverConfirmacion(r1.pendiente, 'Mándalo, sí.', c2);
  assert.strictEqual(r2.resuelta, true);
  // …y si tampoco, se suelta sin repetirle el aviso a Claude.
  const r3 = await resolverConfirmacion(r1.pendiente, '¿Qué tiempo hace mañana?', ctx());
  assert.strictEqual(r3.resuelta, false);
  assert.strictEqual(r3.pendiente, null);
  assert.strictEqual(r3.aviso, '');
}));
