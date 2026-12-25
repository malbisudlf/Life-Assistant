/**
 * Sesión viva: UN proceso de Claude Code por llamada, en vez de uno por turno (parche 19).
 *
 * Hasta aquí cada turno era un `claude -p --resume` nuevo, y arrancarlo costaba ~3,5 s
 * fijos de Node antes de que el modelo empezara a pensar (medido el 2026-10-13, ver
 * «Los parches 15 y 16» en telefono/PARCHES.md del repo de Life Assistant). Con
 * `--input-format stream-json` el proceso se queda abierto leyendo mensajes por stdin y
 * suelta un evento `result` por turno: medido en caja el 2026-10-15, el segundo turno
 * de «responde solo: adiós» bajó de ~8 s a 1,3 s.
 *
 * Lo que no se puede perder respecto al camino viejo:
 *  - **Los mismos argumentos de siempre** (permisos, modelo, --session-id/--resume): la
 *    sesión se guarda en disco igual, así que si el proceso muere a media llamada el
 *    turno siguiente puede seguir por el camino viejo con --resume sin perder el hilo.
 *  - **Un turno colgado no deja la llamada colgada para siempre**: pasado TURNO_MS se
 *    mata el proceso, y lo que esperaba falla (quien llama cae al camino viejo).
 *  - **Nada vivo al colgar**: se cierra en /end-session, y si nadie lo cierra (la
 *    voice-app reiniciada a media llamada), por inactividad.
 *  - **Una sesión que nace sin herramientas no se queda sin ellas** (parche 64): Claude Code
 *    conecta su MCP al arrancar y no lo vuelve a intentar. Si el backend se estaba
 *    reiniciando, la llamada entera iba sin herramientas; aquí se le manda reconectar.
 */

const { spawn } = require('child_process');

const TURNO_MS    = parseInt(process.env.SESION_VIVA_TURNO_MS) || 120 * 1000;
const INACTIVA_MS = parseInt(process.env.SESION_VIVA_INACTIVA_MS) || 10 * 60 * 1000;
const CIERRE_MS   = 5000;
const REINTENTOS  = parseInt(process.env.SESION_VIVA_REINTENTOS) || 3;
const RECONECTAR_MS      = parseInt(process.env.MCP_RECONECTAR_MS) || 1000;
const RECONECTAR_VECES   = 180;

