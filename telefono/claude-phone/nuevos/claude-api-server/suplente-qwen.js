/**
 * Parche 67: el primer suplente. Si Claude no puede pensar, el turno de la llamada lo piensa el
 * Qwen de jacobo; si él no está, no está listo o no sabe, sigue Codex (respaldo.js).
 *
 * Por qué delante: en caliente contesta en 1-2,5 s y Codex en 4-9. Por qué con tanto freno:
 * medido el 2027-01-01 con el simulador, decía «el grupo está, señor» sin haberlo buscado.
 *
 * Lo que no se puede perder:
 *  - **Los mismos frenos que Claude**: las herramientas son las del MCP del teléfono con su
 *    `?llamada=`, así que el «sí» y la frontera de lo ajeno los sigue poniendo el backend.
 *  - **No se espera a un Qwen que no está listo.** Antes de preguntarle se mira su ranura
 *    (`/slots`): apagado, ocupado o frío (leer el prefijo son de 20 a 40 s) es Codex al momento.
 *  - **Lo que dice haber hecho, lo ha hecho** (`finge`), y los datos que da salen de algún sitio
 *    (`sinApoyo`): sin herramienta en el turno, no se dice.
 *  - **Nada se hace dos veces**: si ya ha usado una que cambia algo, Codex no repite el turno.
 *  - **La ranura 0 es la del chat de Jacobo** y no se toca (docs/JACOBO.md).
 *
 * Se apaga con RESPALDO_QWEN=0. La dirección y la clave son las del backend (JACOBO_URL y
 * JACOBO_CLAVE): se leen de su fichero para no tener otro sitio donde rotarlas.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const atajo = require('./atajo');

const num = (nombre, serie) => { const n = parseInt(process.env[nombre]); return Number.isFinite(n) ? n : serie; };
const RANURA = num('RESPALDO_QWEN_RANURA', 2);
const ESTADO_MS = num('RESPALDO_QWEN_ESTADO_MS', 1500);     // lo que se espera a saber si está listo: leyendo lo de otro, tarda 1 s
const LIBRE_MS = num('RESPALDO_QWEN_LIBRE_MS', 1200);       // a que acabe lo nuestro que esté acabando
const PRIMERO_MS = num('RESPALDO_QWEN_PRIMERO_MS', 3000);   // y a su primera palabra
const DESCANSO_MS = num('RESPALDO_QWEN_DESCANSO_MS', 60 * 1000);      // si no empezó, lo que se tarda en volver a intentarlo
const TOPE_MS = num('RESPALDO_QWEN_TOPE_MS', 12000);        // y al turno entero
const VIGILA_MS = num('RESPALDO_QWEN_VIGILA_MS', 60 * 1000);
const CATALOGO_MS = num('RESPALDO_QWEN_CATALOGO_MS', 5 * 60 * 1000);
const MAX_VUELTAS = 6;
const MAX_RESULTADO = 6000;       // caracteres de un resultado: más no cabe en 40 palabras
const MAX_MENSAJES = 60;

// Lo que se pide por teléfono. El catálogo entero son 26.700 tokens de los 98.304 que comparten
// las tres ranuras, y cuando no caben PXA le quita la memoria a la 0, la del chat. Para lo demás
// está PASAR, que deja el turno a Codex, que las tiene todas. RESPALDO_QWEN_HERRAMIENTAS=todas
// (o una lista con comas) lo cambia.
const DE_SERIE = ['agenda', 'huecos_libres', 'clima', 'trafico', 'parking_deusto', 'tareas', 'cumpleanos', 'salud', 'sueno',
  'entrenamiento', 'donde_estoy', 'finanzas', 'moodle_entregas', 'leer_briefing', 'crear_evento', 'editar_evento', 'borrar_evento',
  'no_voy', 'anadir_sesion_entrenamiento', 'crear_tarea', 'guardar_idea', 'ideas', 'recordar', 'recordarme', 'recordarme_en_un_lugar',
  'mis_recordatorios', 'cancelar_recordatorio', 'poner_alarma', 'mis_alarmas', 'cancelar_alarma', 'dejame_dormir', 'vida_buscar',
  'whatsapp_chats', 'whatsapp_leer', 'whatsapp_enviar', 'whatsapp_programar', 'whatsapp_programados', 'whatsapp_cancelar_programado',
  'encargos_lote', 'llamar_a_alguien', 'casa_dispositivos', 'casa_leer', 'casa_ordenar', 'casa_anunciar', 'garaje', 'camaras_mirar', 'camaras_detecciones',
  'tele', 'musica_poner', 'musica_control', 'musica_que_suena', 'jellyfin_buscar', 'jellyfin_reproducir', 'jellyfin_seguir',
  'pelis_buscar', 'pelis_pedir', 'estado_pc', 'encender_pc', 'suspender_pc', 'apagar_pc', 'caja_estado', 'diagnostico'];

const PASAR = 'pasar_al_companero';
// Sin la lista de lo que falta: con ella, medido, Qwen llamaba peor a las que sí tiene.
const pasar = { type: 'function', function: { name: PASAR,
  description: 'Deja esta frase a un compañero que tiene el resto de herramientas. Úsala cuando haga falta una que este documento '
    + 'nombra y tú no tienes (recados, misiones, «cuando pase algo en casa», borrar películas, GitHub…), en vez de decir que no se puede.',
  parameters: { type: 'object', properties: {} } } };

// Va detrás del RUNBOOK, en el prefijo, para no releerla en cada turno.
const REGLAS = `

## Lo que no se te puede pasar

- Lo que no esté en el contexto del principio o en el resultado de una herramienta **de esta llamada**, no lo sabes. Antes de
  decir que has encontrado, mirado, apuntado o hecho algo, llama a su herramienta. También para decir que algo NO está.
- Otro día que no sea hoy o mañana, una entrega, un mensaje, un plan suyo: míralo siempre, sin preguntarle si quiere que lo mires.
- El tiempo del contexto es el de hoy. Para mañana u otro día, \`clima\`.
- Si te pregunta si ubicas un chat, un contacto o un grupo, búscalo con \`whatsapp_chats\` y di el nombre que salga.
- Para hacer o proponer algo, llama a su herramienta aunque haya que confirmarlo: es ella quien lo propone. La línea
  \`✅ CONFIRMAR\` se copia de su resultado; no la inventes.
- Si en la misma frase te pregunta una cosa y te encarga otra, haz las dos y contesta a la pregunta en \`VOICE_RESPONSE\`.
- Si te falta una herramienta que este documento nombra, \`pasar_al_companero\`.`;

// ── Dónde está ────────────────────────────────────────────────────────────────────

let conf;
function config() {
  if (conf !== undefined) return conf;
  let url = process.env.RESPALDO_QWEN_URL || '', clave = process.env.RESPALDO_QWEN_CLAVE || '';
  if (!url) {
    try {
      const env = fs.readFileSync(process.env.RESPALDO_QWEN_ENV || path.join(os.homedir(), 'stack', 'backend.env'), 'utf8');
      const de = (n) => ((new RegExp('^' + n + '=(.*)$', 'm').exec(env) || [])[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2');
      url = de('JACOBO_URL');
      clave = de('JACOBO_CLAVE');
    } catch { /* sin él no hay suplente: sigue Codex */ }
  }
  conf = process.env.RESPALDO_QWEN !== '0' && url ? { url: url.replace(/\/+$/, '').replace(/\/v1$/, ''), clave } : null;
  return conf;
}
const activo = () => Boolean(config());

