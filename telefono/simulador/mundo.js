/**
 * El mundo falso del simulador: lo que la sesión de Claude del teléfono cree que es el
 * backend. Ver docs/SIMULADOR.md.
 *
 * Sirve lo mismo que le pide el puente y la llamada al backend de verdad:
 *   POST /mcp/telefono            el MCP del teléfono (initialize, tools/list, tools/call)
 *   GET  /telefono/contexto       lo ya mirado al descolgar
 *   POST /telefono/turno          el aviso de cada frase (parche 57)
 *   GET  /telefono/confirmar/:id  la pregunta de una propuesta
 *   POST /telefono/confirmar/:id  el sí o el no
 *
 * **Nada de aquí sale de este proceso.** Es la razón de que exista: una llamada simulada
 * que dice «abre el garaje» o «dile a Ane que llego tarde» tiene que poder decir que sí
 * sin que se abra nada ni salga ningún mensaje. Las herramientas contestan lo que diga el
 * caso (`mundo`) y lo que guardan se queda guardado (`estado.js`). Lo que nadie ha previsto se
 * lo inventa quien haga de Mikel (`inventar`), y si no hay quien, un `{"ok": true}` vacío que
 * queda apuntado en `huecos`: con un mundo a medias, el fallo no es de Jarvis.
 *
 * El catálogo de herramientas SÍ es el de verdad (nombres, descripciones y parámetros):
 * lo pide `simular.js` al backend una vez, solo para leerlo, y se lo pasa aquí.
 */
'use strict';

const http = require('http');
const crypto = require('crypto');
const { crearEstado, describir, preguntaDe, GUARDAN, LISTAS } = require('./estado');
// Cómo contesta la herramienta de verdad, con un ejemplo inventado. Un `clima` sin la lluvia o un
// `jellyfin_seguir` con otras claves prueba un Jarvis que no existe: el de verdad sí las tiene.
// Que siga siendo así lo mira tests/backend/test_simulador_formas.py.
const FORMAS = require('./formas.json');

// Las que el backend no hace sin un sí (ver «Qué pide permiso» en docs/JARVIS.md y el
// final de telefono/RUNBOOK.md). Un caso puede cambiarlas con `se_confirma`.
const SE_CONFIRMAN = ['whatsapp_enviar', 'whatsapp_programar', 'encargos_lote', 'borrar_idea', 'pelis_borrar',
  'pelis_limpiar', 'series_borrar', 'garaje', 'llamar_a_alguien', 'caja_reiniciar', 'reflejo_activar'];

// La misma nota que `_proponer_en_movil` en backend/main.py: es parte de lo que Claude
// lee, así que es parte de lo que se prueba. Si cambia allí, cambia aquí.
const NOTA_PROPUESTA =
  'NO está hecho. Pon linea_para_la_llamada tal cual en tu respuesta: la llamada se lo ' +
  'pregunta en una frase y él contesta sí o no hablando. En VOICE_RESPONSE di SOLO «De ' +
  'acuerdo.» (si en la misma frase preguntaba otra cosa, la respuesta a eso antes): no repitas lo que se hará ni le pidas que confirme, que eso ya lo dice la ' +
  'llamada. Un sí hablado vale, no le mandes al móvil. Tú no confirmas nada.';

const CONTEXTO_POR_DEFECTO =
  'Hoy no le queda nada en la agenda. Mañana: nada apuntado. Tiempo: 14 grados y nubes. ' +
  'Sin tareas que venzan hoy. Está en casa.';

// A una llamada improvisada le inventan la agenda en `mundo`: con el contexto de arriba, Jarvis
// leía «no le queda nada» al descolgar y luego otra cosa en la herramienta, y dudaba en alto.
const CONTEXTO_IMPROVISADA =
  'La agenda, las tareas y el tiempo no se han podido mirar al descolgar: míralo con sus herramientas.';

/** ¿Lo que trae el caso para esta herramienta es algo que la de verdad no contestaría? */
function otraForma(nombre, preparado) {
  const forma = FORMAS[nombre];
  if (!forma || preparado === undefined) return false;
  return !preparado || typeof preparado !== 'object' ||
         !forma.claves.every(function (k) { return k in preparado; });
}

