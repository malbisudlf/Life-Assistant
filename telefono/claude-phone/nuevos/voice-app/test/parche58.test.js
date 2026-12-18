// Parche 58: node voice-app/test/parche58.test.js (sin red ni teléfono)
// Los reflejos aprendidos (aprendidos.js) y cómo suena Mikel (prosodia.js).
const assert = require('assert');

process.env.LECTURA_TOKEN = 'llave-de-prueba';
process.env.LECTURA_URL = 'http://backend.invalido';
process.env.REFLEJOS_REFRESCO_MS = '3600000';

const prosodia = require('../lib/prosodia');
const aprendidos = require('../lib/aprendidos');
const { limpiar } = require('../lib/frase.cjs');
const reflejos = require('../lib/reflejos');

// ── Audio sintético: una voz de tono `f` con armónicos, y silencios ─────────────
function voz(segundos, tono, opciones) {
  const o = opciones || {};
  const fs = 16000;
  const n = Math.round(segundos * fs);
  const b = Buffer.alloc(n * 2);
  let fase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const f = typeof tono === 'function' ? tono(t) : tono;
    fase += 2 * Math.PI * f / fs;
    let s = 0;
    for (let k = 1; k <= 5; k++) s += Math.sin(k * fase) / k;
    let a = 0.25;
    if (o.huecos && o.huecos.some(function (h) { return t >= h[0] && t < h[1]; })) a = 0;
    const ruido = (Math.random() - 0.5) * 0.002;
    b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round((s * a + ruido) * 32767))), i * 2);
  }
  return b;
}

// El tono se mide bien en lo que da un teléfono (50-400 Hz)
for (const f of [110, 180, 240]) {
  const r = prosodia.rasgos(voz(3, f), 16000, 'enciende las luces del jardín por favor');
  assert.ok(r, 'mide algo a ' + f + ' Hz');
  assert.ok(Math.abs(r.tono - f) / f < 0.05, f + ' Hz medido como ' + r.tono);
  assert.ok(r.sonora > 0.8, 'casi todo es voz sonora a ' + f + ' Hz: ' + r.sonora);
  assert.ok(r.tono_var < 0.5, 'tono plano, poca variación: ' + r.tono_var);
}

// Un tono que sube y baja varía más que uno plano
const vivo = prosodia.rasgos(voz(3, function (t) { return 150 + 50 * Math.sin(2 * Math.PI * 0.8 * t); }), 16000, 'hola qué tal');
const plano = prosodia.rasgos(voz(3, 150), 16000, 'hola qué tal');
assert.ok(vivo.tono_var > plano.tono_var + 2, 'la entonación se nota: ' + vivo.tono_var + ' frente a ' + plano.tono_var);

// Las pausas dentro de la frase y el ritmo
const conPausas = prosodia.rasgos(voz(4, 130, { huecos: [[1, 1.8], [2.6, 3]] }), 16000, 'uno dos tres cuatro cinco seis');
assert.ok(conPausas.pausas > 0.2 && conPausas.pausas < 0.45, 'pausas: ' + conPausas.pausas);
assert.ok(Math.abs(conPausas.habla - 2.8) < 0.3, 'segundos de habla: ' + conPausas.habla);
assert.strictEqual(prosodia.silabas('Enciende la luz del jardín'), 8);
assert.ok(Math.abs(conPausas.ritmo - prosodia.silabas('uno dos tres cuatro cinco seis') / conPausas.habla) < 0.01);

// Lo corto o mudo no se mide
assert.strictEqual(prosodia.rasgos(voz(0.5, 130), 16000, 'sí'), null, 'medio segundo no da');
assert.strictEqual(prosodia.rasgos(Buffer.alloc(16000 * 2 * 3), 16000, 'nada'), null, 'silencio no da');
assert.strictEqual(prosodia.rasgos(null, 16000, 'x'), null);