function pedir(ruta, { cuerpo, signal } = {}) {
  const c = config();
  return fetch(c.url + ruta, { method: cuerpo ? 'POST' : 'GET', signal,
    headers: { 'Content-Type': 'application/json', ...(c.clave ? { Authorization: 'Bearer ' + c.clave } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) });
}

let atascado = 0;         // hasta cuándo no se le pregunta: otra ranura lo tiene acaparado (la 2 es la última en la cola)
let contesta = true;      // la última vez que se le preguntó: de noche está apagado, y no se paga cada frase

/** Cómo está cada ranura, o lanza si jacobo no contesta. */
async function ranuras(ms = ESTADO_MS) {
  const r = await pedir('/slots', { signal: AbortSignal.timeout(ms) }).catch((e) => { contesta = false; throw new Error('jacobo no contesta (' + e.name + ')'); });
  contesta = true;
  if (!r.ok) throw new Error('/slots: HTTP ' + r.status);
  const todas = await r.json();
  const mia = todas.find((s) => s.id === RANURA);
  // Pedir una que no existe cuelga la petición para siempre.
  if (!mia) throw new Error('no hay ranura ' + RANURA);
  return { mia: { tarea: mia.id_task, ocupada: Boolean(mia.state) }, otras: todas.some((s) => s.id !== RANURA && s.state) };
}

// ── El MCP del teléfono ───────────────────────────────────────────────────────────

async function mcpPedir(mcp, metodo, params, { signal, sesion } = {}) {
  const r = await fetch(mcp.url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + mcp.token, ...(sesion ? { 'Mcp-Session-Id': sesion } : {}) },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: metodo, params }) });
  if (!r.ok) throw new Error('el MCP contestó ' + r.status);
  return { datos: await r.json(), sesion: r.headers.get('mcp-session-id') || '' };
}
const mcpAbrir = async (mcp, signal) => (await mcpPedir(mcp, 'initialize',
  { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'suplente-qwen', version: '1' } }, { signal })).sesion;

