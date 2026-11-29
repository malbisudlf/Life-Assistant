/**
 * Parche 55: la pausa va a `veloz` (Parakeet + Smart Turn, en jacobo) y su texto es el
 * definitivo. Se cierra rápido solo si el texto Y el audio dicen que la frase ha acabado.
 * Si veloz falla, la misma pausa sigue por el camino de antes (small + turbo).
 * `node --test test/parche55.test.js`, dentro de la imagen y sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const requireDeVerdad = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === 'ws') return { Server: function () {} };
  return requireDeVerdad.apply(this, arguments);
};
for (const nivel of ['log', 'warn', 'error']) console[nivel] = function () {};
delete process.env.ANTICIPO_PRIMERO;
delete process.env.ANTICIPO_RAPIDO;
delete process.env.SMART_TURN_UMBRAL;

const { AudioForkSession } = require('../lib/audio-fork');
const { armarAnticipo, transcribirFrase, acabada } = require('../lib/anticipo');

function trozo(voz) {
  const b = Buffer.alloc(640);
  if (voz) for (let i = 0; i < 320; i++) b.writeInt16LE(i % 2 ? 15000 : -15000, i * 2);
  return b;
}
function detector() {
  const ws = new EventEmitter();
  const s = new AudioForkSession({ ws: ws, callUuid: 'p55' });
  s.oir = function (vozMs, silencioMs) {
    for (let t = 0; t < vozMs; t += 20) ws.emit('message', trozo(true));
    for (let t = 0; t < (silencioMs || 0); t += 20) ws.emit('message', trozo(false));
  };
  s.setCaptureEnabled(true);
  s.oir(0, 1000);
  return s;
}
const tic = async function () { for (let k = 0; k < 6; k++) await new Promise(setImmediate); };

function whisperAMano() {
  const w = { pedidos: [], pendientes: [] };
  w.oidoDisponible = function () { return true; };
  w.transcribe = function (audio, o) {
    const modelo = o && o.rapido ? 'small' : 'turbo';
    w.pedidos.push(modelo);
    return new Promise(function (resolve, reject) { w.pendientes.push({ modelo, resolve, reject }); });
  };
  w.contesta = async function (modelo, texto) {
    const i = w.pendientes.findIndex(function (p) { return p.modelo === modelo; });
    assert.ok(i >= 0, 'nadie le ha pedido nada a ' + modelo);
    w.pendientes.splice(i, 1)[0].resolve(texto);
    await tic();
  };
  return w;
}

function velozAMano(disponible) {
  const v = { pedidos: 0, pendientes: [] };
  v.disponible = function () { return disponible !== false; };
  v.pausa = function (audio, hz) {
    v.pedidos++;
    v.hz = hz;
    return new Promise(function (resolve, reject) { v.pendientes.push({ resolve, reject }); });
  };
  v.contesta = async function (r) {
    const p = v.pendientes.shift();
    if (r instanceof Error) p.reject(r); else p.resolve(r);
    await tic();
  };
  return v;
}

test('55: acabada pide el texto Y el audio; sin audio, el texto como siempre', function () {
  assert.strictEqual(acabada('Pon la alarma a las siete.', 0.9), true);
  assert.strictEqual(acabada('Pon la alarma a las siete.', 0.2), false);   // el audio dice que sigue
  assert.strictEqual(acabada('Pon la alarma a las siete y', 0.99), false); // el texto dice que sigue
  assert.strictEqual(acabada('Pon la alarma a las siete.', null), true);
  process.env.SMART_TURN_UMBRAL = '0.95';
  assert.strictEqual(acabada('Pon la alarma a las siete.', 0.9), false);
  delete process.env.SMART_TURN_UMBRAL;
});

test('55: la pausa va a veloz, no a small ni a turbo, y su texto es el de la frase', async function () {
  const s = detector(), w = whisperAMano(), v = velozAMano();
  armarAnticipo(s, w, { veloz: v });
  let frase = null;
  s.on('utterance', function (u) { frase = u; });
  s.oir(1000, 320);
  assert.strictEqual(v.pedidos, 1);
  assert.strictEqual(v.hz, 16000);
  assert.deepStrictEqual(w.pedidos, []);
  await v.contesta({ texto: 'Qué tiempo hace mañana.', fin: 0.97 });
  s.oir(0, 400);                                // a los 700 ms, cierre rápido
  assert.ok(frase, 'la frase se cierra rápido');
  assert.strictEqual(await transcribirFrase(w, frase), 'Qué tiempo hace mañana.');
  assert.deepStrictEqual(w.pedidos, [], 'ni small ni turbo');
});

test('55: si el audio dice que no ha acabado, se espera el cierre largo', async function () {
  const s = detector(), w = whisperAMano(), v = velozAMano();
  armarAnticipo(s, w, { veloz: v });
  let frase = null;
  s.on('utterance', function (u) { frase = u; });
  s.oir(1000, 320);
  await v.contesta({ texto: 'Llama a Erik.', fin: 0.1 });
  s.oir(0, 500);                                // 820 ms: sin cierre rápido
  assert.strictEqual(frase, null);
  s.oir(0, 400);                                // 1.220 ms: el de siempre
  assert.ok(frase);
  assert.strictEqual(await transcribirFrase(w, frase), 'Llama a Erik.');
});

test('55: si veloz falla, la misma pausa sigue por small y turbo', async function () {
  const s = detector(), w = whisperAMano(), v = velozAMano();
  armarAnticipo(s, w, { veloz: v });
  let frase = null;
  s.on('utterance', function (u) { frase = u; });
  s.oir(1000, 320);
  await v.contesta(new Error('caído'));
  assert.deepStrictEqual(w.pedidos, ['small']);
  await w.contesta('small', 'Enciende la luz.');
  assert.deepStrictEqual(w.pedidos, ['small', 'turbo']);
  s.oir(0, 400);
  assert.ok(frase, 'small cerró rápido como antes');
  const texto = transcribirFrase(w, frase);
  await w.contesta('turbo', 'Enciende la luz del salón.');
  assert.strictEqual(await texto, 'Enciende la luz del salón.');
});

test('55: con veloz no disponible, el camino de antes sin esperar a nada', function () {
  const s = detector(), w = whisperAMano(), v = velozAMano(false);
  armarAnticipo(s, w, { veloz: v });
  s.oir(1000, 320);
  assert.strictEqual(v.pedidos, 0);
  assert.deepStrictEqual(w.pedidos, ['small']);
});

test('55: si vuelves a hablar, el texto de esa pausa no se usa', async function () {
  const s = detector(), w = whisperAMano(), v = velozAMano();
  armarAnticipo(s, w, { veloz: v });
  let frase = null;
  s.on('utterance', function (u) { frase = u; });
  s.oir(1000, 320);
  await v.contesta({ texto: 'Pon música', fin: 0.9 });
  s.oir(600, 320);                              // sigue hablando: otra pausa
  assert.strictEqual(v.pedidos, 2);
  await v.contesta({ texto: 'Pon música de los Beatles.', fin: 0.95 });
  s.oir(0, 400);
  assert.ok(frase);
  assert.strictEqual(await transcribirFrase(w, frase), 'Pon música de los Beatles.');
});

test('55: veloz sin configurar no está disponible', function () {
  delete process.env.VELOZ_URL;
  const veloz = require('../lib/veloz');
  assert.strictEqual(veloz.disponible(), false);
  process.env.VELOZ_URL = 'http://127.0.0.1:1';
  process.env.OIDO_TOKEN = 'x';
  veloz._reiniciar();
  assert.strictEqual(veloz.disponible(), true);
  process.env.VELOZ = '0';
  assert.strictEqual(veloz.disponible(), false);
  delete process.env.VELOZ; delete process.env.VELOZ_URL; delete process.env.OIDO_TOKEN;
});
