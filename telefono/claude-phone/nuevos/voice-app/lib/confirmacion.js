/**
 * Parche 20: confirmar de viva voz lo que Jarvis propone por teléfono. Ver
 * telefono/PARCHES.md y «El sí dicho por teléfono» en docs/JARVIS.md, en Life Assistant.
 *
 * Lo que se confirma (crear una cita, una tarea…) llega al móvil con un botón «Sí,
 * hazlo», y en el coche no se puede pulsar. Ahora Claude pone en su respuesta
 *
 *   ✅ CONFIRMAR: <id>
 *
 * y la llamada hace el resto, SIN Claude:
 *   1. Pide al backend la frase de lo que se hará (GET /telefono/confirmar/<id>), que la
 *      escribió el backend a partir de lo guardado, no el modelo, y la lee: «Crear
 *      Dentista mañana de 10 a 11. ¿Lo hago? Di sí o no.»
 *   2. Lo siguiente que digas lo decide `siONo`, con una lista cerrada: la frase ENTERA
 *      tiene que ser un sí («sí», «vale», «hazlo») o un no. «Sí, pero a las 11» no es
 *      ninguna de las dos y va a Claude como siempre, con la propuesta todavía pendiente.
 *   3. Con un sí o un no, se lo dice al backend (POST, con TELEFONO_CONFIRMAR_TOKEN, que
 *      no tiene Claude) y lee lo que contesta: «Hecho. Creado Dentista mañana.»
 *
 * El backend vuelve a comprobarlo todo: solo lo que se deshace fácil, recién propuesto
 * y sin contestar. Si ya lo pulsaste en el móvil, el «sí» hablado no hace nada más.
 *
 * Parche 35: «Sí, créalo, anda, venga» también es un sí. Vale la frase hecha SOLO de
 * palabras de sí y de relleno (ver siONo); «Sí, pero a las 11» sigue yendo a Claude. Y si
 * suena a sí con alguna palabra mal oída («Sí, sí, audio, venga»), se pregunta otra vez.
 *
 * Parche 44 (2026-11-09): la pregunta es UNA y corta. Mikel: «es demasiado redundante.
 * Cuando le pida abrir la puerta, que diga: de acuerdo, ¿abro la puerta?». Se dice la
 * `pregunta` del backend, no su `frase` (que sigue yendo a Claude en los avisos), y el
 * repetir pasa de «Perdone, señor, no le he oído bien. ¿Lo hago? Diga sí o no.» a
 * «Perdone, señor, ¿sí o no?».
 *
 * Parche 50 (2026-11-18): que sea listo. Mikel: «que no solo le valga un sí, sino también un
 * sí hazlo, un sí dale…». La misma lógica que `_respuesta_si_no` del backend y
 * `respuestaHablada` del dashboard (las tres a la vez si se cambia): frases hechas («por
 * supuesto», «ni de coña»), imperativos con pronombre («llámala», «bórralas», «mándaselo»),
 * y las palabras de la propia pregunta como relleno: a «¿Llamo a Saioa?», «sí, llama a
 * Saioa» es un sí. Lo que matiza («pero», «mejor», «espera») sigue yendo a Claude.
 *
 * Parche 62 (2026-12-23): el «sí» falla más que una escopeta de feria. El oído rápido
 * (Parakeet, parche 55) no se puede fijar en español, y una sílaba suelta la escribe en el
 * idioma que le parece: sus «sí» han salido «See», «Steve», «Sh», «T» y «tři» (tres, en
 * checo). Ahora un sí dudoso lo VOTAN los dos Whisper de casa, que sí van en español (ver
 * `votar`), y si aun así no está claro se le pregunta otra vez aquí, sin dar la vuelta por Claude.
 *
 * Variables: LECTURA_URL (el backend, como la lectura), CONFIRMAR_TOKEN y
 * CONFIRMAR_ESPERA_MS.
 */
'use strict';

const { decirInterrumpible } = require('./turno-rapido');

const MARCA = /✅\s*CONFIRMAR:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

