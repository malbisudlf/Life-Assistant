/**
 * Parche 62: un «sí» mal oído lo votan los dos Whisper de casa. Los textos son los de
 * llamadas reales (22 y 23 de diciembre de 2026) y los del banco del mismo día.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { resolverConfirmacion, suenaASi, recuento } = require('../lib/confirmacion');

process.env.CONFIRMAR_TOKEN = 'confirmar';
const PEND = { id: 'a1b2c3d4-0000-4000-8000-000000000000', frase: 'Abrir la puerta del garaje',
               pregunta: '¿Abro la puerta del garaje?' };

function ctx(oidos, extra) {
  const ep = new EventEmitter();
  ep.play = async function () {};
  ep.api = async function () {};
  const s = new EventEmitter();
  s.armarBargeIn = function () {};
  s.setCaptureEnabled = function () {};
  const c = Object.assign({
    endpoint: ep, session: s, voiceId: 'v', dicho: [], enviados: [], registro: [],
    otrosOidos: (oidos || []).map(function (o) {
      return typeof o === 'function' ? o : async function () { return o; };
    })
  }, extra || {});
  c.ttsService = { generateSpeech: async function (t) { c.dicho.push(t); return 'tts'; } };
  c.log = function (m) { c.registro.push(m); };
  c.fetchImpl = async function (url, op) {
    c.enviados.push(JSON.parse(op.body).respuesta);
    return { ok: true, json: async function () { return { ok: true, frase: 'Hecho.' }; } };
  };
  return c;
}

test('62: el «sí» del 22 («tři») abre con un Whisper de casa de acuerdo', async function () {
  const c = ctx(['Sí.', '¡Hasta luego!']);
  const r = await resolverConfirmacion(PEND, 'tři', c);
  assert.strictEqual(r.resuelta, true);
  assert.deepStrictEqual(c.enviados, ['si']);
});

test('62: lo que ha escrito el oído rápido con sus «sí» suena a sí', function () {
  for (const t of ['See.', 'Steve.', 'Sh', 'T', 'tři', 'Sheep.']) assert.ok(suenaASi(t), t);
  for (const t of ['No.', 'Hola.', 'A ver.', '¿Qué?', 'Espera.', '¡Hasta luego!', 'Scheiße.', '', 'Ya.', 'Yeah.']) {
    assert.ok(!suenaASi(t), t);
  }
});

test('62: sonar a sí no abre nada si ningún oído lo entiende', async function () {
  const c = ctx(['¡Chile!', 'Fiu.']);
  const r = await resolverConfirmacion(PEND, 'Steve.', c);
  assert.deepStrictEqual(c.enviados, []);
  // Y se le pregunta aquí mismo, sin pasar por Claude.
  assert.deepStrictEqual(c.dicho, ['Perdone, señor, ¿sí o no?']);
  assert.ok(r.resuelta && r.pendiente.repetida);
});

test('62: un no en cualquier oído para el sí', async function () {
  const c = ctx(['No.', 'Sí.']);
  await resolverConfirmacion(PEND, 'See you', c);
  assert.deepStrictEqual(c.enviados, []);
  assert.strictEqual(recuento(['si', 'si', 'no']), null);
});

test('62: un «Okay» del oído rápido, solo, ya no basta', async function () {
  const mal = ctx(['¿Qué?', '¿Qué?']);
  await resolverConfirmacion(PEND, 'Okay.', mal);
  assert.deepStrictEqual(mal.enviados, []);
  const bien = ctx(['Okay.', 'Ok.']);
  await resolverConfirmacion(PEND, 'Okay.', bien);
  assert.deepStrictEqual(bien.enviados, ['si']);
});

test('62: un «Okay» del oído rápido y un «Te» del otro no suman un sí', async function () {
  // Dos medios votos: nadie ha oído un sí, y detrás hay una puerta.
  for (const oido of ['Te.', 'Se.', 'Che.']) {
    const c = ctx([oido, oido]);
    const r = await resolverConfirmacion(PEND, 'Okay.', c);
    assert.deepStrictEqual(c.enviados, [], oido);
    assert.ok(r.resuelta && r.pendiente.repetida);
  }
});

test('62: un sí claro no pregunta a nadie', async function () {
  const c = ctx([function () { throw new Error('no debía oír'); }]);
  await resolverConfirmacion(PEND, 'Sí, ábrela.', c);
  assert.deepStrictEqual(c.enviados, ['si']);
});

test('62: un solo sí, sin nadie más de acuerdo, no vale ni a la segunda', async function () {
  const otra = Object.assign({ repetida: true }, PEND);
  const c = ctx(['¡Va!', 'Lo...']);              // un «¡No!» del banco, con ruido
  const r = await resolverConfirmacion(otra, 'Well.', c);
  assert.deepStrictEqual(c.enviados, []);
  assert.strictEqual(r.resuelta, false);         // y ya no se insiste: sigue a Claude
});

test('62: no espera al oído lento si ya está claro', async function () {
  const c = ctx(['Sí.', function () { return new Promise(function () {}); }]);
  const t0 = Date.now();
  await resolverConfirmacion(PEND, 'Sh', c);
  assert.ok(Date.now() - t0 < 500);
  assert.deepStrictEqual(c.enviados, ['si']);
});

test('62: con el oído de casa caído, la segunda escucha de siempre', async function () {
  const c = ctx([async function () { throw new Error('caído'); }], { reoir: async function () { return 'Sí.'; } });
  await resolverConfirmacion(PEND, 'T', c);
  assert.deepStrictEqual(c.enviados, ['si']);
});

test('62: una frase larga que pide otra cosa no se vota', async function () {
  let oidas = 0;
  const c = ctx([async function () { oidas++; return 'Sí.'; }]);
  const r = await resolverConfirmacion(PEND, '¿Qué tiempo hace mañana en Bilbao?', c);
  assert.strictEqual(oidas, 0);
  assert.strictEqual(r.resuelta, false);
});
