/**
 * Parche 67: Qwen, el primer suplente; Codex, el segundo. `node --test test/parche67.test.js` desde
 * claude-api-server/, en Linux y sin red: Claude, Codex, Qwen y el backend son falsos.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const qwen = require('../suplente-qwen');

const RAIZ = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parche67-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const V = (t) => '🗣️ VOICE_RESPONSE: ' + t;
const ID = '11111111-2222-3333-4444-555555555555';

test('finge: lo que solo puede decir quien lo ha mirado o hecho', () => {
  for (const t of ['El grupo está, señor. ¿Qué quiere que diga?', 'Hecho, señor.', 'Sí, señor, lo tengo.', 'He mirado y no hay nadie.', 'Ya está apuntado.',
    'No encuentro a nadie con ese nombre.', 'Listo, señor: a las nueve.', 'Se lo recuerdo mañana a las nueve.', 'Sí, el chat de Ane aparece en su lista.',
    'Señor, luz encendida.', 'Acabo de mandarlo.', 'Lo busco, señor.', 'De acuerdo, apuntado queda.']) assert.ok(qwen.finge(V(t)), t);
  for (const t of ['Mañana tiene dentista a las diez, señor.', '¿Lo apunto para mañana?', 'A su servicio, señor.', '¿Ha encontrado usted las llaves?',
    'Está en casa, señor.', 'Hoy no le queda nada en la agenda.', 'Catorce grados y nubes.', 'De nada, señor.', '¿Qué le digo al grupo?']) assert.ok(!qwen.finge(V(t)), t);
  assert.ok(qwen.finge(V('Un momento, señor.') + '\nEncontré la fiesta del 26.'), 'también fuera de la línea de voz');
  assert.ok(!qwen.finge(V('Lo busco, señor.') + '\n📖 LEER: internet pregunta=x'), 'eso lo hace la llamada');
});

test('sinApoyo: cifras y nombres que no están en lo que sabe', () => {
  const sabe = '[CONTEXTO] Hoy le queda: 18:00 Pádel con Unai. Mañana: 10:00 Dentista; 16:30 Tutoría. 12 grados. [Ahora: viernes, 1 de enero, 21:40] ¿qué tengo?';
  for (const t of ['Mañana, dentista a las diez y tutoría a las cuatro y media: 16:30.', 'Pádel con Unai a las seis, señor.', 'Doce grados, señor.', 'Son las 21:40.',
    'Tiene dos cosas, Señor: dentista y tutoría.', 'Tiene 2 citas.', 'A su servicio, señor.', '¿Lo apunto a las nueve, con Ane?']) assert.deepStrictEqual(qwen.sinApoyo(V(t), sabe), [], t);
  assert.deepStrictEqual(qwen.sinApoyo(V('Tiene Física a las 8:00 y Redes a las 9:30.'), sabe), ['8', 'Física', 'Redes'], 'las 9 son las 21');
  assert.ok(qwen.sinApoyo(V('Pide una topología en Packet Tracer.'), sabe).length);
  assert.deepStrictEqual(qwen.sinApoyo(V('Tiene médico a las dos.'), sabe), ['2']);
  assert.deepStrictEqual(qwen.sinApoyo(V('Tiene médico a las 2:15.'), sabe), ['2', '15']);
  assert.ok(qwen.sinApoyo(V('Tiene cena a las 21:15; miro lo demás.') + '\n⏳ APARTE: x', sabe).length, 'dejar algo aparte no da permiso');
  assert.deepStrictEqual(qwen.sinApoyo(V('El viernes tiene libre, señor.'), sabe), ['nada']);
  assert.deepStrictEqual(qwen.sinApoyo(V('Hoy tiene libre, señor.'), sabe + ' Hoy no le queda nada.'), []);
  assert.ok(qwen.sinApoyo(V('Calcule veintiséis minutos.'), sabe).length);
});

test('duda: lo que quizá no ha mirado nadie', () => {
  for (const t of ['No tiene nada más, señor.', 'No tengo nada apuntado del destino. ¿Quiere que busque en los mensajes?', 'La luz está encendida.']) assert.ok(qwen.duda(V(t)), t);
  for (const t of ['A su servicio, señor.', '¿Qué le digo?', 'Mañana, dentista a las diez.']) assert.ok(!qwen.duda(V(t)), t);
});

test('deOidas: casi nada de lo que dice sale de lo que sabe', () => {
  const sabe = '[CONTEXTO] Mañana: 10:00 Dentista; 16:30 Tutoría. Tiempo: lluvia por la tarde. ¿puedes ver si hay alguien en la sala?';
  assert.ok(qwen.deOidas(V('En la sala hay un sofá, una lámpara y dos sillas vacías.'), sabe));
  for (const t of ['Mañana, dentista a las diez y tutoría por la tarde, con lluvia.', 'A su servicio, señor.', 'Buenas noches, señor.']) assert.ok(!qwen.deOidas(V(t), sabe), t);
});

test('la confirmación es la de la herramienta, y lo que está por confirmar no está hecho', () => {
  assert.strictEqual(qwen.conConfirmacion(V('De acuerdo.') + '\n✅ CONFIRMAR: garaje', [ID]), V('De acuerdo.') + '\n✅ CONFIRMAR: ' + ID);
  assert.strictEqual(qwen.conConfirmacion(V('Hecho, señor, enviado.'), [ID], true), V('De acuerdo.') + '\n✅ CONFIRMAR: ' + ID);
  assert.strictEqual(qwen.conConfirmacion(V('El 3 de marzo.') + '\n✅ CONFIRMAR: ' + ID, [ID], true), V('El 3 de marzo.') + '\n✅ CONFIRMAR: ' + ID);
  assert.strictEqual(qwen.conConfirmacion(V('Está listo. ¿Se lo envío?'), [ID]), V('De acuerdo.') + '\n✅ CONFIRMAR: ' + ID, 'una sola pregunta, la de la llamada');
  assert.strictEqual(qwen.conConfirmacion(V('Son las tres.') + '\n✅ CONFIRMAR: x', []), V('Son las tres.'));
});

test('el catálogo va recortado, en su orden y con a quién pasarle lo demás', () => {
  const cat = ['clima', 'pelis_limpiar', 'agenda'].map((name) => ({ name, description: 'd', inputSchema: { type: 'object' } }));
  const nombres = (x) => x.map((t) => t.function.name);
  assert.deepStrictEqual(nombres(qwen.recortar(cat, '')), ['clima', 'agenda', 'pasar_al_companero']);
  assert.deepStrictEqual(nombres(qwen.recortar(cat, 'todas')), ['clima', 'pelis_limpiar', 'agenda', 'pasar_al_companero']);
});

test('cuándo se calienta: al arrancar qwen o cambiar las instrucciones, y nunca en medio de lo de otro', () => {
  const e = (tarea, mas) => ({ mia: { tarea, ocupada: false }, otras: false, ...mas });
  qwen._poner({ nuestra: null, prefijo: { firma: 'a' } });
  assert.strictEqual(qwen.toca(e(7), null), 'arranque');
  qwen._poner({ nuestra: 7, firmaCaliente: 'a' });
  assert.strictEqual(qwen.toca(e(7), 7), '');
  assert.match(qwen.toca(e(-1), 7), /vuelto a arrancar/);
  assert.strictEqual(qwen.toca(e(9), 7), '', 'otro acaba de usarla: se espera una ronda');
  assert.match(qwen.toca(e(9), 9), /otro/);
  assert.strictEqual(qwen.toca(e(9, { otras: true }), 9), '', 'con alguien trabajando, no');
  qwen._poner({ prefijo: { firma: 'b' } });
  assert.match(qwen.toca(e(7), 7), /RUNBOOK/);
  qwen._poner({ nuestra: null, firmaCaliente: '', prefijo: null });
});

const escuchar = (atender) => new Promise((bien) => {
  const s = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => { b += d; }).on('end', () => atender(req, res, b ? JSON.parse(b) : {}));
  }).listen(0, '127.0.0.1', () => bien({ url: 'http://127.0.0.1:' + s.address().port, cerrar: () => { s.closeAllConnections(); s.close(); } }));
});
const json = (res, x, estado = 200) => { res.writeHead(estado, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };

/** Un puente con todo falso. `piensa(mensajes, n)` es Qwen: { texto } | { usa: [nombre, args] } | 'cuelga' | 'muere'. */
async function conPuente(nombre, { piensa, entorno = {}, ranura = {}, sinQwen = false }, hacer) {
  const casa = path.join(dir, nombre), cwd = path.join(casa, 'trabajo');
  fs.mkdirSync(cwd, { recursive: true });
  const v = { qwen: [], mcp: [], codex: [], calentado: 0, tarea: 100, ocupada: false, ...ranura };
  const q = await escuchar((req, res, b) => {
    if (req.url === '/slots') return json(res, [0, 1, 2].map((id) => ({ id, id_task: id === 2 ? v.tarea : 5, state: id === 2 && v.ocupada ? 1 : 0 })));
    v.tarea++;
    if (!b.stream) { v.calentado++; v.calienta = b; return json(res, { usage: { prompt_tokens: 10 }, timings: { prompt_n: 10 } }); }
    v.qwen.push(b);
    const r = piensa(b.messages, v.qwen.length);
    if (r === 'cuelga') return undefined;
    if (r === 'muere') return res.destroy();
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const di = (delta, fin) => res.write('data: ' + JSON.stringify({ choices: [{ delta, finish_reason: fin || null }] }) + '\n\n');
    if (r.usa) {
      di({ tool_calls: [{ index: 0, id: 'u', function: { name: r.usa[0], arguments: '' } }] });
      di({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(r.usa[1] || {}) } }] });
    } else di({ content: r.texto });
    di({}, r.usa ? 'tool_calls' : 'stop');
    return res.end('data: [DONE]\n\n');
  });
  const lee = { readOnlyHint: true };
  const backend = await escuchar((req, res, b) => {
    if (!req.url.startsWith('/mcp/')) return json(res, req.url === '/telefono/contexto' ? { texto: 'Está en casa.' } : { ok: true });
    if (b.method === 'initialize') return json(res, { result: {} });
    if (b.method === 'tools/list') {
      return json(res, { result: { tools: [['agenda', lee], ['cumpleanos', lee], ['whatsapp_chats', lee], ['garaje'], ['guardar_idea'], ['pelis_limpiar']]
        .map(([name, annotations = {}]) => ({ name, description: 'd', inputSchema: { type: 'object' }, annotations })) } });
    }
    const n = b.params.name;
    v.mcp.push({ url: req.url, nombre: n, args: b.params.arguments, auth: req.headers.authorization });
    const propone = { ok: true, linea_para_la_llamada: '✅ CONFIRMAR: ' + ID, atajo: { decir: 'De acuerdo.', confirmar: ID } };
    const dice = { garaje: propone, whatsapp_chats: { resultados: ['Remo'] }, cumpleanos: { cuando: '3 de marzo' } }[n] || { ok: true };
    return json(res, { result: { content: [{ type: 'text', text: JSON.stringify(dice) }] } });
  });
  const visto = path.join(casa, 'codex.jsonl');
  const guion = (f, cuerpo) => { fs.writeFileSync(path.join(casa, f), `#!${process.execPath}\nconst di = (x) => console.log(JSON.stringify(x));\n${cuerpo}`, { mode: 0o755 }); return path.join(casa, f); };
  const claude = guion('claude', `let buf = ''; process.stdin.on('data', (d) => { buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) { const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (l.type === 'control_request') continue;
    const bien = String(l.message.content).split('[Ahora:').pop().includes('<claude>');
    di({ type: 'system', subtype: 'init' }); di({ type: 'result', is_error: !bien, session_id: 's', result: bien ? '${V('Soy Claude.')}' : "You've hit your 5-hour limit · resets 3pm" }); } });
process.stdin.on('end', () => process.exit(0));`);
  const codex = guion('codex', `if (process.argv[2] === 'features') { console.log('shell_tool stable true\\nunified_exec stable true'); process.exit(0); }
let e = ''; process.stdin.on('data', (d) => { e += d; }).on('end', () => { require('fs').appendFileSync(${JSON.stringify(visto)}, JSON.stringify(e) + '\\n');
  di({ type: 'item.completed', item: { type: 'agent_message', text: '${V('Soy Codex.')}' } }); di({ type: 'turn.completed' }); });`);
  fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), 'runbook');
  fs.writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { j: { type: 'http', url: 'https://x/mcp/telefono', headers: { Authorization: 'Bearer de-mentira' } } } }));
  // La dirección y la clave, del fichero del backend, como en caja.
  fs.mkdirSync(path.join(casa, 'stack'));
  fs.writeFileSync(path.join(casa, 'stack', 'backend.env'), sinQwen ? '' : `OTRA=1\nJACOBO_URL=${q.url}/v1\nJACOBO_CLAVE="k"\n`);
  const registro = path.join(casa, 'log');
  const fd = fs.openSync(registro, 'a');
  const puerto = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const p = spawn(process.execPath, [path.join(RAIZ, 'server.js')], { cwd, stdio: ['ignore', fd, fd], env: { ...process.env, HOME: casa, PORT: String(puerto), HOST: '127.0.0.1',
    CONTEXTO_URL: backend.url, CONTEXTO_TOKEN: '', BITACORA_PATH: path.join(cwd, 'b.json'), CODEX_BIN: codex, CLAUDE_BIN: claude, RESPALDO_AVISO: '0',
    RESPALDO_QWEN_VIGILA_MS: '150', RESPALDO_QWEN_PRIMERO_MS: '1500', RESPALDO_QWEN_ESTADO_MS: '2000', RESPALDO_QWEN_LIBRE_MS: '3000', ...entorno } });
  const url = 'http://127.0.0.1:' + puerto;
  const hasta = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 40)); };
  const post = async (ruta, b) => (await fetch(url + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
  try {
    await hasta(() => /Ready to receive/.test(fs.readFileSync(registro, 'utf8')));
    if (!sinQwen && !v.ocupada) { await hasta(() => v.calentado); await hasta(() => /prefijo caliente/.test(fs.readFileSync(registro, 'utf8'))); }
    await hacer(async (prompt, callId = 'c1') => (await post('/ask', { prompt, callId })).response, v, hasta, () => post('/end-session', { callId: 'c1' }));
  } finally {
    p.kill('SIGTERM');
    q.cerrar();
    backend.cerrar();
    fs.closeSync(fd);
  }
  v.codex = fs.existsSync(visto) ? fs.readFileSync(visto, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  v.log = fs.readFileSync(registro, 'utf8');
  return v;
}
const ultimo = (m) => m[m.length - 1];

test('en caliente contesta Qwen: el MCP de la llamada, el hilo solo crece y nunca en la ranura del chat', async () => {
  const v = await conPuente('bien', { piensa: (m) => (ultimo(m).role === 'tool' ? { texto: V('Nada hoy, señor.') } : { usa: ['agenda', { dias: 1 }] }) }, async (decir) => {
    assert.match(await decir('<claude> buenas'), /Soy Claude/);
    assert.strictEqual(await decir('¿qué tengo hoy?'), V('Nada hoy, señor.'));
    assert.match(await decir('<claude> ya estás'), /Soy Claude/);
    assert.strictEqual(await decir('¿y mañana?'), V('Nada hoy, señor.'));
  });
  assert.strictEqual(v.codex.length, 0);
  assert.deepStrictEqual(v.mcp[0], { url: '/mcp/telefono?llamada=c1', nombre: 'agenda', args: { dias: 1 }, auth: 'Bearer de-mentira' });
  const [a, , c, d] = v.qwen;
  assert.match(a.messages[1].content, /Está en casa[\s\S]*Él: <claude> buenas[\s\S]*¿qué tengo hoy\?/);
  assert.deepStrictEqual(d.messages.slice(0, c.messages.length), c.messages);
  assert.deepStrictEqual(c.messages.slice(0, a.messages.length), a.messages, 'lo de antes no se toca: la ranura sigue caliente');
  assert.match(ultimo(c.messages).content, /Él: <claude> ya estás/);
  assert.match(ultimo(c.messages).content, new RegExp('\\[Hoy es ' + new Date().getFullYear() + '-'), 'con el año');
  assert.doesNotMatch(ultimo(c.messages).content, /Está en casa|buenas/, 'lo que ya sabe no se repite');
  for (const b of [v.calienta, ...v.qwen]) assert.strictEqual(b.id_slot, 2);
  assert.deepStrictEqual(v.calienta.tools, a.tools);
  assert.strictEqual(v.calienta.messages[0].content, a.messages[0].content, 'se calienta justo lo que luego se pide');
  assert.ok(!v.log.includes('de-mentira'));
});

test('al proponer, el atajo; y si además preguntaba algo, se contesta', async () => {
  await conPuente('propone', { piensa: () => ({ usa: ['garaje', {}] }) }, async (decir, v) => {
    assert.strictEqual(await decir('abre el garaje'), V('De acuerdo.') + '\n✅ CONFIRMAR: ' + ID);
    assert.strictEqual(v.qwen.length, 1);
  });
  await conPuente('pregunta', { piensa: (m, n) => [{ usa: ['cumpleanos'] }, { usa: ['garaje'] }, { texto: V('El 3 de marzo.') }][n - 1] }, async (decir) => {
    assert.strictEqual(await decir('¿cuándo es el cumple de Ane? Y abre el garaje'), V('El 3 de marzo.') + '\n✅ CONFIRMAR: ' + ID);
  });
});

test('si dice haberlo mirado sin mirar, se le corrige; si insiste, lo hace Codex', async () => {
  const v = await conPuente('finge', { piensa: (m, n) => [{ texto: V('El grupo está, señor.') }, { usa: ['whatsapp_chats'] }, { texto: V('Es «Remo», señor.') }][n - 1] }, async (decir) => {
    assert.strictEqual(await decir('¿ubicas el grupo de remo?'), V('Es «Remo», señor.'));
  });
  assert.match(ultimo(v.qwen[1].messages).content, /no has usado ninguna herramienta/);
  assert.deepStrictEqual(v.qwen.map((b) => b.tool_choice), [undefined, 'required', undefined], 'y no se le deja otra salida');
  const w = await conPuente('insiste', { piensa: () => ({ texto: V('De acuerdo.') + '\n✅ CONFIRMAR: garaje' }) }, async (decir) => {
    assert.strictEqual(await decir('abre el garaje'), V('Soy Codex.'));
  });
  assert.strictEqual(w.qwen.length, 2);
});

test('si da datos de ningún sitio, no se dicen; si duda y lo repite, sí', async () => {
  const v = await conPuente('datos', { piensa: () => ({ texto: V('Tiene Física a las 8:00, señor.') }) }, async (decir) => {
    assert.strictEqual(await decir('¿qué tengo el viernes?'), V('Soy Codex.'));
  });
  assert.match(v.log, /FRENO: da datos que no salen de ningún sitio \(8, Física\)/);
  const w = await conPuente('duda', { piensa: () => ({ texto: V('La luz está encendida, señor.') }) }, async (decir) => {
    assert.strictEqual(await decir('¿la luz?'), V('La luz está encendida, señor.'));
  });
  assert.match(ultimo(w.qwen[1].messages).content, /repite la respuesta igual/);
});

test('lo que hizo en una frase anterior sí lo puede decir', async () => {
  const a = await conPuente('antes', { piensa: (m, n) => [{ usa: ['guardar_idea'] }, { texto: V('Apuntada, señor.') }][n - 1] || { texto: V('Sí, ya está apuntada.') } }, async (decir) => {
    assert.strictEqual(await decir('apunta una idea'), V('Apuntada, señor.'));
    assert.strictEqual(await decir('¿la has apuntado?'), V('Sí, ya está apuntada.'));
  });
  assert.ok(a.qwen.every((b) => !b.tool_choice));
});

test('frío, ocupado, callado, sin la herramienta o para pensar: Codex, y pronto', async () => {
  const rapido = async (decir, frase = 'hola') => { const t0 = Date.now(); assert.strictEqual(await decir(frase), V('Soy Codex.')); return Date.now() - t0; };
  const nada = () => ({ texto: V('no debería') });
  let v = await conPuente('ocupado', { piensa: nada, ranura: { ocupada: true } }, async (decir) => { assert.ok(await rapido(decir) < 2500); });
  assert.strictEqual(v.qwen.length + v.calentado, 0, 'ni se le pregunta ni se calienta encima de otro');
  v = await conPuente('frio', { piensa: () => ({ texto: V('Ya estoy.') }), entorno: { RESPALDO_QWEN_VIGILA_MS: '60000' } }, async (decir, x, hasta) => {
    x.tarea += 50;                       // otro ha entrado en la ranura
    await rapido(decir);
    await hasta(() => x.calentado === 2);      // y se calienta para la siguiente, sin esperar a la ronda
    await new Promise((r) => setTimeout(r, 100));
    assert.strictEqual(await decir('¿y ahora?'), V('Ya estoy.'));
  });
  assert.match(ultimo(v.qwen[0].messages).content, /Soy Codex/, 'sabe lo que contestó el otro');
  await conPuente('callado', { piensa: () => 'cuelga' }, async (decir, x) => {
    assert.ok(await rapido(decir) < 5000);
    await rapido(decir, '¿y ahora?');
    assert.strictEqual(x.qwen.length, 1, 'esos segundos se pagan una vez, no en cada frase');
  });
  await conPuente('pasa', { piensa: () => ({ usa: ['pasar_al_companero'] }) }, async (decir) => { await rapido(decir); });
  v = await conPuente('no-la-tiene', { piensa: () => ({ usa: ['pelis_limpiar'] }) }, async (decir) => { await rapido(decir); });
  assert.strictEqual(v.qwen.length, 1);
  assert.strictEqual(v.mcp.length, 0);
  v = await conPuente('vueltas', { piensa: () => ({ usa: ['agenda', { dias: 3 }] }) }, async (decir) => { await rapido(decir); });
  assert.strictEqual(v.mcp.length, 1, 'lo mismo no se hace dos veces, y a la tercera se pasa');
  assert.match(ultimo(v.qwen[2].messages).content, /Ya lo habías pedido/);
  v = await conPuente('pensar', { piensa: nada }, async (decir) => { await rapido(decir, 'piénsalo bien, ¿a qué hora salgo?'); });
  assert.strictEqual(v.qwen.length, 0);
  // Apagado: se aprende en la ronda, no en cada frase.
  v = await conPuente('apagado', { piensa: nada, ranura: { ocupada: true }, entorno: { RESPALDO_QWEN_URL: 'http://127.0.0.1:9/v1' } }, async (decir) => { await rapido(decir); });
  assert.match(v.log, /Qwen no: (?:jacobo no contest|Qwen aún no)/);
  v = await conPuente('sin', { piensa: nada, sinQwen: true }, async (decir) => { await rapido(decir); });
  assert.doesNotMatch(v.log, /\[QWEN\]/, 'sin configurar no se nota');
});

test('si ya había cambiado algo y se corta, Codex no lo repite; si solo había mirado, sí sigue', async () => {
  const corta = (h) => (m) => (ultimo(m).role === 'tool' ? 'muere' : { usa: [h] });
  const v = await conPuente('amedias', { piensa: corta('guardar_idea') }, async (decir) => {
    assert.match(await decir('apunta una idea'), /quedado a medias/);
    await decir('¿y eso?');
  });
  assert.strictEqual(v.codex.length, 0);
  assert.match(v.qwen[2].messages[1].content, /quedado a medias/, 'y consta en lo hablado');
  await conPuente('propuesto', { piensa: (m, n) => [{ usa: ['cumpleanos'] }, { usa: ['garaje'] }][n - 1] || 'muere' }, async (decir) => {
    assert.strictEqual(await decir('el cumple de Ane, y abre el garaje'), V('De acuerdo.') + '\n✅ CONFIRMAR: ' + ID);
  });
  await conPuente('mirando', { piensa: corta('agenda') }, async (decir) => { assert.strictEqual(await decir('¿qué tengo?'), V('Soy Codex.')); });
});

test('al colgar se deja la ranura en el prefijo', async () => {
  await conPuente('colgar', { piensa: () => ({ texto: V('Buenas.') }), entorno: { RESPALDO_QWEN_VIGILA_MS: '60000' } }, async (decir, v, hasta, colgar) => {
    await decir('hola');
    await new Promise((r) => setTimeout(r, 100));
    await colgar();
    assert.strictEqual(await decir('hola otra vez', 'c2'), V('Buenas.'), 'se espera a que acabe de dejarla');
    assert.strictEqual(v.calentado, 2);
  });
});