/** Las herramientas que ve Qwen, siempre en el mismo orden: el prefijo tiene que ser idéntico. */
function recortar(catalogo, cuales = process.env.RESPALDO_QWEN_HERRAMIENTAS || '') {
  const lista = cuales === 'todas' ? null : new Set(cuales ? cuales.split(',').map((x) => x.trim()) : DE_SERIE);
  const tiene = (t) => !lista || lista.has(t.name);
  return catalogo.filter(tiene).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }))
    .concat(pasar);
}

// ── El prefijo caliente ───────────────────────────────────────────────────────────
//
// Instrucciones y herramientas, leídas ya en la ranura. Está caliente si la última tarea de la
// ranura es nuestra: otro que entre en ella (misiones, router, el cerebro) se lo lleva.

let prefijo = null;               // { sistema, tools, leen, firma }
let nuestra = null;               // la última tarea nuestra en la ranura…
let firmaCaliente = '';           // …y con qué prefijo
let enUso = 0;                    // turnos en marcha
let calentando = null;
let fuentes = null;               // { sistema(), mcp() }, de server.js
let catalogoDe = 0;
let ajena = null;                 // la tarea de otro vista en la ronda anterior
let ultimoAviso = '';

function avisar(texto) {
  if (texto !== ultimoAviso) console.log('[QWEN] ' + texto);
  ultimoAviso = texto;
}

const peticion = (messages, tools, mas) => ({ model: 'qwen', messages, tools, id_slot: RANURA, cache_prompt: true,
  temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false }, ...mas });

/** Vuelve a mirar el RUNBOOK y, si toca, el catálogo. */
async function refrescar(ahora = Date.now()) {
  const sistema = fuentes.sistema() + REGLAS;
  let { tools, leen } = prefijo || {};
  if (!tools || ahora - catalogoDe >= CATALOGO_MS) {
    const mcp = fuentes.mcp();
    const signal = AbortSignal.timeout(10000);
    const lista = ((await mcpPedir(mcp, 'tools/list', {}, { signal, sesion: await mcpAbrir(mcp, signal) })).datos.result || {}).tools;
    if (!Array.isArray(lista) || !lista.length) throw new Error('el catálogo ha venido vacío');
    tools = recortar(lista);
    leen = new Set(lista.filter((t) => (t.annotations || {}).readOnlyHint === true).map((t) => t.name).concat(LEEN_AJENO));
    catalogoDe = ahora;
  }
  const firma = crypto.createHash('sha256').update(JSON.stringify([sistema, tools])).digest('hex');
  prefijo = { sistema, tools, leen, firma };
}

/** Apunta que la última tarea de la ranura es nuestra. */
async function marcar(firma) {
  try {
    nuestra = (await ranuras(3000)).mia.tarea;
    firmaCaliente = firma;
  } catch { nuestra = null; }
}

/** Lee el prefijo en la ranura. Una a la vez; no lanza. */
function calentar(porque) {
  if (!calentando) {
    calentando = (async () => {
      const t0 = Date.now(), p = prefijo;
      const r = await pedir('/v1/chat/completions', { signal: AbortSignal.timeout(120000),
        cuerpo: peticion([{ role: 'system', content: p.sistema }, { role: 'user', content: 'listo' }], p.tools, { max_tokens: 1 }) });
      const datos = await r.json();
      if (!r.ok) throw new Error('HTTP ' + r.status);
      await marcar(p.firma);
      avisar('prefijo caliente (' + porque + '): ' + ((datos.usage || {}).prompt_tokens || '?') + ' tokens, leídos '
        + ((datos.timings || {}).prompt_n ?? '?') + ' en ' + (Date.now() - t0) + ' ms');
    })().catch((e) => avisar('no se ha podido calentar: ' + e.message)).finally(() => { calentando = null; });
  }
  return calentando;
}

/**
 * ¿Hay que calentar ahora? Nunca en medio de lo de otro: si la ranura la ha usado otro, se espera
 * a verla quieta dos rondas, y con alguien trabajando no se empieza (frenaría su chat).
 */