// Las mismas listas que el modo llamada del dashboard (esConfirmacionHablada, en
// src/lib/helpers.js de Life Assistant). Órdenes, no opiniones: «perfecto» o «eso es»
// se dicen al oír una propuesta sin haber decidido nada todavía.
const SI = new Set([
  'si', 'si si', 'si claro', 'si vale', 'si adelante', 'si hazlo', 'si dale',
  'vale', 'venga', 'venga va', 'va', 'dale', 'adelante', 'hazlo', 'hazlo ya',
  'confirmo', 'confirmado', 'ok', 'okey', 'oka', 'de acuerdo', 'procede', 'tira'
]);
const NO = new Set([
  'no', 'no no', 'no gracias', 'dejalo', 'dejalo estar', 'deja', 'cancela',
  'cancelalo', 'olvidalo', 'mejor no', 'no lo hagas', 'no hagas nada', 'para',
  'quita', 'anula'
]);

// Parche 35: palabra a palabra. Las de sí y las de no deciden; el relleno, solo, no dice nada
// («perfecto» o «anda» sueltos siguen sin ser un sí), y mezclar sí y no es «no lo sé».
const PALABRAS_SI = new Set((
  'si sii sip sisi vale venga va dale adelante claro hazlo confirmo confirmado ok okey oka ' +
  'okay okis procede tira afirmativo obvio obviamente vamos yes llama borra abre cierra ' +
  'enciende apaga pon manda envia crea apunta reserva programa guarda pide lanza'
).split(' '));
const PALABRAS_NO = new Set((
  'no nop dejalo deja cancela cancelalo cancelala anula anulalo olvidalo olvidate quita para ' +
  'negativo nunca'
).split(' '));
const RELLENO = new Set((
  'anda ando tio tia hombre joder hostia ostia cono ya pues eh ah oye mira bueno perfecto que ' +
  'senor ahora mismo todo toda todos todas eso esto lo la los las le les a al el ella ellas ' +
  'ellos tambien rapido cuando puedas porfa gracias genial muy bien y e con de'
).split(' '));
// El de antes del parche 50, para `pareceSi`: con artículos y preposiciones de relleno,
// «Sí, a las nueve» parecería un sí mal oído, y es otra cosa.
const RELLENO_CORTO = new Set([
  'anda', 'ando', 'tio', 'tia', 'hombre', 'joder', 'hostia', 'ostia', 'cono', 'ya', 'pues',
  'eh', 'ah', 'oye', 'mira', 'bueno', 'perfecto', 'que', 'senor', 'ahora', 'mismo'
]);
// Lo que convierte un sí en otra cosa: esto nunca se vuelve a preguntar, va a Claude.
// «Nunca» no matiza: es un no, como en el backend y en el dashboard (las tres copias van a
// la vez; revisión del 2026-11-19, #347).
const MATIZA = new Set(['pero', 'mejor', 'espera', 'cambia', 'aunque', 'antes', 'despues',
  'nada', 'luego', 'otro', 'otra']);
// Parche 50: frases hechas que se reducen a una palabra antes de mirar palabra a palabra.
const FRASES_HECHAS = [
  ['por supuesto', 'claro'], ['sin duda', 'claro'], ['claro que si', 'si'], ['como no', 'claro'],
  ['de acuerdo', 'vale'], ['a tope', 'vale'], ['venga va', 'venga'], ['dale cana', 'dale'],
  ['adelante con ello', 'adelante'], ['manos a la obra', 'vale'], ['ni de cona', 'no'],
  ['ni hablar', 'no'], ['para nada', 'no'], ['mejor no', 'no'], ['ahora no', 'no'],
  ['todavia no', 'no'], ['aun no', 'no'], ['no lo hagas', 'no'], ['no hagas nada', 'no'],
  ['dejalo estar', 'dejalo'], ['que va', 'no']
].map(function (par) { return [new RegExp('\\b' + par[0] + '\\b', 'g'), par[1]]; });
// Un imperativo con su pronombre («llámala», «bórralas», «mándaselo»), de verbos conocidos:
// «pastilla» o «regalo» acaban igual y no son un sí.
const PRONOMBRE = '[ae]?(?:me|te|se)?(?:lo|la|los|las|le|les)$';
const IMPERATIVO_SI = new RegExp('^(?:llam|borr|quit|abr|cierr|enciend|apag|pon|mand|envi|cre|apunt' +
  '|reserv|program|guard|pid|lanz|met|anad|agreg|compr|descarg|hazl?)' + PRONOMBRE);
