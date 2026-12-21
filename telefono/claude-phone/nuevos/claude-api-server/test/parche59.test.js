/**
 * Parche 59: trabajar mientras hablan, en el puente. El Claude falso tarda lo que diga la
 * pregunta («tarda 900») y apunta con qué argumentos se le lanzó. `node --test
 * test/parche59.test.js` desde claude-api-server/, en Linux y sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Trabajos, lineaDeVoz } = require('../trabajos');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche59-'));
const RECIBIDO = path.join(dir, 'recibido.jsonl');
const FALSO = path.join(dir, 'claude-falso');
fs.writeFileSync(FALSO, `#!${process.execPath}
const fs = require('fs');
const a = process.argv.slice(2);
const de = (k) => a.includes(k) ? a[a.indexOf(k) + 1] : null;
const yo = de('--session-id') || de('--resume');
const apuntar = (x) => fs.appendFileSync(${JSON.stringify(RECIBIDO)}, JSON.stringify(Object.assign({ yo }, x)) + '\\n');
apuntar({ arranca: true, resume: de('--resume'), fork: a.includes('--fork-session'), mcp: fs.readFileSync(de('--mcp-config'), 'utf8') });
let buf = '', cola = Promise.resolve();
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type !== 'user') continue;
    const t = l.message.content; apuntar({ texto: t });
    const m = /tarda (\\d+)/.exec(t.replace(/«[^»]*»/g, ''));
    cola = cola.then(() => new Promise((r) => setTimeout(r, m ? +m[1] : 10))).then(() => {
      console.log(JSON.stringify({type:'system', subtype:'init'}));
      console.log(JSON.stringify({type:'result', result: '🗣️ VOICE_RESPONSE: eco ' + t.slice(-14), session_id: yo, is_error: /falla/.test(t)}));
    });
  }
});
process.stdin.on('end', () => { apuntar({ cerrada: true }); process.exit(0); });
`, { mode: 0o755 });
fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { j: { url: 'https://x/mcp/telefono', headers: { Authorization: 'Bearer t' } } } }));

const recibido = () => fs.readFileSync(RECIBIDO, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

let puerto = 34500;
async function servidor() {
  fs.writeFileSync(RECIBIDO, '');
  const pedidas = [];
  const backend = http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      pedidas.push({ url: q.url, cuerpo: b ? JSON.parse(b) : null }); r.setHeader('Content-Type', 'application/json'); r.end('{"ok":true,"texto":""}');
    });
  });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  const p = ++puerto;
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
    env: Object.assign({}, process.env, { PORT: String(p), CLAUDE_BIN: FALSO, CONTEXTO_URL: 'http://127.0.0.1:' + backend.address().port }),
  });
  await new Promise((res, rej) => {
    proc.stdout.on('data', (d) => { if (/Listening on/.test(d.toString())) res(); });
    proc.on('exit', (c) => rej(new Error('salió con ' + c)));
  });
  const url = 'http://127.0.0.1:' + p;
  return {
    pedidas,
    pedir: async (ruta, cuerpo) => (await fetch(url + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo || {}) })).json(),
    ver: async (ruta) => (await fetch(url + ruta)).json(),
    parar: () => { proc.kill('SIGTERM'); backend.close(); },
  };
}

test('59, puente: lo que tarda se suelta, se sigue hablando en una copia y luego se recoge', async function () {
  const s = await servidor();
  try {
    await s.pedir('/ask', { prompt: 'hola', callId: 'c1', fondoMs: 300 });
    const t0 = Date.now();
    const r = await s.pedir('/ask', { prompt: '[aviso] busca tarda 1500', frase: 'busca', callId: 'c1', fondoMs: 300 });
    assert.ok(Date.now() - t0 < 1000);
    assert.deepStrictEqual([r.success, r.enFondo], [true, true]);
    const r2 = await s.pedir('/ask', { prompt: '¿qué hora es?', callId: 'c1', fondoMs: 300 });
    assert.ok(Date.now() - t0 < 1400, 'contesta sin esperar al otro');
    assert.match(r2.response, /hora es\?$/);
    const t = await s.ver('/trabajo/' + r.trabajo + '?espera=5000');
    assert.deepStrictEqual([t.listo, t.bien], [true, true]);
    assert.match(t.response, /tarda 1500$/);
    const x = recibido();
    const copia = x.find((e) => e.arranca && e.fork);
    assert.strictEqual(copia.resume, 'c1');
    assert.notStrictEqual(copia.yo, 'c1');
    assert.match(copia.mcp, new RegExp('llamada=' + copia.yo), 'su propia frontera de lo ajeno');
    const suya = x.filter((e) => e.yo === copia.yo && e.texto);
    assert.match(suya[0].texto, /«busca», se está haciendo aparte/);
    await s.pedir('/ask', { prompt: 'otra más', callId: 'c1', fondoMs: 300 });
    assert.doesNotMatch(recibido().pop().texto, /haciendo aparte/, 'se le dice una vez');
    // Cada frase le abre su turno en el backend a la sesión que la piensa.
    const turnos = s.pedidas.filter((p) => p.url === '/telefono/turno').map((p) => p.cuerpo.llamada);
    assert.deepStrictEqual(turnos, ['c1', 'c1', copia.yo, copia.yo]);
    await espera(100);
    assert.ok(recibido().some((e) => e.yo === 'c1' && e.cerrada), 'la que trabajó se cierra');
  } finally { s.parar(); }
});

test('59, puente: colgado antes de acabar, se lo cuenta el backend; contado, no', async function () {
  const s = await servidor();
  const contadas = () => s.pedidas.filter((p) => p.url === '/telefono/trabajo-hecho').map((p) => p.cuerpo.texto);
  try {
    await s.pedir('/ask', { prompt: 'uno tarda 900', callId: 'c2', fondoMs: 200 });
    await s.pedir('/end-session', { callId: 'c2' });
    await espera(1300);
    assert.strictEqual(contadas().length, 1);
    assert.match(contadas()[0], /^eco +uno tarda 900$/);
    const r = await s.pedir('/ask', { prompt: 'dos tarda 500', callId: 'c3', fondoMs: 200 });
    await s.ver('/trabajo/' + r.trabajo + '?espera=3000');
    await s.pedir('/trabajo/' + r.trabajo + '/contado');
    await s.pedir('/end-session', { callId: 'c3' });
    await espera(1700);
    assert.strictEqual(contadas().length, 1);
  } finally { s.parar(); }
});

test('59, puente: un encargo aparte lo hace una copia con los permisos de su frase', async function () {
  const s = await servidor();
  try {
    await s.pedir('/ask', { prompt: 'hola', callId: 'c4' });
    assert.strictEqual((await s.pedir('/trabajo', { callId: 'otra', encargo: 'x' })).success, false);
    const r = await s.pedir('/trabajo', { callId: 'c4', encargo: 'mira los chats', frase: 'mira mis chats y ponme un aviso' });
    const t = await s.ver('/trabajo/' + r.trabajo + '?espera=3000');
    assert.strictEqual(t.bien, true);
    const copia = recibido().find((e) => e.arranca && e.fork);
    const turno = s.pedidas.find((p) => p.url === '/telefono/turno' && p.cuerpo.llamada === copia.yo);
    assert.strictEqual(turno.cuerpo.texto, 'mira mis chats y ponme un aviso');
    assert.match((await s.pedir('/ask', { prompt: 'y tú qué', callId: 'c4' })).response, /y tú qué$/);
  } finally { s.parar(); }
});

test('59, puente: como mucho dos a la vez; el tercero se espera', async function () {
  const s = await servidor();
  try {
    const rs = [];
    for (let i = 0; i < 3; i++) rs.push(await s.pedir('/ask', { prompt: i + ' tarda 1200', callId: 'c5', fondoMs: 100 }));
    assert.deepStrictEqual(rs.map((r) => Boolean(r.enFondo)), [true, true, false]);
    assert.match(rs[2].response, /tarda 1200$/);
  } finally { s.parar(); }
});

test('59, trabajos: uno que falla se dice, y una sola vez', async function () {
  const dichos = [];
  const t = new Trabajos({ contar: async (x) => { dichos.push(x); }, graciaMs: 5 });
  t.nuevo('a', espera(20).then(() => { throw new Error('x'); }));
  t.colgado('a');
  await espera(60);
  assert.strictEqual(dichos.length, 1);
  assert.match(dichos[0], /no ha salido/);
  assert.strictEqual(await t.mirar('nada', 0), null);
  assert.strictEqual(lineaDeVoz('🗣️ VOICE_RESPONSE: **Tres** tazas.\n⏳'), 'Tres tazas.');
});