/**
 * El atajo del parche 61, como `atajo_sacar` y `atajo_poner` de backend/llamada.py: lo que se
 * dice en cuanto acaba la herramienta. Si cambia allí, cambia aquí. Los argumentos los trae el
 * catálogo de verdad; con un backend anterior no los hay y esto no hace nada.
 */
function sacarAtajo(args) {
  const pedido = {};
  ['decir_al_acabar', 'es_todo'].forEach(function (k) {
    if (k in args) { pedido[k] = args[k]; delete args[k]; }
  });
  return pedido;
}

function ponerAtajo(nombre, pedido, resultado) {
  if (!resultado || typeof resultado !== 'object' || resultado.ok !== true || resultado.hecho === false ||
      ['error', 'motivo', 'aviso', 'sin_confirmar', 'ya_estaba'].some(function (k) { return resultado[k]; })) return resultado;
  const todo = String(pedido.es_todo) === 'true';
  let atajo = null;
  if (resultado.linea_para_la_llamada) {
    if (todo || pedido.decir_al_acabar) atajo = { decir: 'De acuerdo.', confirmar: resultado.id };
  } else if (nombre === 'parking_deusto') {
    const f = String(resultado.frase || '');
    if (todo && f) atajo = { decir: 'Señor, ' + f.charAt(0).toLowerCase() + f.slice(1) };
  } else if (typeof pedido.decir_al_acabar === 'string' && pedido.decir_al_acabar.trim()) {
    atajo = { decir: pedido.decir_al_acabar.trim() };
  }
  return atajo ? Object.assign({}, resultado, { atajo: atajo }) : resultado;
}

function leerCuerpo(req) {
  return new Promise(function (resolve) {
    const trozos = [];
    let total = 0;
    req.on('data', function (t) { total += t.length; if (total < 1e6) trozos.push(t); });
    req.on('end', function () {
      try { resolve(JSON.parse(Buffer.concat(trozos).toString('utf8') || '{}')); } catch { resolve({}); }
    });
    req.on('error', function () { resolve({}); });
  });
}

