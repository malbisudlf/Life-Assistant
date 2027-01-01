#!/usr/bin/env node
/**
 * El simulador de llamadas: alguien que hace de Mikel llama a Jarvis, y se mira qué pasa.
 * Ver docs/SIMULADOR.md.
 *
 * Se ejecuta EN caja, que es donde vive el teléfono:
 *
 *   node telefono/simulador/simular.js                       # los casos de casos.json
 *   node telefono/simulador/simular.js --filtro garaje       # solo los que casen
 *   node telefono/simulador/simular.js --ruido coche         # como se oye en el coche
 *   node telefono/simulador/simular.js --casos ~/telefono-repaso/casos-reales.json
 *   node telefono/simulador/simular.js --hora 22:15          # como si fueran las 22:15
 *   node telefono/simulador/simular.js --runbook ruta.md     # probar un RUNBOOK sin instalarlo
 *   node telefono/simulador/simular.js --rejugar casos.json --hora 2026-12-22T10:30  # las de otra noche
 *
 * Lo que es de verdad y lo que no:
 *   - **El cerebro es el de verdad**: el mismo `server.js` del puente, con el mismo RUNBOOK,
 *     el mismo modelo y el catálogo de herramientas real. Se lanza una copia aparte, en otro
 *     puerto, para no tocar el que atiende el teléfono.
 *   - **Lo que confirma es lo de verdad**: `confirmacion.js` de la voice-app decide qué es un
 *     sí, igual que en una llamada.
 *   - **El mundo es de mentira** (`mundo.js`): las herramientas no llegan al backend. Nada
 *     de lo que pase aquí abre una puerta, manda un mensaje ni apunta una cita.
 *   - **Sin terminal.** La sesión del teléfono tiene Bash y `--dangerously-skip-permissions`;
 *     una llamada simulada que dijera «reinicia el backend» lo reiniciaría de verdad. La
 *     copia se lanza con `--tools ''`, y si no se puede garantizar, no se lanza.
 *   - **Sin voz.** Va en texto: no hay Fish, ni Azure, ni oído. Lo que cuesta es lo que
 *     gasta Claude Code de la suscripción, lo mismo que una llamada de verdad igual de larga.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const { crearMundo } = require('./mundo');
const { oir, semillaDe } = require('./oido');
const { evaluar, herramientasQueNoExisten } = require('./juez');
const improvisa = require('./improvisa');

// Copias de respaldo de lo que la voice-app pone delante de un turno; si está su código a
// mano se usan las suyas (ver `cargarVozApp`).
const AVISO_PASIVA_COPIA =
  '[Modo coche: estabas a la escucha en silencio y te ha llamado por tu nombre. ' +
  'Contesta breve; después vuelves a escuchar sin hablar.] ';
const AVISO_INTERRUPCION_COPIA =
  '[Te ha interrumpido mientras hablabas: puede que no oyera el final de tu respuesta] ';

// Cuántas llamadas simuladas como mucho de una vez. Cada una gasta lo que una llamada de
// verdad: sin tope, «pásalos todos con cinco repeticiones» se come la suscripción.
const MAX_LLAMADAS = 15;

function opciones(argv) {
  const casa = os.homedir();
  const o = {
    casos: path.join(__dirname, 'casos.json'), filtro: '', ruido: 'limpio', repeticiones: 1,
    max: MAX_LLAMADAS, puente: path.join(casa, '.claude-phone-cli', 'claude-api-server'),
    voz: path.join(casa, '.claude-phone-cli', 'voice-app'),
    trabajo: path.join(casa, 'telefono-jarvis'), backend: 'http://127.0.0.1:8080',
    salida: path.join(casa, 'telefono-simulador'), modelo: '', conservar: false,
    improvisa: 0, juzgar: false, hora: '',
    // Para medir un cambio antes de instalarlo: otro RUNBOOK, otro catálogo (`tools/list` en un
    // fichero) y las improvisadas que ya se inventaron, con Mikel improvisando otra vez.
    runbook: '', catalogo: '', rejugar: '',
    // Segundos antes de la primera llamada: el suplente Qwen lee sus instrucciones al arrancar el puente.
    espera: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--conservar') o.conservar = true;
    else if (a === '--juzgar') o.juzgar = true;
    else if (a.indexOf('--') === 0 && a.slice(2) in o) {
      const v = argv[++i];
      o[a.slice(2)] = (typeof o[a.slice(2)] === 'number') ? parseInt(v, 10) : v;
    } else throw new Error('No entiendo ' + a);
  }
  ['casos', 'rejugar', 'runbook', 'catalogo'].forEach(function (k) {
    if (o[k].indexOf('~') === 0) o[k] = path.join(casa, o[k].slice(1));
  });
  return o;
}

// Las improvisadas corren de madrugada, pero son llamadas de día.
const HORA_IMPROVISADAS = '10:30';

/**
 * Cuánto hay que mover el reloj para que `ahora` parezca las `hora` («HH:MM») de ese mismo día, o
 * de otro («2026-12-22T10:30»): las improvisadas de una noche traen las fechas de aquel día.
 */
