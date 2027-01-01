/**
 * Parche 63: el suplente. Si Claude no puede pensar (se acabó el cupo de 5 horas, la sesión
 * caducó, la API está caída), el turno de la llamada lo piensa Codex con la suscripción de
 * ChatGPT, como ya hacía el chat escrito (chat/jarvis_claude.py, «El respaldo»).
 *
 * Visto el 2026-12-24 a las 12:57: «You've hit your 5-hour limit · resets 3pm», y lo único que
 * oyó Mikel fue «me ha fallado algo al pensar la respuesta».
 *
 * Las reglas son las de la llamada, no otras: el MISMO MCP del teléfono con su `?llamada=`, así
 * que el backend aplica los mismos frenos y el mismo «sí»; sin terminal (si esta versión de
 * Codex no sabe quitársela, no hay suplente), y cualquier cosa fuera de la lista blanca corta
 * el turno. Se apaga con RESPALDO_CODEX=0.
 */
'use strict';

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
// Parche 67: antes que Codex, el Qwen de jacobo.
const qwen = require('./suplente-qwen');

const CON_CODEX = process.env.RESPALDO_CODEX !== '0';
const ACTIVO = CON_CODEX || qwen.activo();
// El simulador mide lo que contesta el suplente, no el aviso de que es él.
const AVISO = process.env.RESPALDO_AVISO === '0' ? '' : 'Claude está agotado, sigo con el suplente. ';
const BIN = process.env.CODEX_BIN || path.join(os.homedir(), '.local', 'bin', 'codex');
const MODELO = process.env.RESPALDO_CODEX_MODELO ?? 'gpt-6-luna';      // el del chat (JARVIS_CODEX_MODELO)
// La voice-app se cansa a los 30 s: antes de eso hay que haber dicho algo.
const TOPE_MS = parseInt(process.env.RESPALDO_TOPE_MS) || 24 * 1000;
const MAX_DIA = parseInt(process.env.RESPALDO_MAX_DIA) || 60;
const MAX_TURNOS = 8;

const OBLIGATORIAS = ['shell_tool', 'unified_exec'];
// Las mismas que apaga el chat. `code_mode_host` se queda: sin él, el MCP es inalcanzable.
const APAGAR = [...OBLIGATORIAS, 'apps', 'plugins', 'browser_use', 'browser_use_external', 'computer_use',
  'image_generation', 'view_image', 'multi_agent', 'multi_agent_v2', 'hooks', 'goals', 'memories',
  'skill_search', 'tool_suggest', 'in_app_browser', 'in_app_local_automation',
  'skill_mcp_dependency_install', 'remote_plugin', 'sleep_tool'];
const PERMITIDOS = new Set(['agent_message', 'assistant_message', 'reasoning', 'mcp_tool_call', 'error', 'todo_list']);

/** Si el error es de que Claude no puede, y no de lo que se le ha pedido. */
function noPuede(error, clase) {
  // Parche 65: Claude Code clasifica sus errores; el texto solo decide cuando no lo hace.
  if (clase && clase !== 'unknown') {
    return /^(rate_limit|authentication_failed|billing_error|server_error|overloaded|oauth_org_not_allowed)$/.test(clase);
  }
  return new RegExp("(?:hit|reached) your .{0,40}limit|usage limit|out of (?:extra usage|usage credits)|credit balance"
    + "|temporarily limiting|rate.?limit|overloaded|high demand|authenticat|oauth (?:session|token)|not logged in|\\/login"
    + "|unable to connect to (?:api|anthropic)|^connection error|^request timed out|API Error: 5\\d\\d", 'i').test(String(error || '').trim());
}

