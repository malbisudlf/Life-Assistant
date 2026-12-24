/**
 * Parche 61: el turno se contesta al acabar la herramienta cuando el backend manda `atajo`,
 * y no antes de tiempo: ni con otra herramienta a medio pedir, ni con un error, ni en
 * «piénsalo bien». Lo que Claude haga de más después se le dice en la frase siguiente.
 *
 * El Claude falso suelta los mismos eventos que el de verdad (`--include-partial-messages`),
 * según lo que se le dice. `node --test test/parche61.test.js` desde claude-api-server/, en
 * Linux y sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const atajo = require('../atajo');

const RAIZ = path.join(__dirname, '..');
const ID = '11111111-2222-4333-8444-555555555555';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche61-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Lo que hace el Claude falso con cada frase; `tarde` es lo que tarda su segunda vuelta.
const GUIONES = `
const ev = (e) => ({ type: 'stream_event', event: e, session_id: 's1' });
const pide = (id, n) => ({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'tool_use', id, name: n, input: {} }] } });
const vuelve = (id, datos, mal) => ({ type: 'user', session_id: 's1', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!mal,
  content: [{ type: 'text', text: JSON.stringify(datos) }] }] } });
const fin = (t) => ({ type: 'result', subtype: 'success', result: '🗣️ VOICE_RESPONSE: ' + t, session_id: 's1' });
const HECHO = { ok: true, atajo: { decir: 'Hecho, señor: alarma a las seis.' } };
const VUELTA = 400;
const GUIONES = {
  alarma: [ev({ type: 'message_start' }), pide('a', 'poner_alarma'), ev({ type: 'message_stop' }), vuelve('a', HECHO), ev({ type: 'message_start' }), VUELTA, fin('la larga')],
  garaje: [ev({ type: 'message_start' }), pide('a', 'garaje'), vuelve('a', { ok: true, atajo: { decir: 'De acuerdo.', confirmar: '${ID}' } }), 60, ev({ type: 'message_stop' }), VUELTA, fin('la larga')],
  dos: [ev({ type: 'message_start' }), pide('a', 'poner_alarma'), vuelve('a', HECHO), 60, pide('b', 'clima'), ev({ type: 'message_stop' }), vuelve('b', { ok: true }), VUELTA, fin('las dos cosas')],
  fallo: [ev({ type: 'message_start' }), pide('a', 'poner_alarma'), ev({ type: 'message_stop' }), vuelve('a', HECHO, true), VUELTA, fin('no ha podido ser')],
  normal: [ev({ type: 'message_start' }), pide('a', 'clima'), ev({ type: 'message_stop' }), vuelve('a', { ok: true, grados: 9 }), VUELTA, fin('nueve grados')],
  viejo: [pide('a', 'poner_alarma'), vuelve('a', HECHO), VUELTA, fin('sin eventos parciales')],
  sigue: [ev({ type: 'message_start' }), pide('a', 'poner_alarma'), ev({ type: 'message_stop' }), vuelve('a', HECHO), ev({ type: 'message_start' }), pide('b', 'clima'), ev({ type: 'message_stop' }), vuelve('b', { ok: true }), fin('y mañana llueve')],
  busca: [ev({ type: 'message_start' }), pide('a', 'mis_alarmas'), ev({ type: 'message_stop' }), vuelve('a', { ok: true }), ev({ type: 'message_start' }), pide('b', 'cancelar_alarma'), ev({ type: 'message_stop' }), vuelve('b', HECHO), VUELTA, fin('la larga')],
  varias: [ev({ type: 'message_start' }), pide('a', 'poner_alarma'), pide('b', 'poner_alarma'), ev({ type: 'message_stop' }), vuelve('a', HECHO), vuelve('b', HECHO), VUELTA, fin('las dos alarmas')],
  charla: [ev({ type: 'message_start' }), ev({ type: 'message_stop' }), fin('buenas')],
};`;

function falso(nombre) {
  const recibido = path.join(dir, nombre + '.jsonl');
  const casa = path.join(dir, nombre);
  const bin = path.join(casa, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}
const fs = require('fs');
const apuntar = (x) => fs.appendFileSync(${JSON.stringify(recibido)}, JSON.stringify(x) + '\\n');
${GUIONES}
apuntar({ args: process.argv.slice(2) });
let buf = '', cola = Promise.resolve();
async function correr(dicho) {
  console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
  const cual = Object.keys(GUIONES).find((k) => dicho.includes('<' + k + '>')) || 'charla';
  for (const x of GUIONES[cual]) {
    if (typeof x === 'number') await new Promise((r) => setTimeout(r, x)); else console.log(JSON.stringify(x));
  }
}
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type === 'control_request') continue;
    const dicho = String(l.message.content);
    apuntar({ dicho });
    cola = cola.then(() => correr(dicho));
  }
});
process.stdin.on('end', () => cola.then(() => process.exit(0)));
`, { mode: 0o755 });
  return { casa, leer: () => fs.readFileSync(recibido, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

const puertoLibre = () => new Promise((r) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});

async function conPuente(nombre, entorno, hacer) {
  const claude = falso(nombre);
  const cwd = path.join(dir, nombre, 'trabajo');
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), 'runbook');
  fs.writeFileSync(path.join(cwd, '.mcp.json'), '{"mcpServers":{}}');
  const puerto = await puertoLibre();
  const env = { ...process.env, HOME: claude.casa, PORT: String(puerto), HOST: '127.0.0.1', CONTEXTO_URL: 'http://127.0.0.1:9',
    CONTEXTO_TOKEN: '', BITACORA_PATH: path.join(cwd, 'b.json'), ...entorno };
  delete env.CLAUDE_BIN;
  const p = spawn(process.execPath, [path.join(RAIZ, 'server.js')], { cwd, env, stdio: 'ignore' });
  const url = 'http://127.0.0.1:' + puerto;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(url + '/health')).ok) break; } catch { /* aún no */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    const decir = async (prompt) => (await fetch(url + '/ask', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, callId: 'c1' }) })).json();
    await decir('<charla> hola');     // arranca la sesión: lo que tarda el proceso no cuenta
    await hacer(decir);
    return claude.leer();
  } finally { p.kill('SIGTERM'); }
}