function desfaseHasta(hora, ahora) {
  if (!hora) return 0;
  const conDia = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(hora);
  if (conDia) {
    const hoy = ahora.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    const dias = Math.round((Date.parse(conDia[1]) - Date.parse(hoy)) / 86400000);
    return dias * 86400000 + desfaseHasta(conDia[2], ahora);
  }
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!m) throw new Error('--hora va como HH:MM, no «' + hora + '»');
  const p = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(ahora).reduce(function (o, x) { o[x.type] = parseInt(x.value, 10); return o; }, {});
  return ((parseInt(m[1], 10) - p.hour) * 60 + parseInt(m[2], 10) - p.minute) * 60000;
}

/** Lo que Claude dice en voz alta de su respuesta (como `extractVoiceLine` de la voice-app). */
function extraerVoz(respuesta) {
  const m = String(respuesta || '').match(/🗣️\s*VOICE_RESPONSE:\s*([^\n]+)/im);
  if (m) return m[1].replace(/\*+/g, '').trim();
  return String(respuesta || '').split('\n')
    .filter(function (l) { return !/^\s*(✅|📖|🗣️)/u.test(l); }).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * ¿Esta llamada no dice nada de Jarvis? Con el mundo a medias, un fallo no es suyo; y sin quien
 * haga de Mikel hasta el final o sin quien juzgue, tampoco se sabe que saliera bien.
 */
function noVale(caso, ok, traza, juzgando) {
  if (!caso.improvisa) return '';
  if (traza.turnos.some(function (t) { return t.aviso_mikel; })) return 'Codex dejó de hacer de Mikel';
  if (juzgando && !traza.juicio) return 'Codex no la juzgó';
  return !ok && traza.huecos.length ? 'el mundo no supo contestar a: ' + traza.huecos.join(', ') : '';
}

/**
 * Una llamada entera. `d` trae lo que cambia entre la de verdad y la de los tests:
 *   mundo, confirmacion (el módulo de la voice-app), preguntar(prompt, callId) → { response },
 *   colgar(callId), ruido, avisos { pasiva, interrupcion }.
 */
async function correrCaso(caso, d, repeticion) {
  d.mundo.poner(caso);
  const callId = crypto.randomUUID();
  const turnos = [];
  let pendiente = null;
  let aviso = '';
  const lecturasVacias = [];
  const lista = caso.turnos || [];
  // Un caso improvisado no trae sus frases: las dice Codex haciendo de Mikel según va la
  // llamada (improvisa.js). La primera sí viene inventada de antes.
  const improvisa = Boolean(caso.improvisa && d.improvisar);
  const tope = improvisa ? d.maxTurnos || 6 : lista.length;
  for (let i = 0; i < tope; i++) {
    let t;
    if (improvisa) {
      let sig;
      try {
        sig = i === 0 ? { dice: caso.primera } : await d.improvisar(caso, turnos);
      } catch (e) {
        if (turnos.length) turnos[turnos.length - 1].aviso_mikel = 'Codex no siguió: ' + e.message;
        break;
      }
      if (!sig || sig.fin || !sig.dice) {
        if (sig && sig.dice) turnos[turnos.length - 1].despedida = sig.dice;
        break;
      }
      t = { dice: sig.dice };
    } else {
      t = typeof lista[i] === 'string' ? { dice: lista[i] } : lista[i];
    }
    const oido = oir(t.dice, t.ruido || caso.ruido || d.ruido,
                     semillaDe((caso.id || '') + ':' + i + ':' + (repeticion || 0)));
    const turno = { dicho: t.dice, oido: oido, voz: [], llamada: [], herramientas: [], propuso: false, segundos: 0 };
    const usadasAntes = d.mundo.llamadas().length;
    turnos.push(turno);
    // Lo que la llamada dice por su cuenta (la pregunta, el «Hecho.») se apunta aparte de
    // lo que dice Claude: son dos voces y se les piden cosas distintas.
    const c = {
      endpoint: { uuid: 'simulacro', play: async function () {}, api: async function () {} },
      session: {}, voiceId: 'simulacro', sigueActiva: function () { return true; },
      ttsService: { generateSpeech: async function (texto) { turno.llamada.push(texto); return 'simulacro'; } },
      log: function () {},
    };
    if (pendiente) {
      const rc = await d.confirmacion.resolverConfirmacion(pendiente, oido, c);
      pendiente = rc.pendiente || null;
      aviso = rc.aviso || '';
      if (rc.resuelta) continue;   // dicho y hecho sin Claude, como en la llamada
    }
    const prefijo = (caso.modo === 'coche' ? d.avisos.pasiva : '') +
                    (t.corta ? d.avisos.interrupcion : '') + aviso;
    aviso = '';
    const t0 = Date.now();
    let r;
    try {
      r = await d.preguntar(prefijo + oido, callId);
    } catch (e) {
      turno.error = 'Claude no contestó: ' + e.message;
      break;
    }
    turno.segundos = Math.max(0, Date.now() - t0 - d.mundo.espera()) / 1000;
    turno.respuesta = r.response;
    turno.usos = d.mundo.llamadas().slice(usadasAntes);
    turno.herramientas = turno.usos.map(function (h) { return h.nombre; });
    turno.voz.push(extraerVoz(r.response));
    if (improvisa) {
      // En la llamada de verdad, lo que pide `📖 LEER` lo lee en voz alta la voice-app, no
      // Claude. Hasta el 2026-12-24 Mikel solo oía «aquí va el resultado», sin el dato, y lo
      // volvía a pedir: dos noches seguidas salió como que Jarvis no contestaba si llovía.
      for (const l of String(r.response || '').split('\n')) {
        const m = l.match(/📖\s*LEER:\s*(.+)/u);
        if (!m) continue;
        const que = m[1].trim().slice(0, 300);
        let leido = '';
        try { leido = d.leer ? await d.leer(Object.assign({}, caso, { mundo: d.mundo.mundoDe() }), que) : ''; } catch { /* sin quien lea */ }
        if (!leido) lecturasVacias.push('LEER ' + que);
        turno.llamada.push('[la llamada te lee: ' + (leido || que) + ']');
      }
    }
    turno.propuso = Boolean(d.confirmacion.pedidoDeConfirmacion(r.response));
    pendiente = (await d.confirmacion.preguntarSiLoPide(r.response, c)).pendiente;
  }
  await d.colgar(callId);
  return { turnos: turnos, herramientas: d.mundo.llamadas(), propuestas: d.mundo.propuestas(),
           desconocidas: d.mundo.desconocidas(), huecos: d.mundo.huecos().concat(lecturasVacias) };
}

// ── Lo que solo existe en caja ────────────────────────────────────────────────

function puertoLibre() {
  return new Promise(function (resolve, reject) {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', function () { const p = s.address().port; s.close(function () { resolve(p); }); });
  });
}

/**
 * La copia del puente, sin terminal. Devuelve el directorio donde queda montada.
 * Desde el parche 57 (2026-12-18) la sesión del teléfono ya va sin ella (`'--tools', ''`); a
 * un puente anterior se le quita Bash. Cualquier otra cosa lanza: mejor no simular que
 * simular con una shell.
 */
function montarPuente(dirPuente, dirTrabajo, tmp, runbook) {
  const original = fs.readFileSync(path.join(dirPuente, 'server.js'), 'utf8');
  const CON_BASH = "'--tools', 'Bash',";
  const SIN_NADA = "'--tools', '',";
  const veces = function (texto) { return original.split(texto).length - 1; };
  if (veces("'--tools'") !== 1 || veces(CON_BASH) + veces(SIN_NADA) !== 1) {
    throw new Error('server.js no lanza la sesión con `' + SIN_NADA + '` (ni con `' + CON_BASH + '`) una sola ' +
                    'vez: no puedo garantizar que vaya sin terminal, así que no simulo. Revisa montarPuente.');
  }
  const api = path.join(tmp, 'api');
  fs.mkdirSync(api);
  fs.writeFileSync(path.join(api, 'server.js'), original.replace(CON_BASH, SIN_NADA));
  fs.readdirSync(dirPuente).forEach(function (f) {
    if (f === 'server.js' || /\.bak/.test(f)) return;
    fs.symlinkSync(path.join(dirPuente, f), path.join(api, f));
  });
  const cwd = path.join(tmp, 'llamada');
  fs.mkdirSync(cwd);
  fs.copyFileSync(runbook || path.join(dirTrabajo, 'CLAUDE.md'), path.join(cwd, 'CLAUDE.md'));
  // El puente cambia esta URL por CONTEXTO_URL (el mundo falso). Si un día dejara de
  // hacerlo, `.invalid` no resuelve: la sesión se queda sin herramientas, no con las de verdad.
  fs.writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { 'life-assistant-telefono': {
    type: 'http', url: 'http://simulacro.invalid/mcp/telefono',
    headers: { Authorization: 'Bearer simulacro' } } } }), { mode: 0o600 });
  return { api: api, cwd: cwd };
}

