/**
 * Parche 65: el suplente entero. Reutiliza el puente falso del 63, con más averías.
 * Parche 63: con Claude agotado, el turno lo contesta Codex con el MCP de la llamada; sin él,
 * se oye qué pasa y hasta cuándo. `node --test test/parche63.test.js` desde claude-api-server/,
 * en Linux y sin red: Claude y Codex son falsos.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const respaldo = require('../respaldo');

const RAIZ = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche65-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const LIMITE = "You've hit your 5-hour limit · resets 3pm (Europe/Madrid)";

test('noPuede: los mensajes de Claude Code 2.1.358 y lo que no es suyo', () => {
  for (const m of [LIMITE, "You've reached your Fable limit for this week.", 'Credit balance is too low', "You're out of usage credits.",
    'Not logged in · Please run /login', 'Failed to authenticate: OAuth session expired and could not be refreshed',
    'Unable to connect to API (ConnectionRefused)', 'API Error: 529 Overloaded.']) assert.ok(respaldo.noPuede(m), m);
  for (const m of ['Context limit reached · /compact to continue', 'Subagent nesting limit reached', 'Prompt is too long']) assert.ok(!respaldo.noPuede(m), m);
  assert.ok(respaldo.noPuede('lo que sea', 'overloaded') && !respaldo.noPuede('usage limit', 'invalid_request'));
  assert.match(respaldo.excusa('API Error: Server is temporarily limiting requests (not your usage limit)'), /unos minutos/);
});

test('sin línea de voz, la de confirmar no se lee ni se pierde', () => {
  assert.strictEqual(respaldo.paraVoz('De acuerdo.\n✅ CONFIRMAR: abc', false), '🗣️ VOICE_RESPONSE: De acuerdo.\n✅ CONFIRMAR: abc');
});

// El Claude falso falla con el límite cuando la frase lleva <limite>; con <usada>, después de
// haber usado una herramienta. El Codex falso guarda lo que recibe.
async function conPuente(nombre, entorno, codex, hacer) {
  const casa = path.join(dir, nombre), bin = path.join(casa, '.local', 'bin'), cwd = path.join(casa, 'trabajo');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(cwd);
  const visto = path.join(casa, 'visto.jsonl');
  fs.writeFileSync(visto, '');
  const guion = (cuerpo) => `#!${process.execPath}\nconst fs = require('fs');
const apuntar = (x) => fs.appendFileSync(${JSON.stringify(visto)}, JSON.stringify(x) + '\\n');
const di = (x) => console.log(JSON.stringify(x));\n${cuerpo}`;
  fs.writeFileSync(path.join(bin, 'claude'), guion(`let buf = '';
let parado = false;
if (!process.argv.includes('--input-format')) {      // el proceso por turno
  apuntar({ viejo: true });
  di({ type: 'assistant', error: 'rate_limit', message: { content: [{ type: 'text', text: 'x' }] } });
  di({ type: 'result', is_error: true, result: ${JSON.stringify(LIMITE)} });
  process.exit(1);
}
process.stdin.on('data', (d) => { buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type === 'control_request') { if (parado && l.request.subtype === 'interrupt') { parado = false; apuntar({ corte: true }); di({ type: 'result', is_error: true, subtype: 'error_during_execution' }); } continue; }
    const dicho = String(l.message.content); apuntar({ claude: dicho });
    di({ type: 'system', subtype: 'init' });
    if (dicho.includes('<muere>')) process.exit(3);
    if (dicho.includes('<caida>')) { parado = true; for (const n of [1, 2, 3]) di({ type: 'system', subtype: 'api_retry', attempt: n, error: 'overloaded', error_status: 529 }); continue; }
    if (dicho.includes('<usada>')) di({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'garaje', input: {} }] } });
    const mal = /<limite>|<usada>/.test(dicho.split('[Ahora:').pop());   // no lo que se le cuenta
    di({ type: 'result', is_error: mal, session_id: 's1', result: mal ? ${JSON.stringify(LIMITE)} : '🗣️ VOICE_RESPONSE: Soy Claude.' });
  } });
process.stdin.on('end', () => process.exit(0));`), { mode: 0o755 });
  const codexBin = path.join(bin, 'codex');
  fs.writeFileSync(codexBin, guion(`if (process.argv[2] === 'features') { console.log(${JSON.stringify(codex.funciones)}); process.exit(0); }
let e = ''; process.stdin.on('data', (d) => { e += d; }).on('end', () => {
  apuntar({ codex: e, args: process.argv.slice(2), token: process.env.RESPALDO_MCP_TOKEN });
  ${codex.hace} });`), { mode: 0o755 });
  fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), 'runbook');
  fs.writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { j: { type: 'http', url: 'https://x/mcp/telefono', headers: { Authorization: 'Bearer de-mentira' } } } }));
  const puerto = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const p = spawn(process.execPath, [path.join(RAIZ, 'server.js')], { cwd, stdio: 'ignore', env: { ...process.env, HOME: casa, PORT: String(puerto),
    HOST: '127.0.0.1', CONTEXTO_URL: 'http://127.0.0.1:9', CONTEXTO_TOKEN: '', BITACORA_PATH: path.join(cwd, 'b.json'), CODEX_BIN: codexBin, ...entorno } });
  const url = 'http://127.0.0.1:' + puerto;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(url + '/health')).ok) break; } catch { /* aún no */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    await hacer(async (prompt) => (await fetch(url + '/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, callId: 'c1' }) })).json(), url, visto);
  } finally { p.kill('SIGTERM'); }
  return fs.readFileSync(visto, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

const BIEN = { funciones: 'shell_tool stable true\nunified_exec stable true',
  hace: `di({ type: 'item.completed', item: { type: 'agent_message', text: '🗣️ VOICE_RESPONSE: Soy Codex.' } }); di({ type: 'turn.completed' });` };

test('con la API caída no se esperan los diez reintentos: se corta y contesta Codex', async () => {
  const visto = await conPuente('caida', { RESPALDO_CODEX: '1' }, BIEN, async (decir) => {
    assert.match((await decir('<caida> hola')).response, /Soy Codex/);
  });
  assert.ok(visto.some((x) => x.corte), 'el turno de Claude, cortado antes de que conteste otro');
});

test('si la sesión viva ha muerto, el proceso por turno también tiene suplente', async () => {
  const visto = await conPuente('viejo', { RESPALDO_CODEX: '1' }, BIEN, async (decir) => {
    assert.match((await decir('<muere> hola')).response, /Soy Codex/);
  });
  assert.ok(visto.some((x) => x.viejo));
});

test('el aviso de una llamada saliente no gasta Codex ni el «sigo con el suplente»', async () => {
  const visto = await conPuente('saliente', { RESPALDO_CODEX: '1' }, BIEN, async (decir) => {
    await decir('[SYSTEM CONTEXT - DO NOT REPEAT]: You just called the user to tell them: "<limite>". They have answered.');
    assert.match((await decir('<limite> dime')).response, /sigo con el suplente/);
  });
  assert.strictEqual(visto.filter((x) => x.codex).length, 1);
});

test('si cuelga a mitad, Codex muere', async () => {
  const lento = { ...BIEN, hace: `apuntar({ pid: process.pid }); setTimeout(() => {}, 20000);` };
  await conPuente('cuelga', { RESPALDO_CODEX: '1' }, lento, async (decir, url, visto) => {
    const turno = decir('<limite> hola');
    let pid;
    for (let i = 0; i < 100 && !pid; i++) {
      await new Promise((r) => setTimeout(r, 50));
      pid = (/"pid":(\d+)/.exec(fs.readFileSync(visto, 'utf8')) || [])[1];
    }
    assert.ok(pid);
    await fetch(url + '/end-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ callId: 'c1' }) });
    await new Promise((r) => setTimeout(r, 1500));      // por sí solo tardaría 20 s
    assert.throws(() => process.kill(Number(pid), 0), /ESRCH/);
    await turno;
  });
});
