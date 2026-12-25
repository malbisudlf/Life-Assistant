/**
 * Parche 64: una sesión que nace con el backend caído (un despliegue justo al descolgar) no se
 * queda sin herramientas ni contexto toda la llamada. `node --test test/parche64.test.js` desde
 * claude-api-server/, en Linux y sin red: Claude y el backend son falsos.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche64-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// Como el de verdad: cada turno empieza con un `system init` que dice cómo están sus MCP, y no
// vuelve a conectar por su cuenta. El MCP «está» cuando existe el fichero MCP_ARRIBA.
const CLAUDE = path.join(dir, 'claude');
fs.writeFileSync(CLAUDE, `#!${process.execPath}
const fs = require('fs');
const di = (x) => console.log(JSON.stringify(x));
let estado = null, buf = '';
const mirar = () => (fs.existsSync(process.env.MCP_ARRIBA) ? 'connected' : 'failed');
process.stdin.on('data', (d) => { buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (l.type === 'control_request') {
      if (l.request.subtype !== 'mcp_reconnect') continue;
      estado = mirar();
      di({ type: 'control_response', response: estado === 'connected'
        ? { subtype: 'success', request_id: l.request_id } : { subtype: 'error', request_id: l.request_id, error: 'ECONNREFUSED' } });
      continue;
    }
    estado = estado || mirar();
    di({ type: 'system', subtype: 'init', mcp_servers: [{ name: 'casa', status: estado }] });
    di({ type: 'result', result: 'VOICE_RESPONSE: ' + estado + ' | ' + l.message.content, session_id: 's' });
  } });
process.stdin.on('end', () => process.exit(0));
`, { mode: 0o755 });

for (const nivel of ['log', 'warn']) console[nivel] = function () {};
process.env.MCP_RECONECTAR_MS = '50';
const sesionViva = require('../sesion-viva');

test('reconecta sola en cuanto el servidor vuelve', async () => {
  const arriba = path.join(dir, 'uno');
  const s = sesionViva.crear({ bin: CLAUDE, args: [], env: { ...process.env, MCP_ARRIBA: arriba } });
  try {
    assert.strictEqual(await s.esperarHerramientas(10), true, 'sin noticias de un fallo, no se espera');
    assert.match((await s.preguntar('hola')).response, /failed/);
    assert.strictEqual(await s.esperarHerramientas(120), false);
    setTimeout(() => fs.writeFileSync(arriba, ''), 100);
    const t0 = Date.now();
    assert.strictEqual(await s.esperarHerramientas(3000), true);
    assert.ok(Date.now() - t0 < 1500);
    assert.match((await s.preguntar('otra')).response, /connected/);
  } finally { s.cerrar(); }
});

test('quien espera no se queda colgado si la sesión muere', async () => {
  const s = sesionViva.crear({ bin: CLAUDE, args: [], env: { ...process.env, MCP_ARRIBA: path.join(dir, 'nunca') } });
  await s.preguntar('hola');
  setTimeout(() => s.cerrar(), 50);
  const t0 = Date.now();
  assert.strictEqual(await s.esperarHerramientas(5000), false);
  assert.ok(Date.now() - t0 < 2000);
});

function puertoLibre() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

test('en la llamada: el contexto que faltó llega con la primera frase, y si no vuelve lo dice', async () => {
  const casa = path.join(dir, 'casa'), arriba = path.join(dir, 'tres');
  fs.mkdirSync(casa);
  const [puerto, puertoBackend] = [await puertoLibre(), await puertoLibre()];
  const url = 'http://127.0.0.1:' + puerto;
  const proc = spawn(process.execPath, [path.join(RAIZ, 'server.js')], {
    cwd: casa, stdio: 'ignore',
    env: { ...process.env, HOME: casa, PORT: String(puerto), CLAUDE_BIN: CLAUDE, MCP_ARRIBA: arriba, ATAJO: '0',
      CONTEXTO_URL: 'http://127.0.0.1:' + puertoBackend, CONTEXTO_TOKEN: 't', HERRAMIENTAS_ESPERA_MS: '300' },
  });
  let backend = null;
  const pedir = async (ruta, cuerpo) => (await fetch(url + ruta, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    assert.strictEqual((await pedir('/precalentar', { callId: 'c1' })).success, true);
    await new Promise((r) => setTimeout(r, 400));
    const antes = (await pedir('/ask', { callId: 'c1', prompt: '¿se ha puesto la alarma?' })).response;
    assert.match(antes, /failed/);
    assert.match(antes, /se está reiniciando/);

    backend = http.createServer((q, r) => { r.setHeader('Content-Type', 'application/json');
      r.end(JSON.stringify(q.url === '/telefono/contexto' ? { texto: 'Alarma: puesta' } : {})); }).listen(puertoBackend, '127.0.0.1');
    fs.writeFileSync(arriba, '');
    const luego = (await pedir('/ask', { callId: 'c1', prompt: '¿y ahora?' })).response;
    assert.match(luego, /connected/);
    assert.match(luego, /Alarma: puesta/);
    assert.doesNotMatch(luego, /reiniciando/);
    assert.doesNotMatch((await pedir('/ask', { callId: 'c1', prompt: 'gracias' })).response, /Alarma: puesta/, 'una vez basta');
  } finally {
    proc.kill();
    if (backend) backend.close();
  }
});