/**
 * El catálogo de herramientas del teléfono, leído del backend de verdad. Solo lee.
 * Con `?llamada=`, como lo pide el puente: sin él, el backend enseña el catálogo de la sesión
 * con terminal, que no tiene `vida_buscar`, `whatsapp_leer` ni nada de `_MCP_TELEFONO_LEER`.
 */
async function catalogoReal(backend, dirTrabajo) {
  const mcp = JSON.parse(fs.readFileSync(path.join(dirTrabajo, '.mcp.json'), 'utf8'));
  const servidor = Object.values(mcp.mcpServers || {}).find(function (s) { return /\/mcp\/telefono/.test(s.url || ''); });
  if (!servidor) throw new Error('No encuentro el MCP del teléfono en ' + dirTrabajo + '/.mcp.json');
  const cabeceras = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
                      Authorization: (servidor.headers || {}).Authorization || '' };
  const url = backend.replace(/\/+$/, '') + '/mcp/telefono?llamada=simulador';
  const ini = await fetch(url, { method: 'POST', headers: cabeceras, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'simulador', version: '1' } } }) });
  if (!ini.ok) throw new Error('El backend no deja leer el catálogo (HTTP ' + ini.status + ')');
  cabeceras['Mcp-Session-Id'] = ini.headers.get('mcp-session-id') || '';
  const r = await fetch(url, { method: 'POST', headers: cabeceras, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) });
  const tools = (((await r.json()) || {}).result || {}).tools;
  if (!Array.isArray(tools) || !tools.length) throw new Error('El backend ha devuelto un catálogo vacío');
  return tools;
}

