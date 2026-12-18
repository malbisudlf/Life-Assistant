/**
 * Tests de los reflejos que se aprenden (aprender.js, docs/REFLEJOS.md):
 * `node --test telefono/simulador/test/`. Las llamadas de aquí son inventadas.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { leerSesion, fricciones } = require('../friccion');
const { candidatos, finDe, estable } = require('../aprender');
const { aprenderReflejos, opciones } = require('../repasar');

const DIA = 86400000;
const T0 = Date.parse('2026-12-01T18:00:00Z');
const AHORA = '[Ahora: lunes, 1 de diciembre, 19:00] ';

function usuario(t, texto) {
  return JSON.stringify({ type: 'user', timestamp: new Date(t).toISOString(), message: { content: AHORA + texto } });
}
function jarvis(t, bloques) {
  return JSON.stringify({ type: 'assistant', timestamp: new Date(t).toISOString(), message: { content: bloques } });
}
function resultado(t, texto) {
  return JSON.stringify({ type: 'user', timestamp: new Date(t).toISOString(),
    message: { content: [{ type: 'tool_result', content: texto }] } });
}
const JARDIN = { servicio: 'switch.turn_on', entidad: 'switch.jardin_derecha' };

/** Un turno: lo que dice, y o una herramienta (con su resultado) o una lectura. */
function turno(t, dicho, fin) {
  const lineas = [usuario(t, dicho)];
  if (fin && fin.herramienta) {
    lineas.push(jarvis(t + 1000, [{ type: 'tool_use', name: 'mcp__life-assistant-telefono__' + fin.herramienta, input: fin.entrada }]));
    lineas.push(resultado(t + 1500, fin.error ? '{"ok": false, "error": "no"}' : '{"ok": true}'));
    lineas.push(jarvis(t + 2500, [{ type: 'text', text: '🗣️ VOICE_RESPONSE: Hecho, señor.' }]));
  } else if (fin && fin.leer) {
    lineas.push(jarvis(t + 1500, [{ type: 'text', text: '🗣️ VOICE_RESPONSE: Ahí va.\n📖 LEER: ' + fin.leer }]));
  } else {
    lineas.push(jarvis(t + 1500, [{ type: 'text', text: '🗣️ VOICE_RESPONSE: ' + (fin && fin.voz || 'Bien, señor.') }]));
  }
  return lineas;
}

function llamadaDe(id, turnos) {
  const sesion = leerSesion([].concat.apply([], turnos), id);
  return { sesion: sesion, roces: fricciones(sesion) };
}

test('leerSesion guarda los argumentos de cada herramienta y la lectura pedida', function () {
  const s = leerSesion(turno(T0, 'enciende el jardín', { herramienta: 'casa_ordenar', entrada: JARDIN })
    .concat(turno(T0 + 9000, '¿qué tengo esta semana?', { leer: 'semana' })), 'x');
  assert.deepStrictEqual(s.turnos[0].llamadas, [{ nombre: 'casa_ordenar', entrada: JARDIN }]);
  assert.deepStrictEqual(s.turnos[0].herramientas, ['casa_ordenar'], 'lo de antes sigue igual');
  assert.strictEqual(s.turnos[1].leer, 'semana');
  assert.strictEqual(s.turnos[1].voz, 'Ahí va.');
});

test('finDe: una acción de la lista con sus argumentos, o una lectura sola; lo demás, nada', function () {
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'casa_ordenar', entrada: { b: 1, a: 2 } }], errores: [] }).firma,
    'accion:casa_ordenar:{"a":2,"b":1}', 'los argumentos en orden fijo');
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'whatsapp_enviar', entrada: {} }], errores: [] }), null, 'mandar mensajes no');
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'poner_alarma', entrada: {} }], errores: [] }), null, 'lo que depende de la hora no');
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'tele', entrada: {} }, { nombre: 'tele', entrada: {} }], errores: [] }), null, 'dos herramientas no');
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'tele', entrada: {} }], errores: ['falló'] }), null, 'si falló no');
  assert.strictEqual(finDe({ llamadas: [], leer: 'semana' }).firma, 'lectura:semana');
  assert.strictEqual(finDe({ llamadas: [], leer: 'whatsapp chat=34600' }), null, 'una lectura con argumentos no');
  assert.strictEqual(finDe({ llamadas: [], leer: 'internet' }), null, 'internet no');
  assert.strictEqual(finDe({ llamadas: [{ nombre: 'agenda', entrada: {} }], leer: '' }), null, 'mirar no es un reflejo');
  assert.strictEqual(estable({ z: [1, { b: 2, a: 1 }], a: 'x' }), '{"a":"x","z":[1,{"a":1,"b":2}]}');
});

test('candidatos: la misma frase, el mismo final, bastantes veces y en días distintos', function () {
  const llamadas = [
    llamadaDe('a', [turno(T0, 'Jarvis, enciende el jardín.', { herramienta: 'casa_ordenar', entrada: JARDIN })]),
    llamadaDe('b', [turno(T0 + DIA, 'Enciende el jardín, por favor', { herramienta: 'casa_ordenar', entrada: JARDIN }),
                    turno(T0 + DIA + 60000, 'Léeme la semana', { leer: 'semana' })]),
    llamadaDe('c', [turno(T0 + 3 * DIA, 'enciende el jardin', { herramienta: 'casa_ordenar', entrada: JARDIN }),
                    turno(T0 + 3 * DIA + 60000, 'pon las luces de fuera', { herramienta: 'casa_ordenar', entrada: JARDIN })]),
    llamadaDe('d', [turno(T0 + 4 * DIA, 'pon las luces de fuera', { herramienta: 'casa_ordenar', entrada: JARDIN })]),
  ];
  const c = candidatos(llamadas);
  assert.strictEqual(c.length, 1, JSON.stringify(c));
  assert.strictEqual(c[0].tipo, 'accion');
  assert.strictEqual(c[0].herramienta, 'casa_ordenar');
  assert.deepStrictEqual(c[0].entrada, JARDIN);
  assert.deepStrictEqual(c[0].frases, ['enciende el jardin', 'pon las luces de fuera'], 'las dos maneras de pedirlo');
  assert.strictEqual(c[0].veces, 5);
  assert.strictEqual(c[0].dias, 4);
  assert.strictEqual(c[0].voz, 'Hecho, señor.');
});