/** «resets 3pm», «resets 3:30pm» → «15:00», «15:30»; null si no lo dice (o es otro día). */
function vuelveA(error) {
  const m = /resets\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap])m/i.exec(String(error || ''));
  if (!m) return null;
  const h = (parseInt(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return h + ':' + (m[2] || '00');
}

/** Lo que se oye cuando tampoco hay suplente: qué pasa y hasta cuándo. */
function excusa(error) {
  let porque = 'Claude no me contesta ahora mismo. Pruebe en unos minutos';
  if (/(?:hit|reached) your .{0,40}limit|usage limit reached|out of (?:extra usage|usage credits)|credit balance/i.test(error)) {
    const hora = vuelveA(error);
    porque = 'He agotado el cupo de Claude' + (hora ? ' y no vuelve hasta las ' + hora : ' por ahora');
  } else if (/authenticat|oauth|login|logged in/i.test(error)) {
    porque = 'La sesión de Claude en caja ha caducado; hay que entrar y hacer login';
  }
  return '🗣️ VOICE_RESPONSE: ' + porque + ', señor.';
}

/** La respuesta de Codex, con la línea que se oye; la primera vez avisa de quién contesta. */
function paraVoz(texto, primera) {
  const aviso = primera ? AVISO : '';
  const t = String(texto || '').trim();
  if (/VOICE_RESPONSE:/.test(t)) return t.replace(/VOICE_RESPONSE:\s*/, () => 'VOICE_RESPONSE: ' + aviso);
  // Parche 65: sin la línea de voz, las demás marcas (✅ CONFIRMAR…) siguen en la suya: ni se
  // leen en alto ni se pierden.
  const marca = /^\s*(?:✅|📖|🎙|🔊|⏳|🎭|📞|🎯)/u;
  const lineas = t.split('\n');
  const dicho = lineas.filter((l) => !marca.test(l)).join(' ').replace(/\s+/g, ' ').trim().slice(0, 400);
  return ['🗣️ VOICE_RESPONSE: ' + aviso + (dicho || 'De acuerdo.'), ...lineas.filter((l) => marca.test(l)).map((l) => l.trim())].join('\n');
}

/** El MCP del teléfono, del fichero que ya usa Claude en esta llamada; null si no está. */
function mcpDe(fichero) {
  try {
    for (const s of Object.values(JSON.parse(fs.readFileSync(fichero, 'utf8')).mcpServers || {})) {
      const auth = (s.headers || {}).Authorization || '';
      if (/\/mcp\/telefono/.test(s.url || '') && auth.startsWith('Bearer ')) return { url: s.url, token: auth.slice(7) };
    }
  } catch { /* sin él, sin herramientas */ }
  return null;
}

function argumentos({ sistema, dir, mcp, conocidas }) {
  const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '--sandbox', 'read-only', '-C', dir,
    '-c', 'approval_policy="never"', '-c', `model_instructions_file=${JSON.stringify(sistema)}`,
    '-c', 'project_doc_max_bytes=0', '-c', 'history.persistence="none"', '-c', 'web_search="disabled"',
    '-c', 'model_reasoning_effort="low"'];
  for (const f of mcp ? APAGAR : [...APAGAR, 'code_mode_host']) {
    if (OBLIGATORIAS.includes(f) || conocidas.has(f)) args.push('--disable', f);
  }
  if (mcp) {
    args.push('-c', `mcp_servers.jarvis.url=${JSON.stringify(mcp.url)}`,
      '-c', 'mcp_servers.jarvis.bearer_token_env_var="RESPALDO_MCP_TOKEN"',
      '-c', 'mcp_servers.jarvis.default_tools_approval_mode="approve"',
      '-c', 'mcp_servers.jarvis.tool_timeout_sec=20');
  }
  if (MODELO) args.push('-m', MODELO);
  return [...args, '-'];
}