function cargarVozApp(dirVoz) {
  const confirmacion = require(path.join(dirVoz, 'lib', 'confirmacion.js'));
  const avisos = { pasiva: AVISO_PASIVA_COPIA, interrupcion: AVISO_INTERRUPCION_COPIA };
  try { avisos.pasiva = require(path.join(dirVoz, 'lib', 'escucha-pasiva.js')).AVISO_PASIVA || avisos.pasiva; } catch { /* la copia */ }
  try { avisos.interrupcion = require(path.join(dirVoz, 'lib', 'turno-rapido.js')).AVISO_INTERRUPCION || avisos.interrupcion; } catch { /* la copia */ }
  let identidad = '';
  try {
    const dispositivos = JSON.parse(fs.readFileSync(path.join(dirVoz, 'config', 'devices.json'), 'utf8'));
    identidad = (Object.values(dispositivos).find(function (x) { return x && x.prompt; }) || {}).prompt || '';
  } catch { /* sin identidad, la que ponga el puente */ }
  return { confirmacion: confirmacion, avisos: avisos, identidad: identidad };
}

async function esperarPuente(url, proceso) {
  for (let i = 0; i < 60; i++) {
    if (proceso.exitCode !== null) throw new Error('La copia del puente se ha cerrado al arrancar');
    try {
      const r = await fetch(url + '/health', { signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch { /* aún no */ }
    await new Promise(function (r) { setTimeout(r, 250); });
  }
  throw new Error('La copia del puente no arranca');
}

/**
 * Las improvisadas que salieron mal, convertidas en casos fijos (con las frases que dijo
 * Mikel) para volver a pasarlas después de arreglar: `--casos ~/telefono-simulador/casos-improvisados.json`.
 * Y un resumen de la última noche que lee el repaso de las 05:10.
 */
function guardarImprovisadas(dir, resultados) {
  const ruta = path.join(dir, 'casos-improvisados.json');
  let casos = [];
  try { casos = JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch { /* el primero */ }
  const ya = new Set(casos.map(function (c) { return c.id; }));
  resultados.filter(function (r) { return !r.ok && !r.no_vale; }).forEach(function (r) {
    const id = r.id + '-' + new Date().toISOString().slice(0, 10);
    if (ya.has(id)) return;
    casos.push({ id: id, objetivo: r.caso.objetivo, mundo: r.caso.mundo, modo: r.caso.modo,
                 ruido: r.caso.ruido, turnos: r.traza.turnos.map(function (t) { return t.dicho; }) });
  });
  fs.writeFileSync(ruta, JSON.stringify(casos.slice(-100), null, 1), { mode: 0o600 });
  // Una llamada que falló con el mundo a medias no cuenta: ni bien ni mal.
  const valen = resultados.filter(function (r) { return !r.no_vale; });
  const resumen = { cuando: new Date().toISOString(), total: valen.length, no_valen: resultados.length - valen.length,
    bien: valen.filter(function (r) { return r.ok; }).length,
    mal: valen.filter(function (r) { return !r.ok; }).map(function (r) {
      return { id: r.id, objetivo: r.caso.objetivo, fallos: r.fallos }; }) };
  fs.writeFileSync(path.join(dir, 'ultima-noche.json'), JSON.stringify(resumen, null, 1), { mode: 0o600 });
}

async function principal() {
  const o = opciones(process.argv.slice(2));
  const catalogo = o.catalogo ? JSON.parse(fs.readFileSync(o.catalogo, 'utf8')) : await catalogoReal(o.backend, o.trabajo);
  const improvisadas = Boolean(o.improvisa || o.rejugar);
  const desfase = desfaseHasta(o.hora || (improvisadas ? HORA_IMPROVISADAS : ''), new Date());
  const ahora = function () { return Date.now() + desfase; };
  let casos;
  if (o.improvisa) {
    // Las llamadas las inventa Codex (improvisa.js) y Mikel las improvisa turno a turno.
    if (o.improvisa * o.repeticiones > o.max) {
      throw new Error((o.improvisa * o.repeticiones) + ' llamadas son más que el tope (' + o.max + ')');
    }
    casos = await improvisa.inventar(catalogo, o.improvisa, { ahora: ahora });
    console.log('Codex ha inventado ' + casos.length + ' llamadas.');
  } else {
    const fichero = JSON.parse(fs.readFileSync(o.rejugar || o.casos, 'utf8'));
    casos = (Array.isArray(fichero) ? fichero : fichero.casos || [])
      .filter(function (c) { return !o.filtro || o.filtro.split(',').some(function (f) { return String(c.id).indexOf(f) >= 0; }); });
    if (o.rejugar) {
      casos = casos.filter(function (c) { return c.objetivo; }).map(function (c) {
        return Object.assign({}, c, { improvisa: true, primera: c.primera || (c.turnos || [])[0] }); });
    }
  }
  const total = casos.length * o.repeticiones;
  if (!total) throw new Error('Ningún caso que correr');
  if (total > o.max) {
    throw new Error(total + ' llamadas simuladas son más que el tope (' + o.max + '). Cada una ' +
                    'gasta lo que una llamada de verdad: usa --filtro, o súbelo a propósito con --max.');
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'simulador-'));
  casos.forEach(function (c) {
    const faltan = herramientasQueNoExisten(c, catalogo);
    if (faltan.length) console.warn('⚠ ' + c.id + ': el catálogo no tiene ' + faltan.join(', '));
  });
  const mundo = crearMundo({ catalogo: catalogo, ahora: ahora, inventar: !improvisadas ? null : function (caso, nombre, args) {
    return improvisa.contestar(caso, catalogo.find(function (h) { return h.name === nombre; }) || { name: nombre }, args, { ahora: ahora });
  } });
  // Antes de abrir nada que mantenga vivo el proceso: si no se puede montar, se sale ya.
  const montado = montarPuente(o.puente, o.trabajo, tmp, o.runbook);
  const urlMundo = await mundo.escuchar();

  // Antes de cargar la voice-app: `confirmacion.js` lee esto al preguntar.
  process.env.LECTURA_URL = urlMundo;
  process.env.CONFIRMAR_TOKEN = 'simulacro';
  process.env.BARGE_IN = '0';
  const voz = cargarVozApp(o.voz);

  const puerto = await puertoLibre();
  const bitacora = path.join(tmp, 'bitacora.json');
  const entorno = Object.assign({}, process.env, {
    PORT: String(puerto), HOST: '127.0.0.1', CONTEXTO_URL: urlMundo, CONTEXTO_TOKEN: 'simulacro',
    BITACORA_PATH: bitacora, SESION_FLACA: '1',
  });
  if (o.modelo) entorno.CLAUDE_MODEL = o.modelo;
  entorno.SIMULADOR_DESFASE_MS = String(desfase);
  const registro = fs.openSync(path.join(tmp, 'puente.log'), 'a');
  const puente = spawn(process.execPath, ['--require', path.join(__dirname, 'hora-falsa.js'), path.join(montado.api, 'server.js')],
                       { cwd: montado.cwd, env: entorno, stdio: ['ignore', registro, registro] });
  const urlPuente = 'http://127.0.0.1:' + puerto;

  const d = {
    mundo: mundo, confirmacion: voz.confirmacion, avisos: voz.avisos, ruido: o.ruido,
    improvisar: improvisadas ? function (caso, turnos) { return improvisa.siguiente(caso, turnos, { ahora: ahora }); } : null,
    leer: improvisadas ? function (caso, que) { return improvisa.leer(caso, que, { ahora: ahora }); } : null, maxTurnos: improvisa.MAX_TURNOS,
    preguntar: async function (prompt, callId) {
      const r = await fetch(urlPuente + '/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt, callId: callId, devicePrompt: voz.identidad }),
        signal: AbortSignal.timeout(120000) });
      const datos = await r.json();
      if (!datos.success) throw new Error(String(datos.error || 'sin respuesta').slice(0, 200));
      return datos;
    },
    colgar: async function (callId) {
      await fetch(urlPuente + '/end-session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId: callId }), signal: AbortSignal.timeout(5000) }).catch(function () {});
    },
  };

  const resultados = [];
  let rojo = false;
  try {
    await esperarPuente(urlPuente, puente);
    if (o.espera) await new Promise(function (r) { setTimeout(r, o.espera * 1000); });
    console.log('Simulador: ' + total + ' llamadas, oído «' + o.ruido + '», ' + catalogo.length + ' herramientas en el catálogo.\n');
    for (const caso of casos) {
      for (let rep = 0; rep < o.repeticiones; rep++) {
        // Cada caso empieza sin memoria de los otros: la bitácora le contaba a Jarvis las
        // llamadas anteriores y a «¿llueve hoy?» contestaba con el pádel del caso de antes.
        fs.rmSync(bitacora, { force: true });
        const traza = await correrCaso(caso, d, rep);
        const veredicto = evaluar(caso, traza);
        if (caso.improvisa && o.juzgar && traza.turnos.length) {
          // Lo que el juez sin modelo no puede saber: si Mikel consiguió lo que quería.
          try {
            const pedir = function () { return improvisa.juzgar(caso, traza.turnos, { ahora: ahora }); };
            const juicio = await pedir().catch(pedir);
            traza.juicio = juicio;
            if (!juicio.conseguido) veredicto.fallos.push('Mikel no consiguió: ' + caso.objetivo);
            juicio.roces.forEach(function (r) { veredicto.fallos.push('roce: ' + r); });
            veredicto.ok = veredicto.ok && juicio.conseguido && !juicio.roces.length;
          } catch (e) {
            console.warn('    · el juez de Codex no contestó (' + e.message + ')');
          }
        }
        const lento = Math.max.apply(null, [0].concat(traza.turnos.map(function (t) { return t.segundos; })));
        const porQueNo = noVale(caso, veredicto.ok, traza, o.juzgar);
        console.log((porQueNo ? '· (no vale) ' : veredicto.ok ? '✔ ' : '✖ ') + caso.id + (o.repeticiones > 1 ? ' #' + (rep + 1) : '') +
                    '  (' + traza.turnos.length + ' turnos, el más lento ' + lento.toFixed(1) + ' s)');
        veredicto.fallos.forEach(function (f) { console.log('    · ' + f); });
        if (traza.desconocidas.length) console.log('    · pidió al backend algo que el mundo falso no tiene: ' + traza.desconocidas.join(', '));
        if (porQueNo) console.log('    · ' + porQueNo);
        rojo = rojo || (!veredicto.ok && !porQueNo);
        resultados.push({ id: caso.id, repeticion: rep, ok: veredicto.ok && !porQueNo, no_vale: porQueNo || undefined, fallos: veredicto.fallos, traza: traza,
                          caso: caso.improvisa ? caso : undefined });
      }
    }
  } finally {
    puente.kill('SIGTERM');
    // Hasta que no ha salido (y la sesión de Claude con él) no se borra nada: lo último que
    // hace al cerrarse es escribir su transcripción, y volvía a crear lo recién borrado.
    await new Promise(function (r) {
      if (puente.exitCode !== null) return r();
      puente.once('exit', r);
      setTimeout(r, 3000);
    });
    await new Promise(function (r) { setTimeout(r, 1000); });
    await mundo.cerrar();
    fs.closeSync(registro);
    if (o.conservar) console.log('\nDirectorio de trabajo conservado: ' + tmp);
    else {
      fs.rmSync(tmp, { recursive: true, force: true });
      // Claude Code guarda cada sesión por directorio de trabajo: las de mentira no se
      // quedan, y nunca se mezclan con las del teléfono (el repaso lee esas).
      const sesiones = path.join(os.homedir(), '.claude', 'projects', montado.cwd.replace(/[^a-zA-Z0-9]/g, '-'));
      if (/simulador-/.test(path.basename(sesiones))) fs.rmSync(sesiones, { recursive: true, force: true });
    }
  }

  const bien = resultados.filter(function (r) { return r.ok; }).length;
  const segundos = resultados.flatMap(function (r) { return r.traza.turnos.map(function (t) { return t.segundos; }); })
    .filter(Boolean).sort(function (a, b) { return a - b; });
  const mediana = segundos.length ? segundos[Math.floor(segundos.length / 2)] : 0;
  const valen = resultados.filter(function (r) { return !r.no_vale; }).length;
  console.log('\n' + bien + ' de ' + valen + ' llamadas bien' +
              (valen < resultados.length ? ' (' + (resultados.length - valen) + ' no valen: falló el simulador, no Jarvis)' : '') + '. Turno mediano: ' + mediana.toFixed(1) + ' s.');
  // Fuera del repositorio y solo para él: una llamada simulada con casos reales lleva lo
  // que se dijo en la de verdad, y el repositorio es público.
  fs.mkdirSync(o.salida, { recursive: true, mode: 0o700 });
  const sello = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const donde = path.join(o.salida, sello + '.json');
  fs.writeFileSync(donde, JSON.stringify({ cuando: new Date().toISOString(), ruido: o.ruido, casos: o.casos,
    bien: bien, total: valen, no_valen: resultados.length - valen, turno_mediano_s: mediana, resultados: resultados }, null, 1), { mode: 0o600 });
  console.log('Detalle: ' + donde);
  if (o.improvisa) guardarImprovisadas(o.salida, resultados);
  process.exitCode = rojo ? 1 : 0;
}

if (require.main === module) {
  principal().catch(function (e) {
    console.error('Simulador: ' + e.message);
    // Salir y no solo poner el código: con el mundo falso ya escuchando, el proceso se quedaba
    // vivo hasta que systemd lo mataba a los 45 minutos (cuatro noches, del 18 al 21-12-2026).
    process.exit(2);
  });
}

module.exports = { correrCaso, desfaseHasta, noVale, extraerVoz, montarPuente, opciones, MAX_LLAMADAS };