test('candidatos: lo que no es costumbre no se aprende', function () {
  const unDia = [0, 1, 2].map(function (i) {
    return llamadaDe('x' + i, [turno(T0 + i * 60000, 'enciende el jardín', { herramienta: 'casa_ordenar', entrada: JARDIN })]);
  });
  assert.deepStrictEqual(candidatos(unDia), [], 'tres veces el mismo día no es una costumbre');

  const distinto = [0, 1, 2].map(function (i) {
    return llamadaDe('y' + i, [turno(T0 + i * DIA, 'enciende el jardín', { herramienta: 'casa_ordenar', entrada: JARDIN })]);
  }).concat([llamadaDe('y3', [turno(T0 + 5 * DIA, 'enciende el jardín',
    { herramienta: 'casa_ordenar', entrada: { servicio: 'switch.turn_on', entidad: 'switch.jardin_izquierda_2' } })])]);
  assert.deepStrictEqual(candidatos(distinto), [], 'si una vez acabó de otra manera, no es un reflejo');

  const corregido = [0, 1, 2].map(function (i) {
    return llamadaDe('z' + i, [turno(T0 + i * DIA, 'enciende el jardín', { herramienta: 'casa_ordenar', entrada: JARDIN })]
      .concat(i === 2 ? [turno(T0 + i * DIA + 30000, 'no, que no, apágalo')] : []));
  });
  assert.deepStrictEqual(candidatos(corregido), [], 'si le corrigió justo después, no');

  const fallo = [0, 1, 2].map(function (i) {
    return llamadaDe('f' + i, [turno(T0 + i * DIA, 'enciende el jardín', { herramienta: 'casa_ordenar', entrada: JARDIN, error: i === 1 })]);
  });
  assert.deepStrictEqual(candidatos(fallo), [], 'si falló alguna vez, no');

  const largo = [0, 1, 2].map(function (i) {
    return llamadaDe('l' + i, [turno(T0 + i * DIA, 'enciende el jardín y ya que estás mira si la puerta de atrás está bien cerrada del todo', { herramienta: 'casa_ordenar', entrada: JARDIN })]);
  });
  assert.deepStrictEqual(candidatos(largo), [], 'una frase larga no es una orden de reflejo');
});

test('candidatos: las lecturas también', function () {
  const c = candidatos([0, 1, 2].map(function (i) {
    return llamadaDe('s' + i, [turno(T0 + i * DIA, '¿Qué tengo esta semana?', { leer: 'semana' })]);
  }));
  assert.strictEqual(c.length, 1);
  assert.deepStrictEqual({ tipo: c[0].tipo, que: c[0].que, frases: c[0].frases }, { tipo: 'lectura', que: 'semana', frases: ['que tengo esta semana'] });
  assert.strictEqual(c[0].herramienta, undefined);
});

test('aprenderReflejos: lee el mes, manda los candidatos con la llave del teléfono y escribe la sección', async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aprender-'));
  const sesiones = path.join(dir, 'sesiones');
  fs.mkdirSync(sesiones);
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { la: {
    url: 'http://127.0.0.1:8080/mcp/telefono', headers: { Authorization: 'Bearer llave' } } } }));
  const ahora = Date.now();
  [3, 2, 1].forEach(function (d, i) {
    fs.writeFileSync(path.join(sesiones, 's' + i + '.jsonl'),
      turno(ahora - d * DIA, '¿Qué tengo esta semana?', { leer: 'semana' }).join('\n'));
  });
  const o = opciones(['--aprender', '--trabajo', dir, '--sesiones', sesiones, '--backend', 'http://backend']);
  assert.strictEqual(o.aprender, true);
  assert.strictEqual(o.dias, 30);
  const pedidas = [];
  const texto = await aprenderReflejos(o, async function (url, init) {
    pedidas.push({ url: url, auth: init.headers.Authorization, cuerpo: JSON.parse(init.body) });
    return { ok: true, json: async function () { return { propuestos: 1, ya: 0, rechazados: 0 }; } };
  });
  assert.strictEqual(pedidas.length, 1);
  assert.strictEqual(pedidas[0].url, 'http://backend/telefono/reflejos/proponer');
  assert.strictEqual(pedidas[0].auth, 'Bearer llave');
  assert.strictEqual(pedidas[0].cuerpo.candidatos[0].que, 'semana');
  assert.match(texto, /«que tengo esta semana» → leer semana \(3 veces, 3 días\)/);
  assert.match(texto, /1 preguntados al móvil/);

  // Si el backend no está, el informe lo dice y no revienta
  const sin = await aprenderReflejos(o, async function () { throw new Error('sin red'); });
  assert.match(sin, /No se han podido mandar al backend \(sin red\)/);
});