function toca(estado, antes) {
  if (estado.mia.ocupada || estado.otras) return '';
  if (nuestra === null) return 'arranque';
  if (estado.mia.tarea !== nuestra) return estado.mia.tarea < nuestra ? 'qwen ha vuelto a arrancar' : antes === estado.mia.tarea ? 'la ranura la usó otro' : '';
  return firmaCaliente !== prefijo.firma ? 'ha cambiado el RUNBOOK o el catálogo' : '';
}

async function vigilar(yaMismo = false) {
  if (enUso || calentando) return;
  try {
    await refrescar();
    const estado = await ranuras(3000);
    const porque = toca(estado, yaMismo ? estado.mia.tarea : ajena);
    ajena = estado.mia.tarea;
    if (porque && !enUso) await calentar(porque);
  } catch (e) {
    avisar('sin suplente de momento: ' + e.message);
  }
}

function empezar(de) {
  fuentes = de;
  if (!activo()) return;
  const ronda = () => vigilar().finally(() => { const r = setTimeout(ronda, VIGILA_MS); if (r.unref) r.unref(); });
  ronda();
}

// ── El freno contra inventar ──────────────────────────────────────────────────────

const HECHO = '(?:encontrado|mirado|comprobado|revisado|visto|buscado|consultado|localizado|apuntado|anotado|guardado|creado|mandado|enviado|puesto|'
  + 'encendido|apagado|abierto|cerrado|programado|cancelado|borrado|cambiado|movido|anadido|quitado|avisado|activado|pedido|subido|bajado|preparado|'
  + 'reiniciado|leido|hecho|pausado|parado|agendado|reservado|recordado)';
const PARTICIPIO = '(?:apuntad|anotad|hech|enviad|mandad|encendid|apagad|programad|puest|guardad|cread|cancelad|borrad|avisad|localizad|ubicad|'
  + 'activad|agendad|anadid|reservad|cambiad|movid|quitad)[oa]s?';
const FINGE = [
  '\\b(?:he|hemos) ' + HECHO + '\\b', '\\bacabo de [a-z]+r', '\\b(?:ya esta|ya estan|queda|quedan) (?:ya )?' + PARTICIPIO + '\\b',
  '\\b(?:esta|estan) (?!encendid|apagad)' + PARTICIPIO + '\\b',
  '^(?:ya )?(?:hecho|listo|' + PARTICIPIO + ')\\b',
  '^(?!.*\\besta)(?:\\S+ ){1,4}' + PARTICIPIO + '$',
  '\\b(?:lo|la|los|las) (?:tengo|encuentro|ubico|veo|localizo)\\b', '\\btengo (?:localizad|ubicad|aqui)',
  '\\b(?:el|la|ese|esa|su) (?:grupo|chat|contacto|conversacion)\\b.{0,60}\\b(?:esta|existe|aparece|figura|sale)\\b',
  '\\bno (?:lo |la |le |me )?(?:encuentro|aparece|sale|consta|figura|localizo|ubico)\\b',
  '\\bno hay nadie\\b', '\\bse (?:ve|ven|oye)\\b', '\\bhay alguien\\b',
  '^(?:busco|miro|compruebo|encontre|acabo de)\\b',
  // Lo que promete sin haberlo dejado puesto: «se lo recuerdo mañana», «lo busco».
  '\\b(?:se lo|se la|le|lo|la) (?:recuerdo|recordare|aviso|avisare|apunto|apuntare|anoto|mando|mandare|envio|enviare|pongo|pondre|busco|miro|compruebo|'
  + 'enciendo|apago|abro|cierro|programo|guardo)\\b',
].map((x) => new RegExp(x));
// Estas líneas las cumple la llamada: «Lo busco, señor» con `📖 LEER: internet` es verdad.
const LA_LLAMADA = /^\s*(?:📖|🎙|🔊|⏳|📞)/mu;
const CONFIRMAR = /^\s*✅\s*CONFIRMAR:\s*(\S+).*$/gmu;      // solo para replace: con /g, test() recuerda
const PIDE_CONFIRMAR = /✅\s*CONFIRMAR:/u;

const voz = (texto) => { const m = /VOICE_RESPONSE:\s*([^\n]*)/.exec(texto); return (m ? m[1] : String(texto || '')).trim(); };

// Todo lo que escribe menos las marcas: a veces lo inventado va fuera de la línea de voz.
const escrito = (texto) => String(texto || '').split('\n').filter((l) => !/^\s*(?:✅|📖|🎙|🔊|⏳|📞|🎭|🎯)/u.test(l))
  .map((l) => l.replace(/^.*?VOICE_RESPONSE:/, '').trim()).filter(Boolean).join('. ');
