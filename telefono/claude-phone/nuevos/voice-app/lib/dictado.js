/**
 * Parche 59: «Tome nota». Mikel suelta varias cosas de un tirón, con pausas y
 * rectificaciones, y Jarvis calla hasta que dice «ya está». Entonces va todo junto a Claude,
 * que lo convierte en UN lote (`encargos_lote`) con un solo sí.
 *
 * Un turno normal se cierra a los 0,7-1,2 s de silencio y a los 25 s de hablar, y contesta a
 * cada trozo. Aquí cada trozo se transcribe según cae (con el anticipo de siempre) y no se
 * contesta a ninguno:
 *   - acaba con «ya está», «eso es todo» o «he terminado» al final de una frase, o tras
 *     DICTADO_SILENCIO_MS (12 s) sin hablar, o a los DICTADO_MAX_MIN (5);
 *   - «cancela» u «olvídalo», como frase entera, lo tira;
 *   - si se corta la llamada, lo dicho no se pierde: queda como una idea.
 */
'use strict';

const { transcribirFrase } = require('./anticipo');

const FRASES = {
  empieza:   'Tomo nota, señor. Diga «ya está» cuando acabe.',
  nada:      'No he oído nada que apuntar, señor.',
  cancelado: 'Olvidado, señor.'
};

const AVISO =
  '[DICTADO: lo que sigue lo ha dicho de un tirón, con pausas y rectificaciones, y puede haber palabras ' +
  'mal oídas. Saca TODOS los encargos; si se corrige, vale lo último que diga. Con dos o más, UNA sola ' +
  'llamada a `encargos_lote` con todos y ninguna herramienta suelta (salvo `whatsapp_chats` o `agenda` ' +
  'para sacar ids); con uno, su herramienta. En VOICE_RESPONSE di solo «De acuerdo.» y pon la línea ' +
  '✅ CONFIRMAR: la llamada le lee la lista. Si a algo le falta un dato imprescindible, deja eso fuera del ' +
  'lote y pregúntaselo en VOICE_RESPONSE.] ';

function plano(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:«»"'…]/g, ' ').replace(/\s+/g, ' ').trim();
}

const DELANTE = '(?:(?:oye|vale|venga|eh|a ver|bueno|buenas|jarvis|mira|por favor)\\s)*';
const DETRAS = '(?:\\s(?:por favor|porfa|jarvis|vale|anda))*';
const ORDEN = new RegExp('^' + DELANTE + '(?:' + [
  '(?:toma|tome|tomame|coge) notas?(?: de (?:todo|todo esto|varias cosas|unas cosas|lo que te (?:diga|voy a decir)))?',
  '(?:ve|vete|vaya) (?:apuntando|tomando nota)',
  '(?:apunta|anota|apuntame|anotame) (?:todo esto|varias cosas|unas cosas|unas cuantas cosas)',
  '(?:te|le) voy a (?:dictar|soltar|decir) (?:todo|unas cosas|varias cosas|unas cuantas cosas)(?: de (?:golpe|un tiron|carrerilla))?',
  'modo dictado'
].join('|') + ')' + DETRAS + '$');
// «Toma nota: mañana dentista a las diez…»: sin pausa, la orden y el principio van juntos. Con
// «de que» detrás es una nota suelta, y esa ya la sabe tomar Claude.
const ORDEN_Y_SIGUE = /^((?:(?:oye|vale|venga|eh|a ver|bueno|buenas|jarvis|mira)[\s,.]+)*(?:toma|tome) notas?)\s*[,.:;…]+\s*(\S[\s\S]{3,})$/i;

/** null, o { resto } con lo que ya haya dictado en la misma frase. */
function pideDictado(texto) {
  if (process.env.DICTADO === '0') return null;
  if (ORDEN.test(plano(texto))) return { resto: '' };
  const m = ORDEN_Y_SIGUE.exec(String(texto || '').trim());
  return m ? { resto: m[2].trim() } : null;
}

const FIN = /[\s,.;:…]*(?:\by\s+)?(?:\b(?:ya\s+est[aá]|eso\s+es\s+todo|nada\s+m[aá]s|he\s+(?:terminado|acabado)|fin\s+del\s+dictado))(?:[\s,]+(?:jarvis|señor|gracias|vale))*[\s.!…]*$/i;
const CANCELA = /^(?:cancela(?:lo)?(?: todo)?|olvidalo(?: todo)?|olvida (?:eso|esto|todo)|dejalo|no apuntes nada)$/;

/** { texto, fin, cancela } de un trozo. */
function leerTrozo(trozo) {
  const t = String(trozo || '').trim();
  if (CANCELA.test(plano(t).replace(/^(?:no|espera|jarvis)\s/, ''))) return { texto: '', fin: true, cancela: true };
  if (FIN.test(t)) return { texto: t.replace(FIN, '').trim(), fin: true, cancela: false };
  return { texto: t, fin: false, cancela: false };
}

