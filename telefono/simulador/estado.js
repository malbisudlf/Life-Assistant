/**
 * La memoria del mundo falso: lo que Jarvis apunta en una llamada simulada, queda apuntado.
 * Ver «El mundo se acuerda» en docs/SIMULADOR.md.
 *
 * Hasta el 2026-12-24 una herramienta que guarda contestaba lo que el caso trajera escrito de
 * antes, dijera Jarvis lo que dijera. Aquella noche pidió tres veces un aviso para el viernes
 * 25, bien, y las tres le contestaron «apuntado el sábado 26»: el caso salió como el fallo más
 * grave de Jarvis y era del simulador. Lo que GUARDA contesta ahora con lo que se le ha pedido,
 * con la misma forma que el backend, y lo que LISTA enseña lo guardado.
 *
 * Todo es memoria de este proceso: aquí no se guarda nada en ningún sitio.
 */
'use strict';

const crypto = require('crypto');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]?\d|2[0-3]):[0-5]\d$/;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «2026-12-24 10:30» en Madrid. */
function enMadrid(ms) {
  return new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16);
}

/** «jueves 24 de diciembre de 2026, a las 10:30», para quien inventa, habla o juzga. */
function ahoraDicho(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .replace(',', '') + ', a las ' + enMadrid(ms).slice(11);
}