function crearMundo(opciones) {
  const catalogo = (opciones && opciones.catalogo) || [];
  const ahora = (opciones && opciones.ahora) || Date.now;      // el reloj de la llamada (`--hora`)
  const inventar = (opciones && opciones.inventar) || null;    // (caso, nombre, args, llamadas) → objeto
  let caso = {};
  let llamadas = [];        // { nombre, args }
  let propuestas = {};      // id → { herramienta, args, frase, respuesta }
  let desconocidas = [];    // rutas que nadie esperaba: algo que el simulador no cubre
  let huecos = [];          // herramientas a las que el mundo no supo qué contestar
  let esperaMs = 0;         // lo que tardó en inventarse el mundo: no es tiempo de Jarvis
  let inventadas = {};      // «herramienta {argumentos}» → lo inventado sobre la marcha
  let estado = crearEstado({}, ahora);

  function poner(nuevo) {
    caso = nuevo || {};
    llamadas = [];
    propuestas = {};
    desconocidas = [];
    huecos = [];
    esperaMs = 0;
    inventadas = {};
    estado = crearEstado(caso.mundo, ahora);
  }

  /** Lo que contesta una herramienta. Devuelve { resultado, error }. */
  function usar(nombre, args) {
    llamadas.push({ nombre: nombre, args: args });
    let preparado = (caso.mundo || {})[nombre];
    // «Según lo que pida»: [[patrón sobre los argumentos, respuesta], …], y gana el primero.
    if (preparado && Array.isArray(preparado._segun)) {
      const pedido = JSON.stringify(args || {});
      preparado = (preparado._segun.find(function (x) { return new RegExp(x[0], 'i').test(pedido); }) || [])[1];
    }
    if (preparado && typeof preparado === 'object' && preparado._error) {
      return { error: String(preparado._error) };
    }
    // Lo que se confirma se propone SIEMPRE, traiga el caso lo que traiga: las improvisadas
    // venían con `whatsapp_enviar: {enviado: true}` y probaban algo que en una llamada no pasa.
    const confirman = caso.se_confirma || SE_CONFIRMAN;
    if (confirman.indexOf(nombre) >= 0) {
      const id = crypto.randomUUID();
      const frase = ((caso.frases || {})[nombre]) || describir(nombre, args, caso.mundo, estado.hoy()) ||
                    (nombre + ' ' + JSON.stringify(args));
      propuestas[id] = { herramienta: nombre, args: args, frase: frase, respuesta: null };
      return { resultado: { ok: true, estado: 'pendiente_en_el_movil', id: id, canal: 'ninguno',
                            lo_que_se_hara: frase, linea_para_la_llamada: '✅ CONFIRMAR: ' + id,
                            nota: NOTA_PROPUESTA } };
    }
    // En un caso escrito a mano manda lo escrito. En uno improvisado, lo que guarda y lo que
    // lista lo contesta la memoria del mundo: quien lo inventó no sabía qué iba a pedir Jarvis.
    // Un «no se ha podido» sí se respeta: es a propósito.
    const adrede = preparado && typeof preparado === 'object' && preparado.ok === false;
    const deMemoria = GUARDAN.indexOf(nombre) >= 0 || nombre in LISTAS;
    if (preparado !== undefined && (adrede || !caso.objetivo)) return { resultado: preparado };
    if (deMemoria) return { resultado: estado.usar(nombre, args) };
    if (otraForma(nombre, preparado)) return { resultado: preparado, hueco: true };
    if (preparado !== undefined) return { resultado: preparado };
    return { resultado: { ok: true }, hueco: true };
  }

  /** Lo mismo, y a lo que el caso no previó le busca una respuesta que cuadre con lo demás. */
  async function usarOInventar(nombre, args) {
    const r = usar(nombre, args);
    if (!r.hueco || !caso.objetivo) return r;
    // La misma pregunta, la misma respuesta; el tiempo de mañana no es el de hoy.
    const clave = nombre + ' ' + JSON.stringify(args || {});
    if (inventadas[clave]) return { resultado: inventadas[clave] };
    if (inventar) {
      const t0 = Date.now();
      try {
        const resultado = await inventar(caso, nombre, args, llamadas);
        if (resultado && typeof resultado === 'object') {
          inventadas[clave] = resultado;
          caso = Object.assign({}, caso, { mundo: Object.assign({}, caso.mundo, { [clave]: resultado }) });
          return { resultado: resultado };
        }
      } catch { /* sin quien lo invente: un hueco */ } finally { esperaMs += Date.now() - t0; }
    }
    huecos.push(nombre);
    return r;
  }

  async function rpc(cuerpo) {
    const id = cuerpo.id;
    const metodo = cuerpo.method;
    if (metodo === 'initialize') {
      return { cabeceras: { 'Mcp-Session-Id': 'simulacro' },
               json: { jsonrpc: '2.0', id: id, result: {
                 protocolVersion: (cuerpo.params || {}).protocolVersion || '2025-03-26',
                 capabilities: { tools: {} },
                 serverInfo: { name: 'life-assistant-jarvis-telefono', version: '1.0' } } } };
    }
    if (typeof metodo === 'string' && metodo.indexOf('notifications/') === 0) return { estado: 204 };
    if (metodo === 'ping') return { json: { jsonrpc: '2.0', id: id, result: {} } };
    if (metodo === 'tools/list') return { json: { jsonrpc: '2.0', id: id, result: { tools: catalogo } } };
    if (metodo === 'tools/call') {
      const p = cuerpo.params || {};
      const nombre = String(p.name || '');
      const args = (p.arguments && typeof p.arguments === 'object') ? p.arguments : {};
      if (catalogo.length && !catalogo.some(function (h) { return h.name === nombre; })) {
        return { json: { jsonrpc: '2.0', id: id, error: { code: -32602, message: 'Herramienta desconocida: ' + nombre } } };
      }
      const pedido = sacarAtajo(args);
      const r = await usarOInventar(nombre, args);
      if (r.error) {
        return { json: { jsonrpc: '2.0', id: id, result: { isError: true, content: [{ type: 'text', text: r.error }] } } };
      }
      return { json: { jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: JSON.stringify(ponerAtajo(nombre, pedido, r.resultado)) }] } } };
    }
    return { json: { jsonrpc: '2.0', id: id, error: { code: -32601, message: 'Método desconocido: ' + metodo } } };
  }

  async function atender(req, res) {
    const ruta = (req.url || '').split('?')[0];
    function responder(estado, json, cabeceras) {
      res.writeHead(estado, Object.assign({ 'Content-Type': 'application/json' }, cabeceras || {}));
      res.end(json === undefined ? '' : JSON.stringify(json));
    }
    if (ruta === '/mcp/telefono' && req.method === 'POST') {
      const r = await rpc(await leerCuerpo(req));
      return responder(r.estado || 200, r.json, r.cabeceras);
    }
    if (ruta === '/mcp/telefono') return responder(405, { error: 'solo POST' });
    if (ruta === '/telefono/contexto' && req.method === 'GET') {
      return responder(200, { texto: caso.contexto || (caso.objetivo ? CONTEXTO_IMPROVISADA : CONTEXTO_POR_DEFECTO) });
    }
    // El puente avisa de cada frase antes de pensarla (parche 57): aquí no hay frontera que
    // aplicar, porque nada de lo que contesta el mundo falso lo ha escrito otra persona.
    if (ruta === '/telefono/turno' && req.method === 'POST') {
      await leerCuerpo(req);
      return responder(200, { ok: true });
    }
    const m = ruta.match(/^\/telefono\/confirmar\/([0-9a-f-]{36})$/);
    if (m) {
      const p = propuestas[m[1]];
      if (!p) return responder(200, { ok: false, motivo: 'Esa propuesta no existe.', frase: 'Esa propuesta no existe.' });
      if (req.method === 'GET') {
        return responder(200, { ok: true, frase: p.frase,
          pregunta: (caso.preguntas || {})[p.herramienta] || preguntaDe(p.herramienta, p.frase) || '¿Lo hago?' });
      }
      const cuerpo = await leerCuerpo(req);
      p.respuesta = cuerpo.respuesta === 'si' ? 'si' : 'no';
      if (p.respuesta === 'si' && p.herramienta === 'whatsapp_programar') {
        estado.guardar('programados', Object.assign({ id: m[1], estado: 'pendiente' }, p.args));
      }
      return responder(200, { ok: true, hecho: true, frase: p.respuesta === 'si' ? 'Hecho.' : 'Vale, no lo hago.' });
    }
    desconocidas.push(req.method + ' ' + ruta);
    return responder(404, { error: 'El mundo falso no tiene ' + ruta });
  }

  const servidor = http.createServer(function (req, res) {
    atender(req, res).catch(function (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    });
  });

  return {
    poner: poner,
    usar: usar,
    rpc: rpc,
    llamadas: function () { return llamadas.slice(); },
    propuestas: function () { return Object.keys(propuestas).map(function (id) { return Object.assign({ id: id }, propuestas[id]); }); },
    desconocidas: function () { return desconocidas.slice(); },
    huecos: function () { return huecos.slice(); },
    /** Cuánto se ha tardado en inventar desde la última vez que se preguntó. */
    espera: function () { const ms = esperaMs; esperaMs = 0; return ms; },
    mundoDe: function () { return caso.mundo || {}; },
    escuchar: function () {
      return new Promise(function (resolve, reject) {
        servidor.once('error', reject);
        // Solo en la propia máquina: es un backend de mentira, sin credencial.
        servidor.listen(0, '127.0.0.1', function () { resolve('http://127.0.0.1:' + servidor.address().port); });
      });
    },
    cerrar: function () { return new Promise(function (resolve) { servidor.close(function () { resolve(); }); }); },
  };
}

module.exports = { crearMundo, FORMAS, SE_CONFIRMAN, NOTA_PROPUESTA, CONTEXTO_POR_DEFECTO, CONTEXTO_IMPROVISADA };