function entero(nombre, defecto) {
  const n = parseInt(process.env[nombre], 10);
  return Number.isFinite(n) && n > 0 ? n : defecto;
}

/**
 * Escucha hasta que acabe. Devuelve { texto, como }, con `como`: fin, silencio, tope,
 * cancelado o colgado. El oído queda cerrado.
 */
function escuchar(c, resto) {
  const session = c.session;
  const log = c.log || function () {};
  const silencioMs = entero('DICTADO_SILENCIO_MS', 12000);
  const topeMs = entero('DICTADO_MAX_MIN', 5) * 60000;
  const trozos = resto ? [resto] : [];
  const enCurso = new Set();
  return new Promise(function (resolve) {
    const empezo = Date.now();
    let ultima = Date.now();
    let como = null;
    const alHablar = function (u) {
      ultima = Date.now();
      const i = trozos.length;
      trozos.push('');
      const p = transcribirFrase(c.whisperClient, u, log).then(function (texto) {
        if (c.alOir) { try { c.alOir(u.audio, texto); } catch (e) { /* guardar no corta el dictado */ } }
        const t = leerTrozo(texto);
        trozos[i] = t.texto;
        if (t.cancela) { trozos.length = 0; acabar('cancelado'); } else if (t.fin) acabar('fin');
      }, function (e) { log('DICTADO: un trozo sin transcribir (' + e.message + ')'); })
        .then(function () { enCurso.delete(p); });
      enCurso.add(p);
    };
    const alCerrar = function () { acabar('colgado'); };
    const reloj = setInterval(function () {
      const ahora = Date.now();
      if (session._inSpeech) ultima = ahora;
      if (ahora - empezo > topeMs) acabar('tope');
      else if (ahora - ultima > silencioMs && !enCurso.size) acabar('silencio');
    }, Math.min(500, silencioMs / 4));
    function acabar(motivo) {
      if (como) return;
      como = motivo;
      clearInterval(reloj);
      session.off('utterance', alHablar);
      session.off('close', alCerrar);
      // Lo que aún se esté transcribiendo cuenta: son frases dichas antes de acabar.
      const tope = new Promise(function (r) { setTimeout(r, 6000).unref(); });
      Promise.race([Promise.all(Array.from(enCurso)), tope]).then(function () {
        if (motivo !== 'colgado') session.setCaptureEnabled(false);
        const texto = como === 'cancelado' ? '' : trozos.filter(Boolean).join(' ').trim();
        log('DICTADO: ' + motivo + ', ' + trozos.length + ' trozos, ' + texto.length + ' caracteres');
        resolve({ texto: texto, como: motivo });
      });
    }
    session.on('utterance', alHablar);
    session.on('close', alCerrar);
    session.setCaptureEnabled(true);
  });
}

async function guardarCortado(texto, fetchImpl) {
  const base = String(process.env.LECTURA_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  await (fetchImpl || fetch)(base + '/telefono/apunte', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (process.env.LECTURA_TOKEN || ''), 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto: ('Dictado que se cortó: ' + texto).slice(0, 2000) }),
    signal: AbortSignal.timeout(8000)
  });
}

/**
 * Si pide tomar nota, escucha el dictado entero. Devuelve null si no lo pedía;
 * { hecho: true } si no hay nada que pensar; o { texto, aviso } para Claude.
 */
async function atender(transcript, c) {
  const pedido = pideDictado(transcript);
  if (!pedido) return null;
  const log = c.log || function () {};
  const sigue = c.sigueActiva || function () { return true; };
  const decir = async function (frase) {
    if (sigue()) await c.endpoint.play(await c.ttsService.generateSpeech(frase, c.voiceId));
  };
  // Con el dictado ya empezado no se le corta para decirle cómo se hace.
  if (!pedido.resto) await decir(FRASES.empieza);
  else if (c.pitido && sigue()) await c.endpoint.play(c.pitido).catch(function () {});
  const r = await escuchar(c, pedido.resto);
  if (r.como === 'colgado' || !sigue()) {
    if (r.texto) {
      try { await guardarCortado(r.texto, c.fetch); log('DICTADO: cortado, guardado como idea'); }
      catch (e) { log('DICTADO: cortado y sin guardar (' + e.message + ')'); }
    }
    return { hecho: true };
  }
  if (r.como === 'cancelado') { await decir(FRASES.cancelado); return { hecho: true }; }
  if (!r.texto) { await decir(FRASES.nada); return { hecho: true }; }
  return { texto: r.texto, aviso: AVISO };
}

module.exports = { atender, pideDictado, leerTrozo, escuchar, AVISO, FRASES };