(async function () {
  // ── El cajón: solo sale lo que reclama un turno suyo, y solo números ─────────
  const enviados = [];
  const fetchFalso = async function (url, init) { enviados.push({ url: url, cuerpo: JSON.parse(init.body) }); return { ok: true }; };
  prosodia.apuntar(voz(3, 140), 16000, 'Pon el jardín.');
  prosodia.apuntar(voz(3, 200), 16000, 'Lo que dice el otro en una llamada por mí.');
  const r = await prosodia.alTurno('Pon el jardín.', 'uuid-1', { fetchImpl: fetchFalso });
  assert.ok(r && Math.abs(r.tono - 140) < 7, 'mide el turno reclamado');
  assert.strictEqual(enviados.length, 1);
  assert.ok(/\/telefono\/voz-rasgos$/.test(enviados[0].url));
  assert.deepStrictEqual(Object.keys(enviados[0].cuerpo).sort(), ['llamada', 'rasgos']);
  assert.ok(!JSON.stringify(enviados[0].cuerpo).includes('jardín'), 'el texto no viaja');
  assert.strictEqual(await prosodia.alTurno('Pon el jardín.', 'uuid-1', { fetchImpl: fetchFalso }), null, 'una vez');
  assert.strictEqual(await prosodia.alTurno('Otra frase que nadie apuntó', 'uuid-1', { fetchImpl: fetchFalso }), null);
  assert.strictEqual(enviados.length, 1, 'lo que nadie reclama no sale');
  process.env.PROSODIA = '0';
  prosodia.apuntar(voz(3, 140), 16000, 'apagado');
  assert.strictEqual(await prosodia.alTurno('apagado', 'x', { fetchImpl: fetchFalso }), null, 'PROSODIA=0');
  delete process.env.PROSODIA;

  // ── Los reflejos aprendidos ──────────────────────────────────────────────────
  assert.strictEqual(aprendidos.cargar([
    { id: 'r1', tipo: 'accion', herramienta: 'casa_ordenar', resumen: 'la luz del porche', frases: ['enciende el porche', 'pon la luz del porche'] },
    { id: 'r2', tipo: 'lectura', que: 'semana', frases: ['que tengo esta semana'] },
    { id: 'r3', tipo: 'lectura', que: 'semana chat=x', frases: ['no vale'] },
    { id: 'r4', tipo: 'otro', frases: ['tampoco'] },
  ]), 3, 'solo entran los que se pueden cumplir');
  assert.strictEqual(aprendidos.buscar('Jarvis, enciende el porche, por favor.').id, 'r1', 'con lo de más por delante y por detrás');
  assert.strictEqual(aprendidos.buscar('Pon la luz del porche').id, 'r1');
  assert.strictEqual(aprendidos.buscar('¿Qué tengo esta semana?').id, 'r2');
  assert.strictEqual(aprendidos.buscar('enciende el porche cuando llegue'), null, 'frase entera o nada');
  assert.strictEqual(aprendidos.buscar('no vale'), null);
  assert.strictEqual(limpiar('Oye Jarvis, ¿puedes encender el porche, porfa?'), 'encender el porche');

  // Una acción: la hace el backend por su id y la llamada dice lo que contesta
  const pedidas = [];
  const dichas = [];
  const p = {
    endpoint: { play: async function () {}, api: async function () {}, uuid: 'u' },
    session: null,
    ttsService: { generateSpeech: async function (t) { dichas.push(t); return 'url'; } },
    voiceId: 'v', log: function () {}, sigueActiva: function () { return true; },
    fetchImpl: async function (url, init) {
      pedidas.push({ url: url, metodo: init.method });
      return { json: async function () { return { ok: true, frase: 'Porche encendido, señor.' }; } };
    },
  };
  const hecho = await aprendidos.atender('Enciende el porche.', p);
  assert.ok(hecho, 'lo ha cumplido');
  assert.strictEqual(pedidas[0].url, 'http://backend.invalido/telefono/reflejo/r1');
  assert.strictEqual(pedidas[0].metodo, 'POST');
  assert.deepStrictEqual(dichas, ['Porche encendido, señor.']);
  assert.ok(/reflejo aprendido \(la luz del porche\)/.test(hecho.aviso), 'Claude se entera: ' + hecho.aviso);
  assert.strictEqual(await aprendidos.atender('Cuéntame un chiste', p), null, 'lo demás lo piensa Claude');

  // Si el backend dice que no, se dice y Claude se entera
  p.fetchImpl = async function () { return { json: async function () { return { ok: false, motivo: 'Ese reflejo ya no está activo' }; } }; };
  const mal = await aprendidos.atender('enciende el porche', p);
  assert.ok(/ha fallado/.test(mal.aviso));
  assert.ok(/ya no está activo/.test(dichas[dichas.length - 1]));

  // Por la puerta de siempre: los fijos van primero, y el turno se mide
  aprendidos.cargar([{ id: 'r9', tipo: 'accion', frases: ['apaga la tele'] }]);
  assert.ok(reflejos.interpretar('apaga la tele'), 'apagar la tele es un reflejo fijo');
  process.env.REFLEJOS_APRENDIDOS = '0';
  assert.strictEqual(aprendidos.buscar('enciende el porche'), null, 'REFLEJOS_APRENDIDOS=0');
  delete process.env.REFLEJOS_APRENDIDOS;

  // La lista del backend: si falla, se queda la que había, y no lanza
  aprendidos.cargar([{ id: 'r1', tipo: 'accion', frases: ['enciende el porche'] }]);
  await aprendidos.refrescar(async function () { throw new Error('sin red'); });
  assert.ok(aprendidos.buscar('enciende el porche'), 'sin red, sigue la lista de antes');
  await aprendidos.refrescar(async function () { return { json: async function () { return { ok: true, reflejos: [] }; } }; });
  assert.strictEqual(aprendidos.buscar('enciende el porche'), null, 'olvidado en el backend, olvidado aquí');

  console.log('parche 58: todo bien');
})().catch(function (e) { console.error(e); process.exit(1); });