const llano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** ¿Dice haber encontrado, mirado o hecho algo? Solo tiene sentido sin herramientas en el turno. */
function finge(texto) {
  if (LA_LLAMADA.test(texto)) return false;
  return llano(escrito(texto).replace(/¿[^?]*\?/g, ' ')).split(/[.;:!]+/)
    .map((f) => f.replace(/^[\s¡,]*(?:(?:si|claro|por supuesto|de acuerdo|perfecto|muy bien|vale|senor),? ?)*[\s,]*/, ' ').trim())
    .some((f) => FINGE.some((x) => x.test(f)));
}

// Lo que a veces sí está en el contexto («hoy no le queda nada», «la luz está encendida») y a veces
// no lo ha mirado nadie. Se le pregunta una vez; si lo repite, se le cree.
const DUDA = [
  '\\bno (?:le |me |lo )?(?:tengo|tiene|hay|queda|consta) (?:nada|ningun|constancia|apuntad)', '\\bno (?:se|dispongo|tengo acceso)\\b',
  '\\b(?:esta|estan) (?:encendid|apagad|abiert|cerrad|libre|vaci)', '\\btiene (?:el dia |la tarde |la manana )?libre\\b',
].map((x) => new RegExp(x));
const OFRECE_MIRAR = /¿[^?]*\b(?:busque|mire|compruebe|consulte|revise)\b[^?]*\?/i;
const duda = (texto) => !LA_LLAMADA.test(texto) && (OFRECE_MIRAR.test(escrito(texto)) || DUDA.some((x) => x.test(llano(escrito(texto)))));

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
/** Las cifras de un texto, también las escritas con letra. «9:00» es 9; «uno» no cuenta: casi nunca es un número. */
function cifras(texto) {
  const t = llano(texto).replace(new RegExp('\\b(' + Object.keys(DECENAS).join('|') + ')(?: y (' + UNIDADES.slice(1, 10).join('|') + '))?\\b', 'g'),
    (_, d, u) => DECENAS[d] + (u ? UNIDADES.indexOf(u) : 0))
    .replace(/\b[a-z]{3,}\b/g, (p) => (UNIDADES.indexOf(p) > 1 ? UNIDADES.indexOf(p) : p));
  return new Set((t.match(/\d+/g) || []).map(Number));
}

/**
 * Los datos que da y no salen de ningún sitio: cifras y nombres propios que no están en `sabido` (el
 * contexto, lo que ha dicho él y lo que han contestado las herramientas). Visto el 2027-01-01: a «¿qué
 * tengo el viernes?» contestó «Física a las 8:00, Redes a las 9:30…» sin abrir la agenda.
 */