function crear({ args, env, cwd, bin }) {
  const inicio = Date.now();
  const proc = spawn(bin || process.env.CLAUDE_BIN || 'claude', args, {
    stdio: ['pipe', 'pipe', 'pipe'], shell: false, env, cwd,
  });
  const pendientes = [];          // FIFO: Claude contesta los turnos en orden
  const alMorir = [];
  let buffer = '';
  let stderr = '';
  let viva = true;
  let inactividad = null;

  // Parche 64: los servidores MCP que no han conectado, y quien espera a que lo hagan.
  const caidos = new Map();       // nombre -> intentos
  let relojMcp = null;
  let esperanMcp = [];

  function avisarMcp() {
    const estan = esperanMcp;
    esperanMcp = [];
    for (const fn of estan) fn();
  }

  function reconectar() {
    clearTimeout(relojMcp);
    if (!viva || !caidos.size) return;
    for (const [nombre, veces] of caidos) {
      if (veces >= RECONECTAR_VECES) { caidos.delete(nombre); continue; }
      caidos.set(nombre, veces + 1);
      proc.stdin.write(JSON.stringify({
        type: 'control_request', request_id: 'mcp-' + nombre, request: { subtype: 'mcp_reconnect', serverName: nombre },
      }) + '\n');
    }
    relojMcp = setTimeout(reconectar, RECONECTAR_MS);
    if (relojMcp.unref) relojMcp.unref();
  }

  /** Lo que dice cada `system init` de sus servidores: si alguno ha fallado, a por él. */
  function mirarMcp(servidores) {
    let nuevo = false;
    for (const m of Array.isArray(servidores) ? servidores : []) {
      if (!m || !m.name) continue;
      if (m.status !== 'failed') caidos.delete(m.name);
      else if (!caidos.has(m.name)) { caidos.set(m.name, 0); nuevo = true; }
    }
    if (nuevo) {
      console.warn('[SESION-VIVA] Sin herramientas (' + [...caidos.keys()].join(', ') + ' no conecta): se reintenta');
      reconectar();
    }
    if (!caidos.size) avisarMcp();
  }

  /** Espera como mucho `ms` a que las herramientas conecten. Dice si están. */
  function esperarHerramientas(ms) {
    if (!viva || !caidos.size) return Promise.resolve(!caidos.size);
    return new Promise(function (resolve) {
      const reloj = setTimeout(function () { resolve(!caidos.size); }, ms);
      esperanMcp.push(function () { clearTimeout(reloj); resolve(!caidos.size); });
    });
  }

  function morir(motivo) {
    if (!viva) return;
    viva = false;
    clearTimeout(inactividad);
    clearTimeout(relojMcp);
    avisarMcp();
    const error = new Error(motivo + (stderr ? ': ' + stderr.slice(-500) : ''));
    while (pendientes.length) {
      const p = pendientes.shift();
      clearTimeout(p.reloj);
      p.reject(Object.assign(new Error(error.message), { usadas: Boolean(p.usadas) }));
    }
    for (const fn of alMorir) {
      try { fn(); } catch { /* quien escucha no puede tumbar a los demás */ }
    }
  }

  function cerrar() {
    if (!viva) return;
    try { proc.stdin.end(); } catch { /* ya cerrado */ }
    const matar = setTimeout(function () { try { proc.kill('SIGTERM'); } catch { /* ya muerto */ } }, CIERRE_MS);
    if (matar.unref) matar.unref();
    morir('la sesión viva se ha cerrado');
  }

  function reiniciarInactividad() {
    clearTimeout(inactividad);
    inactividad = setTimeout(function () {
      console.log('[SESION-VIVA] Cerrada por inactividad');
      cerrar();
    }, INACTIVA_MS);
    if (inactividad.unref) inactividad.unref();
  }

  /**
   * Parche 61: si el mensaje pidió UNA herramienta, ya está acabado y su resultado ha vuelto, y
   * `p.atajo` saca de él una respuesta, el turno se contesta ahí. Lo que hiciera antes en ese
   * turno (sacar un id, mirar la agenda) da igual: ya lo ha leído. Lo del mensaje acabado
   * importa: Claude Code ejecuta la primera herramienta mientras el modelo aún escribe la
   * segunda (visto: resultado a los 80 ms y otra petición 300 ms después).
   */
  function mirarAtajo(p, evento) {
    if (!p.atajo || p.cortar) return;
    if (evento.type === 'stream_event') {
      const e = evento.event || {};
      if (e.type === 'message_start') { p.escribiendo = true; p.pedidas = 0; }
      else if (e.type === 'message_stop') p.escribiendo = false;
      else return;
    } else {
      const contenido = evento.message && evento.message.content;
      if (!Array.isArray(contenido)) return;
      for (const c of contenido) {
        if (evento.type === 'assistant' && c.type === 'tool_use') {
          p.pedidas++; p.faltan++;
          if (p.adelantado) p.despues++;
        } else if (evento.type === 'user' && c.type === 'tool_result') { p.faltan--; p.resultado = c; }
      }
    }
    if (p.adelantado || p.escribiendo !== false || p.pedidas !== 1 || p.faltan !== 0) return;
    const r = p.resultado;
    p.resultado = null;                 // cada resultado se mira una vez
    if (!r || r.is_error) return;
    let respuesta = null;
    try { respuesta = p.atajo(r.content); } catch { /* sin atajo, la vuelta entera */ }
    if (!respuesta) return;
    p.adelantado = respuesta;
    p.resolve({
      response: respuesta, sessionId: evento.session_id || null, isError: false, cortado: false,
      adelantada: true, duration_ms: Date.now() - p.enviado,
    });
  }

  proc.stdout.on('data', function (trozo) {
    buffer += trozo.toString();
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const linea = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      let evento;
      try { evento = JSON.parse(linea); } catch { continue; }
      // Parche 28: Claude Code suelta un `system init` al empezar cada turno. Así se
      // sabe cuál está en marcha, que es el único que una interrupción puede cortar.
      if (evento.type === 'system' && evento.subtype === 'init') {
        mirarMcp(evento.mcp_servers);
        const p = pendientes.find(function (x) { return !x.empezado; });
        if (p) {
          p.empezado = true;
          if (p.cortar) enviarInterrupcion();
        }
        continue;
      }
      // Parche 64: lo que contesta a una reconexión; si no ha podido, ya va el siguiente intento.
      if (evento.type === 'control_response' && evento.response && String(evento.response.request_id).indexOf('mcp-') === 0) {
        if (evento.response.subtype === 'success' && caidos.delete(evento.response.request_id.slice(4))) {
          console.log('[SESION-VIVA] Herramientas conectadas (' + evento.response.request_id.slice(4) + ')');
          if (!caidos.size) avisarMcp();
        }
        continue;
      }
      // Parche 60: un cambio de modelo o de esfuerzo que no entra no da error en ningún otro
      // sitio, y la llamada se quedaría con el de antes sin que nadie lo supiera.
      if (evento.type === 'control_response' && evento.response && evento.response.subtype === 'error') {
        console.warn('[SESION-VIVA] No ha entrado ' + evento.response.request_id + ': ' +
                     String(evento.response.error || '').slice(0, 200));
        continue;
      }
      // Parche 65: con la API caída, Claude Code reintenta diez veces durante minutos y no da
      // ningún error. Al tercer aviso (~2 s) se corta ese turno, si no ha tocado nada, para que
      // conteste el suplente. Se espera a su `result`: así no puede revivir después y hacerlo dos veces.
      if (evento.type === 'system' && evento.subtype === 'api_retry') {
        const p = pendientes[0];
        if (p && p.rendirse && !p.rendido && !p.usadas && !p.adelantado && !p.cortar && evento.attempt >= REINTENTOS) {
          p.rendido = 'API Error: ' + (evento.error_status || 'sin conexión');
          p.clase = evento.error && evento.error !== 'unknown' ? evento.error : 'server_error';
          enviarInterrupcion();
        }
        continue;
      }
      if (evento.type !== 'result') {
        if (pendientes.length && evento.type === 'assistant' && evento.error) pendientes[0].clase = evento.error;
        // Parche 63: si ya ha tocado algo, nadie puede repetir el turno por él.
        if (pendientes.length && evento.type === 'assistant' && evento.message && Array.isArray(evento.message.content)
            && evento.message.content.some(function (c) { return c.type === 'tool_use'; })) pendientes[0].usadas = true;
        if (pendientes.length) mirarAtajo(pendientes[0], evento);
        continue;
      }
      const p = pendientes.shift();
      if (!p) continue;
      clearTimeout(p.reloj);
      if (p.adelantado) {
        // Parche 61: ya se contestó al acabar la herramienta; esto no lo oye nadie.
        try {
          if (p.alAcabar) p.alAcabar({ dicho: p.adelantado, final: String(evento.result || ''), despues: p.despues,
            duration_ms: Date.now() - p.enviado });
        } catch { /* lo ya contestado, contestado está */ }
        continue;
      }
      p.resolve({
        response: String((evento.is_error && p.rendido) || evento.result || ''),
        clase: evento.is_error ? p.clase : undefined,
        sessionId: evento.session_id || null,
        isError: Boolean(evento.is_error),
        cortado: Boolean(p.cortar),
        usadas: Boolean(p.usadas),
        duration_ms: Date.now() - p.enviado,
      });
    }
  });
  proc.stderr.on('data', function (trozo) {
    stderr = (stderr + trozo.toString()).slice(-4000);
  });
  proc.on('error', function (e) { morir('no se pudo lanzar claude (' + e.message + ')'); });
  proc.on('close', function (code) { morir('claude se cerró (código ' + code + ')'); });
  proc.stdin.on('error', function () { /* lo cuenta el close */ });

  // Parche 59: `topeMs` para lo que puede seguir aparte, que tarda más que un turno.
  // Parche 61: `atajo(contenido del resultado)` da la respuesta sin otra vuelta, o null;
  // `alAcabar` recibe lo que Claude escribió después. Pide `--include-partial-messages`: sin
  // esos eventos no se sabe cuándo acaba el mensaje y no hay atajo (se espera, como antes).
  function preguntar(texto, o) {
    const tope = (o && o.topeMs) || TURNO_MS;
    if (!viva) return Promise.reject(new Error('la sesión viva ya no está'));
    reiniciarInactividad();
    return new Promise(function (resolve, reject) {
      const p = { resolve, reject, enviado: Date.now(), atajo: o && o.atajo, alAcabar: o && o.alAcabar, rendirse: Boolean(o && o.rendirse),
        pedidas: 0, faltan: 0, despues: 0 };
      p.reloj = setTimeout(function () {
        console.warn('[SESION-VIVA] Turno sin respuesta en ' + tope + ' ms: se mata');
        try { proc.kill('SIGTERM'); } catch { /* ya muerto */ }
        morir('turno sin respuesta en ' + tope + ' ms');
      }, tope);
      pendientes.push(p);
      proc.stdin.write(JSON.stringify({
        type: 'user', message: { role: 'user', content: String(texto) },
      }) + '\n');
    });
  }

  // Parche 34: cambia de modelo para los turnos siguientes (se manda por stdin, así que
  // va en orden con las preguntas).
  let controles = 0;
  function fijarModelo(modelo) {
    if (!viva) return;
    proc.stdin.write(JSON.stringify({
      type: 'control_request', request_id: 'modelo-' + (++controles), request: { subtype: 'set_model', model: modelo },
    }) + '\n');
  }

  /** Parche 60: lo mismo con el esfuerzo (low, medium, high…), también en orden. */
  function fijarEsfuerzo(esfuerzo) {
    if (!viva) return;
    proc.stdin.write(JSON.stringify({
      type: 'control_request', request_id: 'esfuerzo-' + (++controles),
      request: { subtype: 'apply_flag_settings', settings: { effortLevel: esfuerzo } },
    }) + '\n');
  }

  let cortes = 0;
  function enviarInterrupcion() {
    proc.stdin.write(JSON.stringify({
      type: 'control_request', request_id: 'corta-' + (++cortes), request: { subtype: 'interrupt' },
    }) + '\n');
  }

  /**
   * Parche 28: corta el turno en curso, que suelta igualmente su `result` (con error),
   * así que la FIFO no se descuadra, y lo ya enviado se queda en la conversación. Si
   * el turno aún no ha empezado, se corta en cuanto empiece: interrumpir antes no hace
   * nada y el turno correría entero. Devuelve false si no hay nada que cortar.
   */
  function interrumpir() {
    const p = pendientes[0];
    if (!viva || !p || p.cortar) return false;
    p.cortar = true;
    if (p.empezado) enviarInterrupcion();
    return true;
  }

  reiniciarInactividad();
  return {
    preguntar,
    interrumpir,
    fijarModelo,
    fijarEsfuerzo,
    esperarHerramientas,
    cerrar,
    alMorir: function (fn) { alMorir.push(fn); },
    get viva() { return viva; },
    get edad_ms() { return Date.now() - inicio; },
  };
}

module.exports = { crear, TURNO_MS, INACTIVA_MS };