const IMPERATIVO_NO = new RegExp('^(?:cancel|anul|olvid|dej|par|qued)' + PRONOMBRE);

// Parche 56 (2026-12-09): «¡Que lo mandes!» también es un sí: el subjuntivo de los mismos
// verbos, que es como se insiste en español.
const SUBJUNTIVO_SI = /^(?:mand|envi|llam|hag|pong|cre|apunt|reserv|borr|abr|enciend|apagu|guard|pid|lanc)(?:e|es|a|as)$/;
function esSi(p) { return PALABRAS_SI.has(p) || IMPERATIVO_SI.test(p) || SUBJUNTIVO_SI.test(p); }
function esNo(p) { return PALABRAS_NO.has(p) || IMPERATIVO_NO.test(p); }

const HOMOFONOS_SI = new Set(['see', 'ci', 'c', 'sei', 'sy', 'sii', 'siii']);

// Lo que se espera un sí o un no. Los 8 s de seguir hablando en el modo coche se acababan
// con la respuesta a medias y se dormía sin oírla (2026-11-05).
const ESPERA_RESPUESTA_MS = 20000;

function normalizar(texto) {
  let t = String(texto || '')
    .toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(por favor|porfa|porfi|gracias|jarvis)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [frase, una] of FRASES_HECHAS) t = t.replace(frase, una);
  return t;
}

/**
 * 'si', 'no' o null. Null es «no lo sé», y entonces no se confirma nada. `contexto` es lo
 * que se preguntó (parche 50): sus palabras cuentan como relleno.
 */
function siONo(texto, contexto) {
  const t = normalizar(texto);
  if (NO.has(t)) return 'no';
  // Parche 56: un «sí» corto con ruido, mal oído, si es TODO lo que se ha dicho (aquí solo
  // se llega con la pregunta en el aire). «Steve» o «T» no se adivinan: segunda escucha.
  if (SI.has(t) || HOMOFONOS_SI.has(t)) return 'si';
  const palabras = t ? t.split(' ') : [];
  if (!palabras.length || palabras.length > 12) return null;
  const dePregunta = new Set(normalizar(contexto).split(' ').filter(Boolean));
  let si = false;
  let no = false;
  for (const p of palabras) {
    if (MATIZA.has(p)) return null;
    if (esNo(p)) no = true;
    else if (esSi(p)) si = true;
    else if (!RELLENO.has(p) && !dePregunta.has(p)) return null;
  }
  if (si === no) return null;
  return si ? 'si' : 'no';
}

/** Casi todo es un sí y nada lo matiza: una palabra mal oída, no otra idea. */
function pareceSi(texto, contexto) {
  const palabras = normalizar(texto).split(' ').filter(Boolean);
  const dePregunta = new Set(normalizar(contexto).split(' ').filter(Boolean));
  if (!palabras.some(esSi)) return false;
  if (palabras.some(function (p) { return esNo(p) || MATIZA.has(p); })) return false;
  const buenas = palabras.filter(function (p) {
    return esSi(p) || RELLENO_CORTO.has(p) || dePregunta.has(p);
  }).length;
  return buenas / palabras.length >= 0.6;
}

// Parche 62: a lo que suena un «sí» suelto cuando el oído rápido lo escribe en otro idioma:
// un arranque de sí y una i o una e («See», «tři», «Sheep», «Steve»), o solo el arranque («Sh»,
// «T»). NO es un sí: es un voto, y hace falta otro oído que lo entienda.
const SUENA_A_SI = /^(?:s|sh|c|ch|z|t|tr|st|th|ts)(?:i|ii|e|ee|ie|ea|ei|y|eve|eep|ip|iv|if|it)?$/;
// «Okay» suelto es lo que Parakeet escribe con «¿Qué?», «Hola» o «A ver» y ruido (los 8 falsos
// síes de 150 del banco): del oído rápido, solo no basta.
const OKEY = new Set(['ok', 'okay', 'okey', 'oka', 'okis', 'yes']);

function suenaASi(texto) {
  const palabras = normalizar(texto).split(' ').filter(Boolean);
  return palabras.length > 0 && palabras.length <= 2 && palabras.every(function (p) {
    return SUENA_A_SI.test(p) || OKEY.has(p);
  });
}

