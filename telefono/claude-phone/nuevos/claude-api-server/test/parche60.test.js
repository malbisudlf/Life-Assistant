/**
 * Parche 60: esfuerzo bajo para la charla, alto con «piénsalo bien» y en lo que se hace
 * aparte, y un aviso en el registro si Claude Code no acepta un cambio a media llamada.
 *
 * El Claude falso apunta sus argumentos y todo lo que le llega por stdin, en orden. Se lanza
 * con `node --test test/parche60.test.js` desde claude-api-server/, sin red.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche60-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

function falso(nombre) {
  const recibido = path.join(dir, nombre + '.jsonl');
  // Se llama `claude` y va en su carpeta: server.js lo busca en el PATH (~/.local/bin).
  const casa = path.join(dir, nombre);
  const bin = path.join(casa, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}
const fs = require('fs');
const apuntar = (x) => fs.appendFileSync(${JSON.stringify(recibido)}, JSON.stringify(x) + '\\n');
apuntar({ args: process.argv.slice(2) });
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type === 'control_request') {
      const r = l.request;
      apuntar({ control: r.subtype, valor: r.model || (r.settings || {}).effortLevel });
      const mal = r.model === 'no-existe';
      console.log(JSON.stringify({ type: 'control_response', response: mal
        ? { subtype: 'error', request_id: l.request_id, error: 'modelo desconocido' }
        : { subtype: 'success', request_id: l.request_id } }));
      continue;
    }
    apuntar({ dicho: String(l.message.content).slice(-40) });
    console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
    console.log(JSON.stringify({ type: 'result', subtype: 'success', result: '🗣️ VOICE_RESPONSE: vale', session_id: 's1' }));
  }
});
process.stdin.on('end', () => process.exit(0));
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
    const pedir = async (ruta, cuerpo) => (await fetch(url + ruta, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();
    await hacer(pedir);
    return claude.leer();
  } finally { p.kill('SIGTERM'); }
}

test('la charla va con esfuerzo bajo; «piénsalo bien», con Opus y alto, y luego se vuelve', async () => {
  const visto = await conPuente('charla', {}, async (pedir) => {
    assert.ok((await pedir('/ask', { prompt: '¿llueve hoy?', callId: 'c1' })).success);
    assert.ok((await pedir('/ask', { prompt: 'piénsalo bien, ¿me da tiempo?', callId: 'c1' })).success);
    assert.ok((await pedir('/ask', { prompt: 'vale', callId: 'c1' })).success);
  });
  const { args } = visto[0];
  assert.strictEqual(args[args.indexOf('--effort') + 1], 'low');
  assert.strictEqual(args[args.indexOf('--tools') + 1], '');
  const orden = visto.slice(1).map((x) => x.control ? x.control + ' ' + x.valor : 'dicho');
  assert.deepStrictEqual(orden, ['dicho', 'set_model claude-opus-5-5', 'apply_flag_settings high', 'dicho',
    'set_model claude-sonnet-5-6', 'apply_flag_settings low', 'dicho']);
});

test('CLAUDE_ESFUERZO vacío: como antes del parche', async () => {
  const visto = await conPuente('antes', { CLAUDE_ESFUERZO: '' }, async (pedir) => {
    await pedir('/ask', { prompt: 'piénsalo bien, ¿me da tiempo?', callId: 'c1' });
  });
  assert.ok(!visto[0].args.includes('--effort'));
  assert.ok(!visto.some((x) => x.control === 'apply_flag_settings'));
});

test('un cambio que Claude Code no acepta queda dicho en el registro', async () => {
  const claude = falso('rechazo');
  const { crear } = require('../sesion-viva');
  const avisos = [];
  const deVerdad = console.warn;
  console.warn = (m) => avisos.push(m);
  try {
    const s = crear({ args: [], env: process.env, bin: path.join(claude.casa, '.local', 'bin', 'claude') });
    s.fijarModelo('no-existe');
    assert.match((await s.preguntar('hola')).response, /vale/);
    s.cerrar();
  } finally { console.warn = deVerdad; }
  assert.strictEqual(avisos.length, 1);
  assert.match(avisos[0], /No ha entrado modelo-1: modelo desconocido/);
});