function sumarDias(fecha, n) {
  const d = new Date(fecha + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** «hoy», «mañana», «el viernes 25/12»: como `_dia_txt` del backend. */
function diaDicho(fecha, hoy) {
  if (fecha === hoy) return 'hoy';
  if (fecha === sumarDias(hoy, 1)) return 'mañana';
  const d = new Date(fecha + 'T12:00:00Z');
  return 'el ' + DIAS[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1);
}

// Qué lista enseña cada herramienta de mirar, y con qué clave la da el backend.
const LISTAS = { mis_recordatorios: 'recordatorios', mis_alarmas: 'alarmas', agenda: 'eventos',
                 tareas: 'tareas', whatsapp_programados: 'programados' };
// Las que guardan o quitan: el mundo contesta por ellas aunque el caso traiga una respuesta.
const GUARDAN = ['recordarme', 'recordarme_en_un_lugar', 'recordarme_con_alguien', 'cancelar_recordatorio',
  'poner_alarma', 'cancelar_alarma', 'dejame_dormir', 'crear_evento', 'editar_evento', 'borrar_evento', 'crear_tarea',
  'guardar_idea'];

function fallo(motivo) { return { ok: false, motivo: motivo }; }

function crearEstado(mundoDelCaso, ahoraMs) {
  const ahora = function () { return enMadrid(ahoraMs()); };
  const listas = { recordatorios: [], alarmas: [], eventos: [], tareas: [], programados: [] };
  const sobre = {};    // lo demás que traía la respuesta escrita (`activo`, `desde`…)

  // Lo que el caso traiga escrito para una lista es lo que había antes de descolgar.
  Object.keys(LISTAS).forEach(function (h) {
    const puesto = (mundoDelCaso || {})[h];
    if (!puesto || typeof puesto !== 'object' || puesto._error) return;
    const clave = LISTAS[h];
    const suya = Array.isArray(puesto) ? null
      : (Array.isArray(puesto[clave]) ? clave : Object.keys(puesto).find(function (k) { return Array.isArray(puesto[k]); }));
    const filas = Array.isArray(puesto) ? puesto : (suya ? puesto[suya] : []);
    listas[clave] = filas.map(function (f) {
      return Object.assign({ id: crypto.randomUUID() }, typeof f === 'object' && f ? f : { texto: String(f) }); });
    sobre[clave] = {};
    if (!Array.isArray(puesto)) Object.keys(puesto).forEach(function (k) { if (k !== suya) sobre[clave][k] = puesto[k]; });
  });

  function quitar(clave, id) {
    const antes = listas[clave].length;
    listas[clave] = listas[clave].filter(function (f) { return String(f.id) !== String(id); });
    return listas[clave].length < antes;
  }

  function momento(args) {
    const fecha = String(args.fecha || '');
    const hora = String(args.hora || args.hora_inicio || '').padStart(5, '0');
    if (!FECHA.test(fecha) || !HORA.test(hora)) return { error: 'Necesito fecha (YYYY-MM-DD) y hora (HH:MM)' };
    if (fecha + ' ' + hora < ahora()) return { error: 'Esa hora ya ha pasado' };
    return { cuando: fecha + ' ' + hora };
  }

  const hacer = {
    recordarme: function (a) {
      const m = momento(a);
      if (m.error) return fallo(m.error);
      const fila = { id: crypto.randomUUID(), cuando: m.cuando, texto: String(a.texto || '') };
      listas.recordatorios.push(fila);
      return Object.assign({ ok: true }, fila);
    },
    recordarme_en_un_lugar: function (a) {
      const fila = Object.assign({ id: crypto.randomUUID() }, a);
      listas.recordatorios.push(fila);
      return Object.assign({ ok: true }, fila);
    },
    cancelar_recordatorio: function (a) {
      // El de verdad también dice que sí a un id que no existe, pero no a uno mal escrito.
      quitar('recordatorios', a.recordatorio_id);
      return { ok: true, id: a.recordatorio_id };
    },
    poner_alarma: function (a) {
      const dias = Array.isArray(a.repetir) ? a.repetir : [];
      let fecha = String(a.fecha || '');
      if (!fecha && dias.length) {
        for (let i = 0; i < 8 && !fecha; i++) {
          const d = sumarDias(ahora().slice(0, 10), i);
          const iso = new Date(d + 'T12:00:00Z').getUTCDay() || 7;
          if (dias.indexOf(iso) >= 0 && d + ' ' + String(a.hora).padStart(5, '0') > ahora()) fecha = d;
        }
      }
      const m = momento({ fecha: fecha, hora: a.hora });
      if (m.error) return fallo(m.error);
      const fila = { id: crypto.randomUUID(), cuando: m.cuando, etiqueta: String(a.etiqueta || ''), repetir: dias };
      listas.alarmas.push(Object.assign({ estado: 'armada', saltada: false }, fila));
      return Object.assign({ ok: true }, fila);
    },
    cancelar_alarma: function (a) {
      return quitar('alarmas', a.alarma_id) ? { ok: true, hecho: true, id: a.alarma_id }
        : { ok: true, hecho: false, motivo: 'esa alarma ya no estaba activa' };
    },
    dejame_dormir: function (a) {
      const tope = enMadrid(ahoraMs() + 24 * 3600 * 1000);
      const tocan = listas.alarmas.filter(function (f) {
        const cuando = String(f.cuando || '');
        if (a.dia && FECHA.test(String(a.dia))) { if (cuando.slice(0, 10) !== a.dia) return false; } else if (cuando > tope) return false;
        return !a.hora || cuando.slice(11) === String(a.hora).padStart(5, '0');
      });
      if (!tocan.length) return { ok: true, hecho: false, motivo: 'no hay ninguna alarma que saltar' };
      tocan.forEach(function (f) { f.saltada = !a.deshacer; });
      return { ok: true, hecho: true, dia: tocan[0].cuando.slice(0, 10), deshecho: Boolean(a.deshacer), cuantas: tocan.length,
               alarmas: tocan.map(function (f) { return { hora: String(f.cuando).slice(11), etiqueta: f.etiqueta || '' }; }) };
    },
    crear_evento: function (a) {
      if (!a.titulo) return fallo('Falta el título');
      if (!FECHA.test(String(a.fecha || ''))) return fallo('La fecha no tiene formato YYYY-MM-DD');
      const fila = { id: crypto.randomUUID(), titulo: a.titulo, dia: a.fecha, hora: a.hora_inicio || '00:00', lugar: a.lugar || null,
                     todo_el_dia: !a.hora_inicio };
      listas.eventos.push(fila);
      return { ok: true, id: fila.id, titulo: a.titulo, cuando: a.fecha + 'T' + fila.hora + ':00' };
    },
    editar_evento: function (a) {
      const f = listas.eventos.find(function (x) { return String(x.id) === String(a.evento_id); });
      if (!f) return fallo('Ese evento no está; saca el id de la herramienta `agenda`');
      if (a.titulo) f.titulo = a.titulo;
      if (a.fecha) f.dia = a.fecha;
      if (a.hora_inicio) f.hora = a.hora_inicio;
      return { ok: true, id: f.id, cambios: Object.keys(a).filter(function (k) { return k !== 'evento_id'; }).sort() };
    },
    borrar_evento: function (a) {
      return quitar('eventos', a.evento_id) ? { ok: true, id: a.evento_id }
        : fallo('Ese evento no está; saca el id de la herramienta `agenda`');
    },
    crear_tarea: function (a) {
      if (!a.titulo) return fallo('Falta el título');
      const fila = Object.assign({ id: crypto.randomUUID() }, a);
      listas.tareas.push(fila);
      return Object.assign({ ok: true }, fila);
    },
    guardar_idea: function (a) { return a.texto ? { ok: true, titulo: String(a.texto).slice(0, 60) } : fallo('El texto está vacío'); },
  };
  hacer.recordarme_con_alguien = hacer.recordarme_en_un_lugar;

  /** El resultado, o undefined si esto no es cosa de la memoria del mundo. */
  function usar(nombre, args) {
    if (hacer[nombre]) return hacer[nombre](args || {});
    const clave = LISTAS[nombre];
    if (!clave) return undefined;
    return Object.assign({}, sobre[clave], { [clave]: listas[clave].slice() });
  }

  return { usar: usar, guardar: function (clave, fila) { listas[clave].push(fila); }, hoy: function () { return ahora().slice(0, 10); } };
}

// ── Lo que se pregunta antes de hacer algo ────────────────────────────────────
// La misma pregunta que haría el backend (`_describir_…` y `_pregunta_hablada`). Con el «¿Lo
// hago?» de antes, el juez apuntaba que Jarvis no decía qué mensaje mandaba, y sí lo dice.

function nombreDeChat(chat, mundoDelCaso) {
  let hallado = null;
  (function mirar(x) {
    if (hallado || !x || typeof x !== 'object') return;
    if (String(x.chat || '') === String(chat) && x.nombre) { hallado = x; return; }
    Object.values(x).forEach(mirar);
    // También las búsquedas inventadas sobre la marcha, que van con sus argumentos en el nombre.
  })(Object.keys(mundoDelCaso || {}).filter(function (k) { return k.split(' ')[0] === 'whatsapp_chats'; })
    .map(function (k) { return mundoDelCaso[k]; }));
  if (!hallado) return 'al ' + chat;
  return hallado.grupo ? 'al grupo «' + String(hallado.nombre).replace(/^el grupo «|»$/g, '') + '»' : 'a ' + hallado.nombre;
}

function describir(herramienta, a, mundoDelCaso, hoy) {
  const texto = '«' + String(a.texto || a.mensaje || '') + '»';
  switch (herramienta) {
    case 'whatsapp_enviar': return 'Mandar por WhatsApp ' + nombreDeChat(a.chat, mundoDelCaso) + ': ' + texto;
    case 'whatsapp_programar': {
      const cuando = a.lugar ? 'al ' + (a.momento || 'llegar') + (a.momento === 'salir' ? ' de ' : ' a ') + a.lugar
        : diaDicho(FECHA.test(String(a.fecha || '')) ? a.fecha : hoy, hoy) + ' a las ' + a.hora;
      return 'Mandar por WhatsApp ' + cuando + ' ' + nombreDeChat(a.chat, mundoDelCaso) + ': ' + texto;
    }
    case 'garaje': return (a.accion === 'cerrar' ? 'Cerrar' : 'Abrir') + ' la puerta del garaje';
    case 'llamar_a_alguien': return 'Llamar a ' + a.nombre + ': ' + texto;
    case 'caja_reiniciar': return 'Reiniciar ' + (a.contenedor || a.que || 'el servicio');
    case 'encargos_lote': {
      const piezas = (Array.isArray(a.encargos) ? a.encargos : []).map(function (e) {
        const x = e.argumentos || {};
        const cuando = FECHA.test(String(x.fecha || '')) ? ', ' + diaDicho(x.fecha, hoy) + (x.hora || x.hora_inicio ? ' a las ' + (x.hora || x.hora_inicio) : '') : '';
        return (x.chat ? 'WhatsApp ' + nombreDeChat(x.chat, mundoDelCaso) + ': ' : '') + (x.titulo || x.texto || x.etiqueta || e.herramienta) + cuando;
      });
      return 'Son ' + piezas.length + ' cosas: ' + piezas.join('; ') + '.';
    }
    case 'borrar_idea': return 'Borrar ' + ((a.idea_ids || []).length > 1 ? 'las ' + a.idea_ids.length + ' notas' : 'la nota');
    default: return '';
  }
}

const VERBOS = { Mandar: 'Mando', Abrir: 'Abro', Cerrar: 'Cierro', Reiniciar: 'Reinicio', Borrar: 'Borro' };

function preguntaDe(herramienta, frase) {
  if (herramienta === 'llamar_a_alguien') return '¿Llamo a ' + frase.split(':')[0].replace('Llamar a ', '') + '?';
  if (herramienta === 'encargos_lote') return frase + ' ¿Todo?';
  const corte = frase.indexOf(' ');
  const verbo = VERBOS[frase.slice(0, corte)];
  return verbo ? '¿' + verbo + frase.slice(corte) + '?' : '';
}

module.exports = { crearEstado, describir, preguntaDe, ahoraDicho, enMadrid, GUARDAN, LISTAS };