/** Lo que vale un oído: 'si', 'no', 'suena' (medio sí) o null. */
function voto(texto, contexto) {
  return siONo(texto, contexto) || (suenaASi(texto) ? 'suena' : null);
}

/**
 * Los votos juntos. Un sí pide DOS oídos de acuerdo, uno de ellos claro, y ningún no: lo que
 * se confirma abre una puerta o le llega a otra persona. Un no, en cambio, basta con uno si
 * nadie ha oído un sí. Tampoco al repetir la pregunta vale un sí a solas: en el banco colaba 18
 * de 150 cosas que no lo eran, y hasta un «¡No!».
 */
function recuento(votos) {
  const si = votos.filter(function (v) { return v === 'si'; }).length;
  const suena = votos.filter(function (v) { return v === 'suena'; }).length;
  const no = votos.filter(function (v) { return v === 'no'; }).length;
  if (no) return si + suena ? null : 'no';
  if (si && si + suena >= 2) return 'si';
  return null;
}

/**
 * El tiempo que espera el turno. Con una pregunta en el aire, el oído admite un «sí» suelto
 * y espera a que conteste, también en el modo coche.
 */
function turnoDeRespuesta(session, pendiente, normalMs) {
  if (!pendiente) return normalMs;
  if (typeof session.esperarRespuestaCorta === 'function') session.esperarRespuestaCorta();
  return parseInt(process.env.CONFIRMAR_ESPERA_MS || String(ESPERA_RESPUESTA_MS), 10);
}

/** El id que trae la respuesta de Claude, o null. */
function pedidoDeConfirmacion(respuesta) {
  const m = String(respuesta || '').match(MARCA);
  return m ? m[1].toLowerCase() : null;
}