let funciones = null;
function conocidas() {
  if (!funciones) {
    funciones = new Promise((bien) => {
      execFile(BIN, ['features', 'list'], { timeout: 15000 }, (e, salida) => {
        const s = new Set(String(salida || '').split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
        if (e) funciones = null;       // que un tropiezo al arrancar no lo deje fuera para siempre
        bien(s);
      });
    });
  }
  return funciones;
}

let dia = '', usados = 0;
function cupoLibre() {
  const hoy = new Date().toDateString();
  if (hoy !== dia) { dia = hoy; usados = 0; }
  return ++usados <= MAX_DIA;
}

/** Un turno de Codex: su texto, o lanza. */
async function correr(prompt, { sistema, ficheroMcp, topeMs = TOPE_MS, signal }) {
  const lista = await conocidas();
  const faltan = OBLIGATORIAS.filter((f) => !lista.has(f));
  if (faltan.length) throw new Error('no hay forma de quitarle la terminal a Codex (' + faltan.join(', ') + ')');
  if (!cupoLibre()) throw new Error('Codex ya ha hecho sus ' + MAX_DIA + ' turnos de hoy');
  if (signal && signal.aborted) throw new Error('ya ha colgado');
  const mcp = mcpDe(ficheroMcp);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'respaldo-'));
  try {
    return await new Promise((bien, mal) => {
      const env = { ...process.env, CODEX_DISABLE_TELEMETRY: '1', NO_COLOR: '1', ...(mcp ? { RESPALDO_MCP_TOKEN: mcp.token } : {}) };
      const p = spawn(BIN, argumentos({ sistema, dir, mcp, conocidas: lista }), { stdio: ['pipe', 'pipe', 'ignore'], env, cwd: dir });
      let buffer = '', ultimo = '';
      const reloj = setTimeout(() => acabar(new Error('Codex no contestó en ' + topeMs + ' ms')), topeMs);
      function acabar(error) {
        clearTimeout(reloj);
        try { p.kill('SIGKILL'); } catch { /* ya muerto */ }
        if (error) mal(error); else bien(ultimo);
      }
      // Parche 65: si cuelga, Codex no puede seguir y hacer algo que ya nadie espera.
      if (signal) signal.addEventListener('abort', () => acabar(new Error('ha colgado')), { once: true });
      p.on('error', acabar);
      p.on('close', () => acabar(new Error('Codex salió sin terminar')));
      p.stdin.on('error', () => { /* lo cuenta el close */ });
      p.stdout.on('data', (trozo) => {
        buffer += trozo;
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const linea = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          let d;
          try { d = JSON.parse(linea); } catch { continue; }
          const item = (d && d.item) || {};
          const clase = item.type || item.item_type;
          if (clase && !PERMITIDOS.has(clase)) return acabar(new Error('Codex intentó usar ' + clase));
          if (d.type === 'item.completed' && /^(agent|assistant)_message$/.test(clase)) ultimo = String(item.text || '').trim() || ultimo;
          else if (d.type === 'turn.completed') return acabar(ultimo ? null : new Error('Codex no dijo nada'));
          else if (d.type === 'turn.failed' || d.type === 'error') {
            return acabar(new Error(String((d.error && d.error.message) || d.message || 'Codex falló').slice(0, 300)));
          }
        }
      });
      p.stdin.end(prompt);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Lo hablado en cada llamada (el suplente no tiene la sesión de Claude) y lo que ha
// contestado él, que hay que contarle a Claude cuando vuelva.
const llamadas = new Map();
const MAX_LLAMADAS = 20;      // si nadie avisa de que ha colgado, se olvidan las más viejas
const de = (callId) => {
  while (!llamadas.has(callId) && llamadas.size >= MAX_LLAMADAS) llamadas.delete(llamadas.keys().next().value);
  if (!llamadas.has(callId)) llamadas.set(callId, { turnos: [], suplidos: [], n: 0, hilo: [], sabe: 0 });
  return llamadas.get(callId);
};
// Parche 65: visto con el Codex real: a «abre el garaje» contestaba «De acuerdo.» con un id inventado
// («CONFIRMAR: garaje»), sin llamar a la herramienta, y no pasaba nada.
const REGLA = '[Para hacer o proponer algo, llama SIEMPRE antes a su herramienta, también si hay que confirmarlo: '
  + 'es ella quien lo propone. La línea ✅ CONFIRMAR se copia del `linea_para_la_llamada` que devuelva en este turno; '
  + 'sin ese resultado, ni la pongas ni digas «De acuerdo.».]\n';
// Parche 67: la hora que va delante de cada frase no lleva el año. Qwen ponía el de antes y el aviso
// quedaba en el pasado.
const hoy = () => '[Hoy es ' + new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) + '] ';
const limpio = (t) => String(t || '').replace(/[[\]«»]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

/** Claude ha contestado: se apunta, y lo suplido ya lo sabe. */
function apuntar(callId, dicho, respuesta) {
  if (!ACTIVO || !callId) return;
  const l = de(callId);
  l.turnos = [...l.turnos, { dicho: limpio(dicho), respuesta: limpio(respuesta) }].slice(-MAX_TURNOS);
  l.n++;
  l.suplidos = [];
}

function olvidar(callId) {
  const l = llamadas.get(callId);
  llamadas.delete(callId);
  if (l && l.hilo.length) qwen.soltar();
}

// Parche 65: el Codex en marcha de cada sesión, para matarlo al colgar.
const enMarcha = new Map();
function cancelar(sid) {
  const c = enMarcha.get(sid);
  if (c) c.abort();
}

/** Lo que atendió el suplente y Claude aún no sabe, o ''. Se vacía cuando Claude contesta. */
function contar(callId) {
  const l = llamadas.get(callId);
  if (!l || !l.suplidos.length) return '';
  return '[Mientras no podías contestar, otro asistente atendió esto por ti: '
    + l.suplidos.map((t) => '«' + t.dicho + '» → «' + t.respuesta + '»').join('; ')
    + '. Ya está dicho y hecho: no lo repitas.]\n';
}

/**
 * El turno que Claude no ha podido contestar. Nunca lanza: sin suplente, dice qué pasa.
 * `hasta`: la hora límite (la voice-app cuenta desde que preguntó, no desde que falla Claude).
 * Parche 67: primero Qwen y, si no está listo, no sabe o inventa, Codex. `soloCodex`: lo que hay que
 * pensar despacio (Qwen va sin pensar y falla las cuentas) y lo que se hace aparte.
 * @returns {Promise<{response: string, hecho: boolean, quien?: string}>}
 */
async function suplir({ callId, sid = callId, dicho, contexto = '', avisos = '', error, sistema, ficheroMcp, hasta, soloCodex = false }) {
  if (!ACTIVO) return { response: excusa(error), hecho: false };
  const control = new AbortController();
  enMarcha.set(sid, control);
  const l = de(callId);
  const hablado = (turnos) => (turnos.length ? '[Lo hablado en esta llamada]\n'
    + turnos.map((t) => 'Él: ' + t.dicho + '\nTú: ' + t.respuesta).join('\n') + '\n[Fin]\n\n' : '');
  try {
    let texto, quien = 'qwen';
    try {
      if (soloCodex || !qwen.activo()) throw new Error('');
      // Qwen lleva su propio hilo: el contexto, una vez; después, solo lo que contestaron otros.
      const nuevo = !l.hilo.length;
      const mensaje = (nuevo ? contexto : '') + avisos + hablado(nuevo ? l.turnos : l.n > l.sabe ? l.turnos.slice(l.sabe - l.n) : []) + hoy() + dicho;
      const t0 = Date.now();
      const r = await qwen.turno({ hilo: l.hilo, mensaje, mcp: mcpDe(ficheroMcp), hasta, signal: control.signal });
      texto = r.texto;
      l.sabe = l.n + 1;
      console.log('[RESPALDO] Qwen en ' + (Date.now() - t0) + ' ms' + (r.usadas.length ? ', con ' + r.usadas.join(', ') : ''));
    } catch (e) {
      if (e.message) console.warn('[RESPALDO] Qwen no: ' + e.message);
      if (control.signal.aborted) throw e;
      if (e.hecho) {
        // Ya había cambiado algo: otro lo haría dos veces.
        texto = '🗣️ VOICE_RESPONSE: Me he quedado a medias, señor, y no sé si ha llegado a hacerse. Compruébelo antes de repetirlo.';
      } else {
        if (!soloCodex && qwen.activo()) qwen.preparar();
        if (!CON_CODEX) throw new Error('y Codex está apagado');
        quien = 'codex';
        texto = await correr(contexto + avisos + hablado(l.turnos) + REGLA + hoy() + dicho,
          { sistema, ficheroMcp, signal: control.signal, topeMs: hasta ? Math.max(1000, hasta - Date.now()) : TOPE_MS });
      }
    }
    const response = paraVoz(texto, !l.avisado);
    l.avisado = true;
    const turno = { dicho: limpio(dicho), respuesta: limpio(texto) };
    l.turnos = [...l.turnos, turno].slice(-MAX_TURNOS);
    l.n++;
    l.suplidos = [...l.suplidos, turno].slice(-MAX_TURNOS);
    return { response, hecho: true, quien };
  } catch (e) {
    console.warn('[RESPALDO] ' + e.message);
    return { response: excusa(error), hecho: false };
  } finally {
    if (enMarcha.get(sid) === control) enMarcha.delete(sid);
  }
}

if (CON_CODEX) conocidas();

module.exports = { noPuede, vuelveA, excusa, paraVoz, argumentos, suplir, apuntar, olvidar, contar, cancelar, ACTIVO };
