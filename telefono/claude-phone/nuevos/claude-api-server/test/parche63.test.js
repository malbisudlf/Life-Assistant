/**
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche63-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const LIMITE = "You've hit your 5-hour limit · resets 3pm (Europe/Madrid)";

test('noPuede, vuelveA, excusa y paraVoz', () => {
  assert.ok(respaldo.noPuede(LIMITE));
  assert.ok(respaldo.noPuede('API Error: 529 overloaded_error'));
  assert.ok(!respaldo.noPuede('No conversation found with session ID'));
  assert.strictEqual(respaldo.vuelveA(LIMITE), '15:00');
  assert.strictEqual(respaldo.vuelveA('resets 12:30am'), '0:30');
  assert.strictEqual(respaldo.vuelveA('resets 12pm'), '12:00');
  assert.strictEqual(respaldo.vuelveA('nada'), null);
  assert.match(respaldo.excusa(LIMITE), /VOICE_RESPONSE: He agotado el cupo de Claude y no vuelve hasta las 15:00, señor\./);
  assert.strictEqual(respaldo.paraVoz('🗣️ VOICE_RESPONSE: Son $& las tres.\n✅ CONFIRMAR: x', false), '🗣️ VOICE_RESPONSE: Son $& las tres.\n✅ CONFIRMAR: x');
  assert.match(respaldo.paraVoz('hola\nseñor', true), /^🗣️ VOICE_RESPONSE: Claude está agotado, .*hola señor$/);
});

test('Codex va sin terminal, sin web y con el MCP que se le da', () => {
  const a = respaldo.argumentos({ sistema: '/s.md', dir: '/d', mcp: { url: 'http://x/mcp/telefono?llamada=c1' }, conocidas: new Set(['apps']) });
  for (const f of ['shell_tool', 'unified_exec', 'apps']) assert.strictEqual(a[a.indexOf(f) - 1], '--disable');
  assert.ok(!a.includes('goals'), 'una función que no conoce no lo deja arrancar');
  assert.ok(!a.includes('code_mode_host'));
  assert.ok(a.includes('web_search="disabled"') && a.includes('read-only'));
  assert.ok(a.includes('mcp_servers.jarvis.url="http://x/mcp/telefono?llamada=c1"'));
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
process.stdin.on('data', (d) => { buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type === 'control_request') continue;
    const dicho = String(l.message.content); apuntar({ claude: dicho });
    di({ type: 'system', subtype: 'init' });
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
      body: JSON.stringify({ prompt, callId: 'c1' }) })).json());
  } finally { p.kill('SIGTERM'); }
  return fs.readFileSync(visto, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

const BIEN = { funciones: 'shell_tool stable true\nunified_exec stable true',
  hace: `di({ type: 'item.completed', item: { type: 'agent_message', text: '🗣️ VOICE_RESPONSE: Soy Codex.' } }); di({ type: 'turn.completed' });` };

test('con Claude agotado contesta Codex, sabe lo hablado, y Claude se entera al volver', async () => {
  const visto = await conPuente('bien', { RESPALDO_CODEX: '1' }, BIEN, async (decir) => {
    assert.match((await decir('buenas')).response, /Soy Claude/);
    const r = await decir('<limite> ¿qué tengo hoy?');
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.response, '🗣️ VOICE_RESPONSE: Claude está agotado, sigo con el suplente. Soy Codex.');
    assert.strictEqual((await decir('<limite> ¿y mañana?')).response, '🗣️ VOICE_RESPONSE: Soy Codex.');
    assert.match((await decir('gracias')).response, /Soy Claude/);
    await decir('otra cosa');
  });
  const codex = visto.filter((x) => x.codex);
  assert.strictEqual(codex.length, 2);
  assert.match(codex[0].codex, /Él: buenas\nTú: .*Soy Claude/);
  assert.strictEqual(codex[0].token, 'de-mentira');
  assert.ok(!codex[0].args.join(' ').includes('de-mentira'), 'el token, nunca en los argumentos');
  assert.ok(codex[0].args.some((a) => a.includes('/mcp/telefono?llamada=c1')));
  const claude = visto.filter((x) => x.claude);
  assert.match(claude[3].claude, /otro asistente atendió.*qué tengo hoy.*y mañana/);
  assert.ok(!/otro asistente/.test(claude[4].claude));
});

test('si Claude ya había usado una herramienta, nadie la repite', async () => {
  const visto = await conPuente('usada', { RESPALDO_CODEX: '1' }, BIEN, async (decir) => {
    assert.match((await decir('<usada> abre el garaje')).response, /hasta las 15:00/);
  });
  assert.ok(!visto.some((x) => x.codex));
});

test('sin terminal que quitarle, si se sale de la lista o si está apagado: se dice qué pasa', async () => {
  const dice = async (decir) => {
    const r = await decir('<limite> hola');
    assert.strictEqual(r.response, '🗣️ VOICE_RESPONSE: He agotado el cupo de Claude y no vuelve hasta las 15:00, señor.');
  };
  const raro = { ...BIEN, hace: `di({ type: 'item.started', item: { type: 'command_execution' } }); setTimeout(() => {}, 5000);` };
  assert.ok(!(await conPuente('sin', { RESPALDO_CODEX: '1' }, { ...BIEN, funciones: 'apps stable true' }, dice)).some((x) => x.codex));
  await conPuente('raro', { RESPALDO_CODEX: '1' }, raro, dice);
  assert.ok(!(await conPuente('apagado', { RESPALDO_CODEX: '0' }, BIEN, dice)).some((x) => x.codex));
});