function base() {
  return (process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

function cabeceras() {
  return { Authorization: 'Bearer ' + (process.env.CONFIRMAR_TOKEN || ''),
           'Content-Type': 'application/json' };
}

async function decir(c, texto) {
  const url = await c.ttsService.generateSpeech(texto, c.voiceId);
  return decirInterrumpible(c.endpoint, c.session, url, c.log || function () {});
}

/**
 * Si la respuesta trae `✅ CONFIRMAR`, lee lo que se hará y pregunta. Devuelve
 * { pendiente, interrumpio }: `pendiente` es lo que espera respuesta ({ id, frase }) o
 * null si no hay nada que preguntar (sin marca, o el backend dice que esto va con
 * botón: entonces Claude ya ha dicho que le ha llegado al móvil, y no se añade nada).
 */
async function preguntarSiLoPide(respuesta, c) {
  const id = pedidoDeConfirmacion(respuesta);
  if (!id) return { pendiente: null, interrumpio: false };
  const log = c.log || function () {};
  if (!process.env.CONFIRMAR_TOKEN) {
    log('CONFIRMAR: sin CONFIRMAR_TOKEN, se queda en el botón del móvil');
    return { pendiente: null, interrumpio: false };
  }
  let datos;
  try {
    const r = await (c.fetchImpl || fetch)(base() + '/telefono/confirmar/' + id, {
      headers: cabeceras(), signal: AbortSignal.timeout(10000)
    });
    datos = r.ok ? await r.json() : { ok: false, motivo: 'HTTP ' + r.status };
  } catch (e) {
    datos = { ok: false, motivo: e.message };
  }
  if (!datos || !datos.ok) {
    log('CONFIRMAR: ' + id + ' va con botón (' + ((datos && datos.motivo) || '?') + ')');
    return { pendiente: null, interrumpio: false };
  }
  if (c.sigueActiva && !c.sigueActiva()) return { pendiente: null, interrumpio: false };
  log('CONFIRMAR: pregunto ' + id);
  // Parche 44: una pregunta, la que escribe el backend («¿Abro la puerta del garaje?»), en
  // vez de la frase del botón entera más «¿Lo hago? Di sí o no.». Con un backend anterior,
  // que no manda `pregunta`, la frase de siempre sin la coletilla.
  const interrumpio = await decir(c, datos.pregunta || (datos.frase + ' ¿Lo hago?'));
  return { pendiente: { id: id, frase: datos.frase, pregunta: datos.pregunta || '' },
           interrumpio: interrumpio };
}

// Parche 56: lo que se espera a la segunda escucha (whisper-1 en OpenAI). Lo normal es ~1 s.
const REOIR_MS = 4000;

/**
 * Parche 56: la segunda escucha. El 2026-12-09, en el gimnasio, el oído rápido entendió «T»,
 * «See.», «Steve.» y «Sh» donde whisper-1 (la sombra del parche 34, en el registro) había
 * entendido «Sí.» las cuatro veces: el sí estaba oído y no se usaba. Ahora, si lo primero
 * no es un sí ni un no claro, se le pregunta a whisper-1 por el MISMO audio, y vale su
 * respuesta si es clara. Solo con una pregunta en el aire: el resto de turnos no se paga.
 */
async function segundaEscucha(c, log) {
  if (typeof c.reoir !== 'function') return '';
  try {
    const otro = await Promise.race([
      Promise.resolve().then(c.reoir),
      new Promise(function (r) { setTimeout(function () { r(''); }, REOIR_MS); })
    ]);
    if (otro) log('CONFIRMAR: segunda escucha: «' + String(otro).trim() + '»');
    return String(otro || '');
  } catch (e) {
    log('CONFIRMAR: la segunda escucha falló (' + e.message + ')');
    return '';
  }
}

// Parche 62: lo que se espera a los oídos de casa. `small` tarda ~0,3-0,6 s y `turbo` ~1,1.
const VOTAR_MS = 3000;

/**
 * Parche 62: el mismo audio, a los oídos de casa que van en español (`c.otrosOidos`, una
 * lista de funciones, del rápido al lento). De uno en uno: el lento solo si con el rápido no
 * está claro. Los dos a la vez atascaban la gráfica de jacobo, y uno que caduca aparta el oído
 * un minuto. Devuelve { respuesta, votos }; `votos` vacío = no ha contestado ninguno (jacobo
 * apagado), y entonces decide la segunda escucha de siempre.
 */
async function votar(primero, contexto, c, log) {
  const oidos = Array.isArray(c.otrosOidos) ? c.otrosOidos : [];
  const votos = [];
  let respuesta = null;
  // Un «Okay» del oído rápido vale medio: si contara como claro, con un «Te» del otro abría.
  const delRapido = OKEY.has(normalizar(primero)) ? 'suena' : voto(primero, contexto);
  let reloj;
  const fin = new Promise(function (r) { reloj = setTimeout(function () { r(null); }, c.votarMs || VOTAR_MS); });
  for (const oye of oidos) {
    const t = await Promise.race([fin, Promise.resolve().then(oye).catch(function (e) {
      log('CONFIRMAR: un oído de casa falla (' + e.message + ')');
      return '';
    })]);
    if (t === null) break;
    if (!String(t || '').trim()) continue;
    votos.push(String(t));
    respuesta = recuento([delRapido].concat(votos.map(function (x) { return voto(x, contexto); })));
    if (respuesta === 'si') break;
  }
  clearTimeout(reloj);
  if (votos.length) {
    log('CONFIRMAR: votan «' + String(primero || '').trim() + '» ' + votos.map(function (t) {
      return '«' + t.trim() + '»';
    }).join(' ') + ' → ' + (respuesta || 'no está claro'));
  }
  return { respuesta: respuesta, votos: votos };
}

/**
 * Lo que has dicho después de la pregunta. Devuelve { resuelta, interrumpio, aviso }:
 * con un sí o un no, `resuelta` (ya está dicho y hecho, no hace falta Claude para este
 * turno); si no, lo dicho sigue su camino a Claude con `aviso` delante.
 */
async function resolverConfirmacion(pendiente, transcript, c) {
  const log = c.log || function () {};
  const contexto = (pendiente.pregunta || '') + ' ' + (pendiente.frase || '');
  let respuesta = siONo(transcript, contexto);
  // Parche 62: un «Okay» suelto del oído rápido no se da por bueno sin otro oído.
  const hayOidos = Array.isArray(c.otrosOidos) && c.otrosOidos.length > 0;
  if (respuesta === 'si' && hayOidos && OKEY.has(normalizar(transcript))) respuesta = null;
  // Parche 59: lo que ofrece el saludo no lo ha pedido él. Si contesta con una frase, venía
  // a otra cosa: ni segunda escucha (un segundo más) ni insistirle.
  if (!respuesta && pendiente.deSaludo && normalizar(transcript).split(' ').length > 3) {
    log('CONFIRMAR: ' + pendiente.id + ' era del saludo y pide otra cosa');
    return { resuelta: false, interrumpio: false, pendiente: null, aviso: '' };
  }
  let votos = [];
  if (!respuesta && normalizar(transcript).split(' ').length <= 3) {
    const v = await votar(transcript, contexto, c, log);
    respuesta = v.respuesta;
    votos = v.votos;
  }
  // Sin texto y con los oídos de casa en pie, era ruido: no se paga otra escucha.
  if (!respuesta && !votos.length && (normalizar(transcript) || !hayOidos)) {
    const otro = await segundaEscucha(c, log);
    if (otro) {
      respuesta = siONo(otro, contexto);
      if (!respuesta && pareceSi(otro, contexto)) transcript = otro;
    }
  }
  // Parche 62: si entre todos no lo tienen claro pero alguien ha oído algo que suena a sí o a
  // no, se le pregunta aquí mismo: Claude tardaba 2 s más y volvía a empezar.
  const duda = votos.length > 0 && [transcript].concat(votos).some(function (t) {
    return voto(t, contexto) !== null;
  });
  if (!respuesta && !pendiente.repetida && (duda || pareceSi(transcript, contexto))) {
    log('CONFIRMAR: ' + pendiente.id + ' suena a sí pero no está claro, lo pregunto otra vez');
    const cortada = await decir(c, 'Perdone, señor, ¿sí o no?');
    return { resuelta: true, interrumpio: cortada, aviso: '',
             pendiente: { id: pendiente.id, frase: pendiente.frase, pregunta: pendiente.pregunta,
                          repetida: true } };
  }
  if (!respuesta) {
    log('CONFIRMAR: ' + pendiente.id + ' sin un sí o un no claro, sigue pendiente');
    // Parche 56: la pregunta sigue en el aire UN turno más (`gracia`). El 2026-12-09
    // «Mándalo, sí» llegó justo después de que Claude dijera «no le he entendido» sin
    // volver a poner la marca, y fue a Claude como una frase cualquiera. En ese turno de
    // gracia el aviso a Claude no se repite.
    return { resuelta: false, interrumpio: false,
             pendiente: pendiente.gracia ? null : Object.assign({}, pendiente, { gracia: true }),
             aviso: pendiente.gracia ? '' : '[Le has preguntado de viva voz si hacías «' + pendiente.frase + '» y no ha ' +
                    'contestado sí o no: sigue pendiente en el móvil, no lo des por hecho. Un sí hablado ' +
                    'sí vale: si quiere hacerlo, pon otra vez la línea ✅ CONFIRMAR: ' + pendiente.id +
                    ' y la llamada se lo volverá a preguntar. No le mandes al botón.] ' };
  }
  let datos;
  try {
    const r = await (c.fetchImpl || fetch)(base() + '/telefono/confirmar/' + pendiente.id, {
      method: 'POST', headers: cabeceras(), body: JSON.stringify({ respuesta: respuesta }),
      signal: AbortSignal.timeout(20000)
    });
    datos = r.ok ? await r.json() : { ok: false, frase: 'No he podido confirmarlo. Tienes el botón en el móvil.' };
  } catch (e) {
    datos = { ok: false, frase: 'No he podido confirmarlo. Tienes el botón en el móvil.' };
  }
  const frase = (datos && datos.frase) || 'No he podido confirmarlo. Tienes el botón en el móvil.';
  log('CONFIRMAR: ' + pendiente.id + ' → ' + respuesta + ' → ' + frase);
  const interrumpio = await decir(c, frase);
  return { resuelta: true, interrumpio: interrumpio,
           aviso: '[Has preguntado de viva voz por «' + pendiente.frase + '» y ha contestado «' +
                  (respuesta === 'si' ? 'sí' : 'no') + '». Resultado, ya dicho en voz alta: «' +
                  frase + '». No lo repitas.] ' };
}

module.exports = { preguntarSiLoPide, resolverConfirmacion, siONo, pareceSi, turnoDeRespuesta,
                   pedidoDeConfirmacion, suenaASi, recuento, voto };
