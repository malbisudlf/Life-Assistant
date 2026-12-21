/**
 * Parche 59: Jarvis trabaja mientras hablan. Ver docs/LLAMADAS_PLUS.md.
 *
 * Hasta aquí una pregunta larga era música de espera hasta que Claude contestara (y a los
 * 30 s, «eso ha tardado demasiado»). Ahora hay dos formas de dejarla corriendo:
 *   - **sola**: si Claude no ha contestado en FONDO_MS (9 s), el puente suelta el turno, la
 *     conversación sigue en una copia de la sesión y Jarvis lo dice;
 *   - **a propósito**: Claude pone `⏳ APARTE: <encargo>` y sigue contestando.
 * Cuando el trabajo acaba, se le dice entre frase y frase, nunca encima de lo que esté
 * diciendo. Si ya ha colgado, el puente se lo cuenta llamándole.
 */
'use strict';

const axios = require('axios');

const URL_PUENTE = process.env.CLAUDE_API_URL || 'http://localhost:3333';
const MARCA = /⏳\s*APARTE:\s*([^\n]{4,600})/i;
const FRASE_FONDO = '🗣️ VOICE_RESPONSE: Esto me lleva un rato, señor. Sigo con ello; usted dígame, si necesita otra cosa.';
const VIDA_MS = 6 * 60000;

function fondoMs() {
  const n = parseInt(process.env.FONDO_MS || '9000', 10);
  return Number.isFinite(n) && n >= 0 ? n : 9000;
}

class Trabajos {
  /**
   * @param {string} callUuid
   * @param {Object} [o]
   * @param {Function} [o.log]
   * @param {Object}   [o.http] - axios, o un doble en los tests
   */
  constructor(callUuid, o) {
    const op = o || {};
    this.callUuid = callUuid;
    this.log = op.log || function () {};
    this.http = op.http || axios;
    this.listos = [];
    this.enCurso = 0;
    this.cerrado = false;
    /** Lo pone el bucle: despierta al oído si está esperando a que hable. */
    this.alAcabar = null;
  }

  /** Espera a que acabe `id` en segundo plano. `pedido`: lo que él pidió, para el aviso. */
  seguir(id, pedido) {
    this.enCurso++;
    const limite = Date.now() + VIDA_MS;
    const mirar = async () => {
      while (!this.cerrado && Date.now() < limite) {
        const r = await this.http.get(URL_PUENTE + '/trabajo/' + encodeURIComponent(id),
          { params: { espera: 20000 }, timeout: 25000 });
        if (r.data && r.data.listo) return r.data;
      }
      return null;
    };
    return mirar().catch((e) => { this.log('TRABAJO: se perdió (' + e.message + ')'); return null; })
      .then((d) => {
        this.enCurso--;
        if (this.cerrado) return;
        this.listos.push({ id: id, pedido: String(pedido || '').slice(0, 200),
                           respuesta: d && d.bien ? String(d.response || '') : '' });
        this.log('TRABAJO: ' + (d && d.bien ? 'acabado' : 'sin resultado'));
        if (this.alAcabar) { try { this.alAcabar(); } catch (e) { /* avisar no tumba nada */ } }
      });
  }

  /** Si Claude ha dejado un encargo aparte, lo lanza. */
  async encargarSiLoPide(respuesta, frase, devicePrompt) {
    const m = MARCA.exec(String(respuesta || ''));
    if (!m) return false;
    try {
      const r = await this.http.post(URL_PUENTE + '/trabajo',
        { callId: this.callUuid, encargo: m[1].trim(), frase: String(frase || ''), devicePrompt: devicePrompt },
        { timeout: 5000 });
      if (!r.data || !r.data.trabajo) throw new Error((r.data && r.data.error) || 'sin id');
      this.log('TRABAJO: aparte, ' + r.data.trabajo);
      this.seguir(r.data.trabajo, m[1]);
      return true;
    } catch (e) {
      this.log('TRABAJO: no se pudo dejar aparte (' + e.message + ')');
      this.listos.push({ id: '', pedido: m[1].slice(0, 200), respuesta: '' });
      return false;
    }
  }

  hayListo() { return this.listos.length > 0; }

  siguiente() {
    const t = this.listos.shift() || null;
    if (t && t.id) {
      // Contado: si cuelga ahora, el puente no le llama para repetírselo.
      this.http.post(URL_PUENTE + '/trabajo/' + encodeURIComponent(t.id) + '/contado', {}, { timeout: 5000 })
        .catch(function () {});
    }
    return t;
  }

  /** Al colgar: lo que falte lo cuenta el puente. */
  cerrar() { this.cerrado = true; this.alAcabar = null; }
}

/** Lo que Claude tiene que saber del trabajo que se acaba de contar. */
function avisoDe(t, dicho) {
  return '[Ha acabado lo que tenías aparte («' + t.pedido.replace(/[[\]«»]/g, ' ').trim() + '») y ya se lo has dicho: «' +
    dicho.replace(/[[\]]/g, ' ') + '». No lo repitas.] ';
}

function frasePara(t, extraer) {
  const linea = t.respuesta ? extraer(t.respuesta) : '';
  return linea ? 'Por cierto, señor, ya lo tengo. ' + linea : 'Señor, lo que tenía a medias no ha salido. Pídamelo otra vez si quiere.';
}

module.exports = { Trabajos, avisoDe, frasePara, fondoMs, FRASE_FONDO, MARCA };
