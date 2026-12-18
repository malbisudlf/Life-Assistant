/**
 * Los reflejos que se aprenden (2026-12-18): el repaso de la noche busca en las llamadas
 * del último mes lo que Mikel pide SIEMPRE con las mismas palabras y que SIEMPRE acaba
 * igual, y se lo propone como reflejo: la llamada lo cumplirá sin pasar por Claude
 * (`voice-app/lib/aprendidos.js`). Ver docs/REFLEJOS.md.
 *
 * Lógica pura sobre las llamadas que ya lee el repaso (`friccion.leerSesion`), sin modelo:
 *
 *   - **La misma frase**, limpia con el `frase.limpiar` de la llamada: lo que se aprende es
 *     exactamente lo que luego casará al oírla.
 *   - **El mismo final**: una sola herramienta de la lista de abajo, con los mismos
 *     argumentos, o una sola lectura (`📖 LEER: semana`) sin nada más. Si la misma frase
 *     acabó alguna vez de otra manera, no se aprende: es que no es un reflejo.
 *   - **Sin roces**: ni un fallo de la herramienta, ni un «que no» o una repetición justo
 *     después. Un turno que salió mal no enseña nada.
 *   - **Bastantes veces**: MIN_VECES en total y en MIN_DIAS días distintos. Un día raro no
 *     es una costumbre.
 *
 * Lo que sale son CANDIDATOS. Ninguno se enciende hasta que él dice que sí en el móvil; eso
 * lo decide el backend (`POST /telefono/reflejos/proponer`), que vuelve a validar la lista
 * de herramientas y la frontera de la casa.
 */
'use strict';

const path = require('path');

const { limpiar } = require(path.join(__dirname, '..', 'claude-phone', 'nuevos', 'voice-app', 'lib', 'frase.cjs'));

const MIN_VECES = 3;
const MIN_DIAS = 2;
const MAX_FRASE = 70;
const MAX_FRASES = 8;

// Lo que se puede repetir a ciegas: con los mismos argumentos deja la casa igual cada vez
// (encender, apagar, abrir, poner). La misma lista vigila el backend (`REFLEJO_ACCIONES`).
const ACCIONES = new Set([
  'casa_ordenar', 'tele', 'musica_control', 'musica_poner', 'pc_abrir', 'pc_multimedia',
  'pc_bloquear', 'encender_pc', 'apagar_pc', 'suspender_pc', 'casa_holograma', 'estoy_despierto',
]);
// Lo que la llamada lee entera sin Claude (`LECTURAS_TELEFONO` del backend).
const LECTURAS = new Set(['briefing', 'semana', 'correo', 'tareas', 'whatsapp']);

// Los roces que dicen que el turno anterior salió mal, y los del propio turno.
const ROCE_DESPUES = new Set(['corrige', 'se_repite']);
const ROCE_PROPIO = new Set(['herramienta_fallo', 'no_puede']);

/** JSON con las claves ordenadas: dos llamadas con los mismos argumentos, la misma firma. */
function estable(v) {
  if (Array.isArray(v)) return '[' + v.map(estable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + estable(v[k]); }).join(',') + '}';
  }
  return JSON.stringify(v);
}

/** Cómo acabó un turno, si es de los que se pueden volver reflejo; null si no. */
function finDe(turno) {
  const llamadas = turno.llamadas || [];
  if (llamadas.length === 1 && !(turno.errores || []).length && ACCIONES.has(llamadas[0].nombre) && !turno.leer) {
    const entrada = llamadas[0].entrada || {};
    return { tipo: 'accion', herramienta: llamadas[0].nombre, entrada: entrada,
             firma: 'accion:' + llamadas[0].nombre + ':' + estable(entrada) };
  }
  if (!llamadas.length && turno.leer && LECTURAS.has(turno.leer)) {
    return { tipo: 'lectura', que: turno.leer, firma: 'lectura:' + turno.leer };
  }
  return null;
}

function diaDe(cuando) {
  return isNaN(cuando) ? '' : new Date(cuando).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
}

/**
 * Los candidatos a reflejo de unas llamadas (las de `repasar.mirar`: `{ sesion, roces }`).
 * @returns {Array<{firma, tipo, herramienta?, entrada?, que?, frases, veces, dias, ultima, voz}>}
 */
function candidatos(llamadas, opciones) {
  const o = Object.assign({ minVeces: MIN_VECES, minDias: MIN_DIAS }, opciones || {});
  const porFrase = new Map();
  (llamadas || []).forEach(function (l) {
    const turnos = (l.sesion && l.sesion.turnos) || [];
    const roces = l.roces || [];
    turnos.forEach(function (t, i) {
      const frase = limpiar(t.dicho);
      if (!frase || frase.length > MAX_FRASE) return;
      const n = i + 1;
      const mal = roces.some(function (r) {
        return (r.turno === n && ROCE_PROPIO.has(r.tipo)) || (r.turno === n + 1 && ROCE_DESPUES.has(r.tipo));
      });
      const fin = finDe(t);
      if (!porFrase.has(frase)) porFrase.set(frase, []);
      porFrase.get(frase).push({ fin: fin, mal: mal, dia: diaDe(t.cuando), cuando: t.cuando, voz: t.voz });
    });
  });

  // Una frase vale si siempre acabó igual, bien y en algo que se pueda repetir.
  const porFirma = new Map();
  porFrase.forEach(function (veces, frase) {
    const firma = veces[0].fin && veces[0].fin.firma;
    if (!firma || veces.length < 2) return;
    if (!veces.every(function (v) { return v.fin && v.fin.firma === firma && !v.mal; })) return;
    if (!porFirma.has(firma)) porFirma.set(firma, { fin: veces[0].fin, frases: [], veces: [] });
    const g = porFirma.get(firma);
    g.frases.push({ frase: frase, n: veces.length });
    g.veces = g.veces.concat(veces);
  });

  const fuera = [];
  porFirma.forEach(function (g, firma) {
    const dias = new Set(g.veces.map(function (v) { return v.dia; }).filter(Boolean));
    if (g.veces.length < o.minVeces || dias.size < o.minDias) return;
    const ultima = g.veces.reduce(function (a, v) { return isNaN(v.cuando) ? a : Math.max(a, v.cuando); }, 0);
    const c = {
      firma: firma, tipo: g.fin.tipo,
      frases: g.frases.sort(function (a, b) { return b.n - a.n; }).slice(0, MAX_FRASES).map(function (f) { return f.frase; }),
      veces: g.veces.length, dias: dias.size,
      ultima: ultima ? new Date(ultima).toISOString() : '',
      // Lo que contestó Jarvis la última vez: así se oye en el móvil qué hará el reflejo.
      voz: String((g.veces.filter(function (v) { return v.cuando === ultima; })[0] || g.veces[0]).voz || '').slice(0, 160),
    };
    if (g.fin.tipo === 'accion') { c.herramienta = g.fin.herramienta; c.entrada = g.fin.entrada; }
    else c.que = g.fin.que;
    fuera.push(c);
  });
  return fuera.sort(function (a, b) { return b.veces - a.veces; });
}

module.exports = { candidatos, finDe, estable, ACCIONES, LECTURAS, MIN_VECES, MIN_DIAS };