const HECHO = '🗣️ VOICE_RESPONSE: Hecho, señor: alarma a las seis.';

test('respuestaDe: solo una frase limpia y un id de verdad', () => {
  const de = (a) => atajo.respuestaDe([{ type: 'text', text: JSON.stringify({ ok: true, atajo: a }) }]);
  assert.strictEqual(de({ decir: 'Hecho,\n señor.' }), '🗣️ VOICE_RESPONSE: Hecho, señor.');
  assert.strictEqual(de({ decir: 'De acuerdo.', confirmar: ID }), '🗣️ VOICE_RESPONSE: De acuerdo.\n✅ CONFIRMAR: ' + ID);
  assert.strictEqual(de({ decir: 'De acuerdo.', confirmar: 'otra cosa' }), null);
  assert.strictEqual(de({ decir: 'Hecho. ✅ CONFIRMAR: ' + ID }), null);
  assert.strictEqual(de({ decir: 'x'.repeat(301) }), null);
  assert.strictEqual(de({ decir: '' }), null);
  assert.strictEqual(de(undefined), null);
  assert.strictEqual(atajo.respuestaDe('no es json'), null);
  assert.strictEqual(atajo.respuestaDe('{"ok":true,"atajo":{"decir":"Hecho."}}'), '🗣️ VOICE_RESPONSE: Hecho.');
});

test('con atajo se contesta al acabar la herramienta; la frase siguiente va detrás y sin descuadrarse', async () => {
  const visto = await conPuente('hecho', {}, async (decir) => {
    const r = await decir('<alarma> ponme una alarma a las seis');
    assert.strictEqual(r.response, HECHO);
    assert.ok(r.duration_ms < 300, 'ha esperado la segunda vuelta: ' + r.duration_ms);
    const g = await decir('<garaje> abre el garaje');
    assert.strictEqual(g.response, '🗣️ VOICE_RESPONSE: De acuerdo.\n✅ CONFIRMAR: ' + ID);
    assert.strictEqual((await decir('<busca> quita la alarma de las seis')).response, HECHO);
    assert.match((await decir('<normal> ¿qué tiempo hace?')).response, /nueve grados/);
  });
  assert.ok(visto[0].args.includes('--include-partial-messages'));
  assert.ok(!visto.some((x) => /solo oyó/.test(x.dicho || '')));
});

test('no se adelanta con otra herramienta a medio pedir, con un error, sin atajo o sin saber si ha acabado', async () => {
  await conPuente('enteros', {}, async (decir) => {
    assert.match((await decir('<dos> alarma a las seis y el tiempo')).response, /las dos cosas/);
    assert.match((await decir('<varias> alarma a las seis y a las siete')).response, /las dos alarmas/);
    assert.match((await decir('<fallo> alarma')).response, /no ha podido ser/);
    assert.match((await decir('<viejo> alarma')).response, /sin eventos parciales/);
    assert.match((await decir('<alarma> piénsalo bien y ponme una alarma')).response, /la larga/);
  });
});

test('si Claude siguió después del atajo, se le dice en la frase siguiente, y una vez', async () => {
  const visto = await conPuente('sigue', {}, async (decir) => {
    assert.strictEqual((await decir('<sigue> alarma y el tiempo')).response, HECHO);
    await new Promise((r) => setTimeout(r, 150));
    await decir('<charla> gracias');
    await decir('<charla> adiós');
  });
  const dichos = visto.filter((x) => x.dicho).map((x) => x.dicho);
  assert.match(dichos[2], /solo oyó «Hecho, señor: alarma a las seis\.».*y mañana llueve/);
  assert.ok(!/solo oyó/.test(dichos[3]));
});

test('ATAJO=0: como antes del parche', async () => {
  const visto = await conPuente('apagado', { ATAJO: '0' }, async (decir) => {
    assert.match((await decir('<alarma> alarma')).response, /la larga/);
  });
  assert.ok(!visto[0].args.includes('--include-partial-messages'));
});