function sinApoyo(texto, sabido) {
  // «Tiene libre todo el día»: solo si el contexto habla de eso.
  const dice = escrito(texto).replace(/¿[^?]*\?/g, '. ');
  const conocidas = cifras(sabido), base = llano(sabido);
  for (const n of [...conocidas]) if (n < 24) conocidas.add((n + 12) % 24);      // las 18 son las seis, y al revés
  // «Tiene dos cosas»: contarlas no es un dato nuevo. «A las dos», sí.
  const nuevos = [...cifras(dice.replace(/(?<!\blas |[:.,\d])\b(?:dos|tres|cuatro|cinco|seis|[2-6])\b(?! y |[:.,]?\d)/gi, ''))].filter((n) => n > 1 && !conocidas.has(n)).map(String);
  if (/\b(?:libre|nada apuntad|no (?:le )?(?:tiene|queda|hay) nada)/.test(llano(dice)) && !/\b(?:libre|nada|ningun|sin tareas)/.test(base)) nuevos.push('nada');
  // Mayúscula en medio de una frase: un nombre.
  for (const m of dice.matchAll(/(?<=[\p{L}\p{N},;]\s+[«"“]?)\p{Lu}[\p{L}]{2,}/gu)) if (!base.includes(llano(m[0])) && !/^(?:Mikel|Jarvis|Claude|Señor)$/.test(m[0])) nuevos.push(m[0]);
  return nuevos;
}

/**
 * ¿Casi nada de lo que dice sale de lo que sabe? «En la sala no hay nadie, solo el sofá y la mesa», sin
 * mirar la cámara: ni cifras ni nombres. Lo corto («A su servicio, señor.») es cortesía.
 */
function deOidas(texto, sabido) {
  const base = llano(sabido);
  const largas = (llano(escrito(texto).replace(/¿[^?]*\?/g, ' ')).match(/[a-zñ]{4,}/g) || []).filter((p) => !/^(?:senor|para|pero|como|esta|este|esto|todo|nada|usted)$/.test(p));
  return largas.length >= 4 && largas.filter((p) => !base.includes(p.slice(0, 5))).length > largas.length / 2;
}

/**
 * La respuesta con la confirmación en su sitio: la que ha devuelto una herramienta en este turno, y
 * ninguna otra. La pregunta la hace la llamada, una y corta: él dice «De acuerdo.» salvo que además
 * haya mirado algo que le preguntaban (`algoMas`), y nunca que ya está hecho.
 */
function conConfirmacion(texto, propuestas, algoMas = false) {
  let hay = false;
  let t = String(texto || '').replace(CONFIRMAR, (l, id) => { const si = !hay && propuestas.includes(id); hay = hay || si; return si ? l.trim() : ''; })
    .replace(/\n{2,}/g, '\n').trim();
  if (!propuestas.length) return t;
  if (!hay) t += '\n✅ CONFIRMAR: ' + propuestas[propuestas.length - 1];
  if (!algoMas || finge(t) || !voz(t)) t = '🗣️ VOICE_RESPONSE: De acuerdo.\n' + t.split('\n').filter((l) => /^\s*✅/u.test(l)).join('\n');
  return t;
}

const AVISO_FINGE = '[Eso no se lo he dicho: no has usado ninguna herramienta en esta frase, así que ni lo has mirado ni está hecho. Llama ahora a la '
  + 'que toca y contéstale con lo que salga. Si te falta la herramienta, `pasar_al_companero`.]';
const AVISO_DUDA = '[Eso aún no se lo he dicho: no has usado ninguna herramienta en esta frase. Si está en el contexto del principio o no hay nada que mirar, '
  + 'repite la respuesta igual. Si no, míralo ahora tú con su herramienta, sin preguntarle.]';

// ── Un turno ──────────────────────────────────────────────────────────────────────

/** Una vuelta al modelo, leída según llega. Lanza si no empieza en `primeroMs` o no acaba en `topeMs`. */
async function completar(messages, tools, { signal, primeroMs, topeMs, obliga = false }) {
  const control = new AbortController();
  const cortar = (porque) => () => control.abort(new Error(porque));
  const alColgar = cortar('ha colgado');
  if (signal) { if (signal.aborted) alColgar(); else signal.addEventListener('abort', alColgar, { once: true }); }
  const primero = setTimeout(() => { atascado = Date.now() + DESCANSO_MS; cortar('Qwen no empieza en ' + primeroMs + ' ms')(); }, primeroMs);
  const tope = setTimeout(cortar('Qwen no acaba a tiempo'), Math.max(1, topeMs));
  try {
    const r = await pedir('/v1/chat/completions', { cuerpo: peticion(messages, tools, { stream: true, ...(obliga ? { tool_choice: 'required' } : {}) }), signal: control.signal });
    if (!r.ok) throw new Error('Qwen contestó HTTP ' + r.status);
    let buffer = '', texto = '', fin = '';
    const usos = [];
    const lector = new TextDecoder();
    for await (const trozo of r.body) {
      buffer += lector.decode(trozo, { stream: true });
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const linea = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!linea.startsWith('data:') || linea === 'data: [DONE]') continue;
        const d = JSON.parse(linea.slice(5));
        if (d.error) throw new Error('Qwen: ' + String(d.error.message || d.error).slice(0, 200));
        const c = (d.choices || [])[0];
        if (!c) continue;
        const delta = c.delta || {};
        if (delta.content || delta.tool_calls) clearTimeout(primero);
        texto += delta.content || '';
        for (const t of delta.tool_calls || []) {
          const u = usos[t.index || 0] || (usos[t.index || 0] = { id: '', type: 'function', function: { name: '', arguments: '' } });
          if (t.id) u.id = t.id;
          u.function.name += (t.function || {}).name || '';
          u.function.arguments += (t.function || {}).arguments || '';
        }
        fin = c.finish_reason || fin;
      }
    }
    if (!fin) throw new Error('Qwen se cortó a medias');
    return { texto: texto.trim(), usos: usos.filter(Boolean).map((u, i) => ({ ...u, id: u.id || 'u' + i })) };
  } catch (e) {
    throw control.signal.aborted ? control.signal.reason : e;
  } finally {
    clearTimeout(primero);
    clearTimeout(tope);
    if (signal) signal.removeEventListener('abort', alColgar);
  }
}

// Solo sirven para sacar un id: no son algo que él haya preguntado.
const BUSCAN = new Set(['whatsapp_chats', 'casa_dispositivos', 'casa_leer', 'agenda', 'mis_recordatorios', 'mis_alarmas', 'whatsapp_programados',
  'jellyfin_buscar', 'pelis_buscar', 'ideas', 'huecos_libres']);

// El backend no las declara de solo lectura porque traen texto de otros, pero no cambian nada.
const LEEN_AJENO = ['vida_buscar', 'whatsapp_leer'];

/** El id de lo que una herramienta ha dejado por confirmar, o ''. */
function porConfirmar(contenido) {
  let datos;
  try { datos = JSON.parse(contenido); } catch { return ''; }
  return (/^✅ CONFIRMAR: (\S+)$/u.exec((datos && datos.linea_para_la_llamada) || '') || [])[1] || '';
}

/**
 * El turno entero. `hilo` es la conversación de esta llamada con Qwen (sin el sistema) y solo crece
 * por el final, que es lo que mantiene caliente la ranura; si el turno falla, vuelve a como estaba.
 * Devuelve { texto, usadas }. Lanza con `hecho: true` si no se puede repetir con otro.
 */
async function turno({ hilo, mensaje, mcp, hasta, signal }) {
  if (!activo()) throw new Error('Qwen no está configurado');
  if (!prefijo) throw new Error('Qwen aún no tiene su prefijo');
  if (!mcp) throw new Error('sin el MCP de la llamada');
  if (Date.now() < atascado) throw new Error('Qwen no empezaba hace un momento');
  if (!contesta && !enUso) throw new Error('jacobo no contestaba hace un momento');
  // Volver a dejar el prefijo tras una llamada es menos de un segundo; leerlo de cero, no se espera.
  for (const t0 = Date.now(); (enUso || calentando) && Date.now() - t0 < LIBRE_MS;) await new Promise((r) => setTimeout(r, 50));
  if (enUso || calentando) throw new Error('Qwen está ocupado con otro turno');
  enUso++;
  const largo = hilo.length;
  const cambiadas = [], propuestas = [];
  let empezado = false, bien = false;
  const p = prefijo;
  try {
    const estado = await ranuras();
    if (estado.mia.ocupada) throw new Error('la ranura de Qwen está ocupada');
    if (estado.mia.tarea !== nuestra || firmaCaliente !== p.firma) throw new Error('Qwen está frío');
    const limite = Math.min(hasta || Infinity, Date.now() + TOPE_MS);
    const sesion = await mcpAbrir(mcp, AbortSignal.timeout(2000));
    const usadas = [], pedidas = new Map();
    let corregido = false, obliga = false, repetidas = 0;
    hilo.push({ role: 'user', content: mensaje });
    for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
      empezado = true;
      const r = await completar([{ role: 'system', content: p.sistema }, ...hilo], p.tools, { signal, primeroMs: PRIMERO_MS, topeMs: limite - Date.now(), obliga });
      obliga = false;
      hilo.push({ role: 'assistant', content: r.texto, ...(r.usos.length ? { tool_calls: r.usos } : {}) });
      if (!r.usos.length) {
        if (!r.texto) throw new Error('Qwen no dijo nada');
        if (/\b(?:the user|I should|I found)\b/.test(r.texto)) throw new Error('Qwen se ha puesto a pensar en voz alta');
        if (!usadas.length) {
          const sabido = hilo.filter((m) => m.role !== 'assistant').map((m) => m.content).join('\n');
          const inventado = sinApoyo(r.texto, sabido);
          const firme = finge(r.texto) || PIDE_CONFIRMAR.test(r.texto) || inventado.length > 0;
          if (!corregido && (firme || duda(r.texto) || (!LA_LLAMADA.test(r.texto) && deOidas(r.texto, sabido)))) {
            console.warn('[QWEN] FRENO: ' + (inventado.length ? 'da datos que no salen de ningún sitio (' + inventado.join(', ') + ')' : firme ? 'dice haberlo hecho sin usar nada' : 'no ha mirado')
              + ': «' + r.texto.replace(/\s+/g, ' ').slice(0, 200) + '»');
            corregido = true;
            // Sin nada hecho antes en la llamada no hay otra salida: la vuelta siguiente tiene que ser una herramienta.
            obliga = firme && !hilo.slice(0, largo).some((m) => m.role === 'tool');
            hilo.push({ role: 'user', content: firme ? AVISO_FINGE : AVISO_DUDA });
            continue;
          }
          // Puede referirse a algo que sí hizo antes en la llamada: a la segunda se le cree solo entonces.
          if (firme && (inventado.length || PIDE_CONFIRMAR.test(r.texto) || !hilo.slice(0, largo).some((m) => m.role === 'tool'))) {
            throw new Error('Qwen insiste en algo que no ha mirado ni hecho');
          }
        }
        bien = true;
        return { texto: conConfirmacion(r.texto, propuestas, !usadas.every((n) => BUSCAN.has(n) || !p.leen.has(n))), usadas };
      }
      let corto = null;
      for (const u of r.usos) {
        const nombre = u.function.name;
        // El RUNBOOK nombra herramientas que él no ve: pedirlas es pasárselo a quien las tiene.
        if (nombre === PASAR || !p.tools.some((t) => t.function.name === nombre)) {
          throw new Error('Qwen se lo pasa a quien tiene más herramientas (' + nombre + ')');
        }
        if (signal && signal.aborted) throw new Error('ha colgado');
        // Lo que ya ha pedido en esta frase no se hace dos veces. Visto el 2027-01-01: sin `casa_cuando`,
        // miraba la lavadora una y otra vez hasta agotar el tope.
        const igual = nombre + ' ' + u.function.arguments;
        if (pedidas.has(igual)) {
          if (++repetidas > 1) throw new Error('Qwen repite ' + nombre + ': no sale de ahí');
          hilo.push({ role: 'tool', tool_call_id: u.id, content: '[Ya lo habías pedido en esta frase y es esto. No lo repitas: contesta con ello.] ' + pedidas.get(igual) });
          continue;
        }
        let contenido;
        let args = null;
        try { args = JSON.parse(u.function.arguments || '{}'); } catch { /* se le dice */ }
        if (!args || typeof args !== 'object') contenido = 'Los argumentos no eran JSON: repítela bien.';
        else {
          if (!p.leen.has(nombre)) cambiadas.push(nombre);      // antes de llamarla: si se corta, quizá ya esté hecho
          const ms = Math.max(1, Math.min(20000, (hasta || Infinity) - Date.now()));
          const { datos } = await mcpPedir(mcp, 'tools/call', { name: nombre, arguments: args }, { sesion,
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) });
          contenido = datos.error ? 'Error: ' + datos.error.message : atajo.textoDe((datos.result || {}).content);
          usadas.push(nombre);
          const id = porConfirmar(contenido);
          if (id) propuestas.push(id);
          if (!datos.error && atajo.activo() && r.usos.length === 1) corto = atajo.respuestaDe(contenido);
        }
        contenido = contenido.slice(0, MAX_RESULTADO);
        pedidas.set(igual, contenido);
        hilo.push({ role: 'tool', tool_call_id: u.id, content: contenido });
      }
      // Parche 61: la respuesta ya se sabe. Salvo que antes haya mirado algo que él preguntó y
      // que con el atajo no se diría («¿cuándo es el cumple de Ane? Y mándale…»).
      if (corto && usadas.slice(0, -1).every((n) => BUSCAN.has(n))) {
        hilo.push({ role: 'assistant', content: corto });
        bien = true;
        return { texto: corto, usadas };
      }
    }
    throw new Error('Qwen no acaba: ' + MAX_VUELTAS + ' vueltas');
  } catch (e) {
    // Lo propuesto no está hecho y ya se puede preguntar. Lo demás que cambie algo no se repite con otro.
    if (propuestas.length && !(signal && signal.aborted)) return { texto: conConfirmacion('🗣️ VOICE_RESPONSE: De acuerdo.', propuestas), usadas: cambiadas };
    throw Object.assign(e, { hecho: cambiadas.length > 0 });
  } finally {
    if (!bien) hilo.length = largo;
    if (hilo.length > MAX_MENSAJES) hilo.length = 0;       // el siguiente empieza con lo hablado, como si fuera nuevo
    // La tarea de la ranura es ahora la nuestra; lo último es saber cuál, sin hacerle esperar.
    if (empezado) marcar(p.firma).finally(() => { enUso--; });
    else enUso--;
  }
}

/** Claude no puede y Qwen estaba frío: que esté listo para la frase siguiente, sin esperar a la ronda. */
function preparar() {
  if (activo() && fuentes) vigilar(true);
}

/** Al colgar se deja la ranura otra vez en el prefijo, sin la conversación. */
function soltar() {
  if (activo() && prefijo && !enUso && nuestra !== null) {
    ranuras(3000).then((e) => { if (e.mia.tarea === nuestra && !e.mia.ocupada && !enUso) return calentar('ha colgado'); }).catch(() => {});
  }
}

module.exports = { activo, empezar, turno, preparar, soltar, finge, duda, sinApoyo, deOidas, conConfirmacion, recortar, toca, DE_SERIE,
  _poner: (x) => { ({ nuestra = nuestra, firmaCaliente = firmaCaliente, prefijo = prefijo } = x); } };
