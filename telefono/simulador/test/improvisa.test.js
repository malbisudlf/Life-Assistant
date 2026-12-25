/**
 * El Mikel que improvisa (improvisa.js): sin Codex de verdad. Lo que se comprueba es lo que
 * no puede romperse: que Codex va sin terminal, que lo inventado no trae herramientas que
 * no existen y que una llamada improvisada se corre turno a turno y se corta al colgar.
 *
 *   node --test telefono/simulador/test/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const improvisa = require('../improvisa');
const { crearMundo } = require('../mundo');
const { ahoraDicho, enMadrid } = require('../estado');
const { correrCaso, noVale } = require('../simular');

test('codex: sin terminal, sin web, sin la config del usuario', function () {
  const funciones = improvisa.funcionesConocidas('shell_tool  stable true\nunified_exec stable true\napps stable true\n');
  const args = improvisa.argsCodex('/t/s.txt', '/t/e.json', '/t/o.json', '/t', funciones, '');
  const apagado = args.filter(function (a, i) { return args[i - 1] === '--disable'; });
  assert.deepStrictEqual(apagado.sort(), ['apps', 'shell_tool', 'unified_exec']);
  assert.ok(args.includes('--ignore-user-config') && args.includes('--ephemeral'));
  assert.strictEqual(args[args.indexOf('--sandbox') + 1], 'read-only');
  assert.ok(args.includes('web_search="disabled"'));
  assert.ok(!args.some(function (a) { return /mcp_servers|dangerously|bypass/.test(a); }));
  assert.strictEqual(args[args.indexOf('--output-schema') + 1], '/t/e.json');
});

test('inventar: descarta herramientas que no existen y repite ids', function () {
  const casos = improvisa.aCasos({ casos: [
    { id: 'Pon Peli!', objetivo: 'ver una peli', primera: 'ponme algo', modo: 'normal', ruido: 'limpio',
      mundo: [{ herramienta: 'cine_proponer', respuesta_json: '{"pelis":["A"]}' },
              { herramienta: 'abrir_puerta_del_vecino', respuesta_json: '{}' }] },
    { id: 'pon-peli', objetivo: 'otra', primera: 'y otra', modo: 'coche', ruido: 'coche', mundo: [] },
    { id: 'vacio', objetivo: '', primera: '', modo: 'normal', ruido: 'limpio', mundo: [] },
  ] }, [{ name: 'cine_proponer' }]);
  assert.strictEqual(casos.length, 2);
  assert.deepStrictEqual(casos[0].mundo, { cine_proponer: { pelis: ['A'] } });
  assert.strictEqual(casos[0].id, 'improvisa-pon-peli-');
  assert.notStrictEqual(casos[0].id, casos[1].id);
  assert.strictEqual(casos[1].modo, 'coche');
});

test('una llamada improvisada: Mikel habla hasta colgar', async function () {
  const mundo = crearMundo({ catalogo: [{ name: 'agenda' }] });
  const frases = [{ dice: 'a las cuántas?', fin: false }, { dice: '', fin: true }];
  const vistos = [];
  const d = {
    mundo: mundo, ruido: 'limpio', maxTurnos: 6,
    confirmacion: { pedidoDeConfirmacion: function () { return null; },
                    preguntarSiLoPide: async function () { return {}; } },
    avisos: { pasiva: '', interrupcion: '' },
    improvisar: async function (caso, turnos) { vistos.push(turnos.length); return frases.shift(); },
    preguntar: async function () { return { response: '🗣️ VOICE_RESPONSE: Mañana tienes dentista.' }; },
    colgar: async function () {},
  };
  const traza = await correrCaso({ id: 'x', improvisa: true, objetivo: 'saber cuándo es el dentista',
                                   primera: 'cuándo tengo el dentista' }, d, 0);
  assert.deepStrictEqual(traza.turnos.map(function (t) { return t.dicho; }),
                         ['cuándo tengo el dentista', 'a las cuántas?']);
  assert.deepStrictEqual(vistos, [1, 2]);
});

test('la conversación que lee Codex', function () {
  const texto = improvisa.escribirConversacion([{ dicho: 'hola', voz: ['Dígame.'], llamada: [] },
                                                { dicho: 'y?', voz: [], llamada: [], error: 'Claude no contestó' }]);
  assert.match(texto, /1\. Mikel: hola\n {3}Jarvis: Dígame\./);
  assert.match(texto, /\(Claude no contestó\)/);
  // Las herramientas que usó, para el juez y solo para él.
  const turno = [{ dicho: 'hay luz?', voz: ['Apagada.'], llamada: [], herramientas: ['casa_leer'] }];
  assert.match(improvisa.escribirConversacion(turno, true), /Jarvis \(usó: casa_leer\): Apagada\./);
  assert.doesNotMatch(improvisa.escribirConversacion(turno), /casa_leer/);
});

test('el repaso cuenta la noche del simulador, y dice si anoche no corrió', function () {
  const { simulacionDeAnoche } = require('../repasar');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-noche-'));
  try {
    assert.strictEqual(simulacionDeAnoche(dir, Date.now()), null);
    fs.writeFileSync(path.join(dir, 'ultima-noche.json'), JSON.stringify({
      cuando: new Date().toISOString(), total: 6, bien: 5,
      mal: [{ id: 'improvisa-cine', objetivo: 'ver una peli', fallos: ['roce: se repitió'] }] }));
    const r = simulacionDeAnoche(dir, Date.now());
    assert.strictEqual(r.mal, 1);
    assert.match(r.informe, /5 de 6/);
    assert.match(r.linea, /5\/6/);
    // La de hace días no se cuenta como la de anoche: se dice que anoche no corrió. Al móvil
    // solo la primera noche que falta.
    const falta = simulacionDeAnoche(dir, Date.now() + 25 * 3600 * 1000);
    assert.strictEqual(falta.mal, 1);
    assert.match(falta.informe, /No corrió: la última vez/);
    assert.doesNotMatch(falta.informe, /5 de 6/);
    assert.strictEqual(simulacionDeAnoche(dir, Date.now() + 49 * 3600 * 1000).mal, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── El mundo se acuerda (2026-12-24) ─────────────────────────────────────────

const JUEVES = Date.parse('2026-12-24T09:30:00Z');   // 10:30 en Madrid
function mundoDe(caso, inventar) {
  const m = crearMundo({ catalogo: [], ahora: function () { return JUEVES; }, inventar: inventar });
  m.poner(caso);
  return m;
}
async function pedir(m, nombre, args) {
  const r = await m.rpc({ id: 1, method: 'tools/call', params: { name: nombre, arguments: args || {} } });
  return JSON.parse(r.json.result.content[0].text);
}

test('mundo: lo que se apunta el viernes queda el viernes, diga lo que diga el caso', async function () {
  // El caso de la noche del 24 de diciembre, con su respuesta escrita para el sábado.
  const m = mundoDe({ objetivo: 'un aviso el viernes', mundo: {
    recordarme: { ok: true, fecha: '2026-12-26', hora: '09:00', id: 'rec-93' },
    cancelar_recordatorio: { ok: true, id: 'rec-92' } } });
  const r = await pedir(m, 'recordarme', { texto: 'Entregar el trabajo', fecha: '2026-12-25', hora: '09:00' });
  assert.strictEqual(r.cuando, '2026-12-25 09:00');
  assert.deepStrictEqual((await pedir(m, 'mis_recordatorios')).recordatorios.map(function (x) { return x.cuando; }), ['2026-12-25 09:00']);
  assert.strictEqual((await pedir(m, 'cancelar_recordatorio', { recordatorio_id: r.id })).id, r.id);
  assert.deepStrictEqual((await pedir(m, 'mis_recordatorios')).recordatorios, []);
  assert.strictEqual((await pedir(m, 'recordarme', { texto: 'x', fecha: '2026-12-24', hora: '09:00' })).motivo, 'Esa hora ya ha pasado');
});

test('mundo: alarmas y citas parten de lo que traía el caso, y un caso a mano manda', async function () {
  const m = mundoDe({ objetivo: 'x', mundo: { mis_alarmas: { alarmas: [{ id: 'a1', cuando: '2026-12-25 08:30', repetir: [1, 2, 3, 4, 5] }] },
                                              crear_evento: { ok: false, motivo: 'Outlook no responde' } } });
  assert.strictEqual((await pedir(m, 'poner_alarma', { hora: '6:00', repetir: [5] })).cuando, '2026-12-25 06:00');
  assert.strictEqual((await pedir(m, 'dejame_dormir', { hora: '08:30' })).cuantas, 1);
  assert.deepStrictEqual((await pedir(m, 'mis_alarmas')).alarmas.map(function (a) { return Boolean(a.saltada); }), [true, false]);
  assert.strictEqual((await pedir(m, 'cancelar_alarma', { alarma_id: 'no' })).hecho, false);
  assert.strictEqual((await pedir(m, 'crear_evento', { titulo: 'x', fecha: '2026-12-25' })).motivo, 'Outlook no responde');
  const aMano = mundoDe({ mundo: { recordarme: { ok: true, fecha: 'la que sea' } } });
  assert.deepStrictEqual(await pedir(aMano, 'recordarme', {}), { ok: true, fecha: 'la que sea' });
});

test('mundo: la pregunta dice qué se manda y a quién', async function () {
  const m = mundoDe({ objetivo: 'x', mundo: { whatsapp_chats: { resultados: [{ nombre: 'Ane', chat: 'c1' }, { nombre: 'Pádel', chat: 'g1', grupo: true }] } } });
  const url = await m.escuchar();
  const pregunta = async function (nombre, args) {
    const id = m.usar(nombre, args).resultado.id;
    return (await (await fetch(url + '/telefono/confirmar/' + id)).json()).pregunta;
  };
  try {
    assert.strictEqual(await pregunta('whatsapp_enviar', { chat: 'c1', texto: 'No llego' }), '¿Mando por WhatsApp a Ane: «No llego»?');
    assert.strictEqual(await pregunta('whatsapp_programar', { chat: 'g1', texto: 'Voy', fecha: '2026-12-25', hora: '10:00' }),
      '¿Mando por WhatsApp mañana a las 10:00 al grupo «Pádel»: «Voy»?');
    assert.strictEqual(await pregunta('whatsapp_programar', { chat: 'c1', texto: 'Ya', lugar: 'casa' }), '¿Mando por WhatsApp al llegar a casa a Ane: «Ya»?');
    assert.strictEqual(await pregunta('garaje', { accion: 'cerrar' }), '¿Cierro la puerta del garaje?');
    assert.strictEqual(await pregunta('llamar_a_alguien', { nombre: 'Ane', mensaje: 'Hola: soy yo' }), '¿Llamo a Ane?');
    assert.strictEqual(await pregunta('encargos_lote', { encargos: [
      { herramienta: 'crear_evento', argumentos: { titulo: 'Pádel', fecha: '2026-12-26', hora_inicio: '10:00' } },
      { herramienta: 'whatsapp_enviar', argumentos: { chat: 'c1', texto: 'Voy' } }] }),
      'Son 2 cosas: Pádel, el sábado 26/12 a las 10:00; WhatsApp a Ane: Voy. ¿Todo?');
  } finally { await m.cerrar(); }
});

test('mundo: lo que el caso no previó se inventa una vez; si no se puede, es un hueco', async function () {
  let veces = 0;
  const m = mundoDe({ objetivo: 'x', mundo: {} }, async function (caso, nombre) {
    if (nombre === 'trafico') throw new Error('sin Codex');
    veces++; return { ok: true, libres: 12 }; });
  assert.strictEqual((await pedir(m, 'parking_deusto')).libres, 12);
  assert.strictEqual((await pedir(m, 'parking_deusto')).libres, 12);
  assert.strictEqual(veces, 1);
  await pedir(m, 'trafico');
  assert.deepStrictEqual(m.huecos(), ['trafico']);
});

test('quien improvisa y quien juzga saben la fecha, lo que se oyó y con qué argumentos', function () {
  assert.strictEqual(ahoraDicho(JUEVES), 'jueves 24 de diciembre de 2026, a las 10:30');
  assert.strictEqual(enMadrid(JUEVES), '2026-12-24 10:30');
  assert.match(improvisa.esAhora({ ahora: function () { return JUEVES; } }), /a las 10:30\. Mañana es viernes 25 de diciembre\./);
  const t = [{ dicho: 'el viernes a las nueve', oido: 'el viernes a las', voz: ['Hecho.'], herramientas: ['recordarme'],
               usos: [{ nombre: 'recordarme', args: { fecha: '2026-12-25' } }] }];
  const juez = improvisa.escribirConversacion(t, true);
  assert.match(juez, /\(se oyó: el viernes a las\)/);
  assert.match(juez, /usó: recordarme \{"fecha":"2026-12-25"\}/);
  assert.doesNotMatch(improvisa.escribirConversacion(t), /oyó|usó/);
  const c = improvisa.aCasos({ casos: [{ id: 'a', objetivo: 'o', primera: 'p', mundo: [
    { herramienta: 'recordarme', respuesta_json: '{}' }, { herramienta: 'clima', respuesta_json: '{"max":1}' }] }] },
    [{ name: 'recordarme' }, { name: 'clima' }]);
  assert.deepStrictEqual(c[0].mundo, { clima: { max: 1 } });
});

test('Mikel oye lo que la llamada lee, y lo que tarda en inventarse no es de Jarvis', async function () {
  const m = mundoDe({}, async function () { await new Promise(function (r) { setTimeout(r, 60); }); return { ok: true }; });
  const d = {
    mundo: m, ruido: 'limpio', maxTurnos: 1, avisos: { pasiva: '', interrupcion: '' },
    confirmacion: { pedidoDeConfirmacion: function () { return null; }, preguntarSiLoPide: async function () { return {}; } },
    improvisar: async function () { return { fin: true }; },
    leer: async function (caso, que) { return que.startsWith('internet') ? 'Lloverá de cuatro a siete.' : ''; },
    preguntar: async function () { await pedir(m, 'clima'); return { response: '🗣️ VOICE_RESPONSE: Lo busco.\n📖 LEER: internet pregunta=¿llueve?' }; },
    colgar: async function () {},
  };
  const traza = await correrCaso({ id: 'x', improvisa: true, objetivo: 'o', primera: '¿llueve?', mundo: {} }, d, 0);
  assert.deepStrictEqual(traza.turnos[0].llamada, ['[la llamada te lee: Lloverá de cuatro a siete.]']);
  assert.ok(traza.turnos[0].segundos < 0.05, String(traza.turnos[0].segundos));
  assert.deepStrictEqual(traza.huecos, []);
});

// ── Lo que contesta el mundo tiene la forma de verdad (2026-12-25) ───────────

test('mundo: con otra forma que la de verdad, se contesta otra vez; y mañana no es hoy', async function () {
  // El caso de la noche del 22: un `clima` sin la lluvia, que el de verdad sí trae.
  const vistos = [];
  const caso = { objetivo: 'saber si llueve', mundo: { clima: { ahora: 'nublado', maxima_c: 16 },
                                                       parking_deusto: { ok: false, error: 'La web no contesta.' } } };
  const m = mundoDe(caso, async function (c, nombre, args) {
    vistos.push(args.dia || 'hoy');
    return { ok: true, lluvia: 'de 17 a 19 h, ' + (args.dia || 'hoy') }; });
  assert.match((await pedir(m, 'clima', {})).lluvia, /hoy$/);
  assert.match((await pedir(m, 'clima', { dia: 'mañana' })).lluvia, /mañana$/);
  await pedir(m, 'clima', {});
  assert.deepStrictEqual(vistos, ['hoy', 'mañana']);
  assert.strictEqual((await pedir(m, 'parking_deusto')).error, 'La web no contesta.');   // adrede
  assert.deepStrictEqual(m.huecos(), []);
  // En un caso escrito a mano manda lo escrito, y sin quien lo invente se dice que es un hueco.
  assert.deepStrictEqual(await pedir(mundoDe({ mundo: { clima: { x: 1 } } }), 'clima'), { x: 1 });
  const sin = mundoDe(caso);
  await pedir(sin, 'clima');
  assert.deepStrictEqual(sin.huecos(), ['clima']);
});

test('mundo: el nombre de un chat inventado sobre la marcha sale en la pregunta', async function () {
  const m = mundoDe({ objetivo: 'x', mundo: {} }, async function () { return { ok: true, resultados: [{ nombre: 'Ane', chat: 'c9' }] }; });
  await pedir(m, 'whatsapp_chats', { texto: 'Ane' });
  assert.strictEqual(m.usar('whatsapp_enviar', { chat: 'c9', texto: 'Hola' }).resultado.lo_que_se_hara, 'Mandar por WhatsApp a Ane: «Hola»');
});

test('Mikel: contestar y colgar a la vez no se come la respuesta', function () {
  const pregunta = [{ voz: ['¿A qué no llega hoy, señor?'], llamada: [] }];
  const propuesta = [{ voz: ['De acuerdo.'], llamada: ['¿Mando por WhatsApp a Ane: «Hola»?'] }];
  assert.deepStrictEqual(improvisa.loSiguiente({ dice: 'Al estudio.', cuelga: true }, pregunta), { dice: 'Al estudio.', fin: false });
  assert.strictEqual(improvisa.loSiguiente({ dice: 'Sí', cuelga: true }, propuesta).fin, false);
  assert.strictEqual(improvisa.loSiguiente({ dice: 'Venga, hasta luego', cuelga: true }, [{ voz: ['Hecho, señor.'] }]).fin, true);
  assert.strictEqual(improvisa.loSiguiente({ dice: '', cuelga: true }, pregunta).fin, true);
});

test('una llamada sin Mikel hasta el final o sin juez no cuenta, ni para bien', function () {
  const caso = { improvisa: true };
  const traza = function (t, juicio, huecos) { return { turnos: [t], juicio: juicio, huecos: huecos || [] }; };
  assert.strictEqual(noVale(caso, true, traza({}, { conseguido: true }), true), '');
  assert.strictEqual(noVale(caso, false, traza({}, { conseguido: false }), true), '');
  assert.match(noVale(caso, true, traza({}), true), /juzgó/);
  assert.match(noVale(caso, true, traza({ aviso_mikel: 'Codex salió con null' }, {}), true), /Mikel/);
  assert.match(noVale(caso, false, traza({}, {}, ['clima']), true), /clima/);
  assert.strictEqual(noVale({}, false, traza({}, null, ['clima']), true), '');
});
