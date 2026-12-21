/**
 * Parche 59: la lista de trabajos aparte. Quién los pidió, si han acabado y si ya se lo han
 * contado. No sabe de Claude ni de procesos: recibe una promesa con la respuesta.
 *
 * Un trabajo se cuenta UNA vez: o lo dice la llamada (`contado`), o, si ha colgado, `contar`
 * (el backend le llama). Los que ya no interesan se olvidan a los VIDA_MS.
 */
'use strict';

const { randomUUID } = require('crypto');

const VIDA_MS = 15 * 60 * 1000;

function lineaDeVoz(respuesta) {
  const m = /VOICE_RESPONSE:\s*([^\n]+)/i.exec(String(respuesta || ''));
  return (m ? m[1] : '').replace(/\*+/g, '').trim();
}

class Trabajos {
  constructor({ contar, porLlamada = 2, log = () => {}, graciaMs = 1500 }) {
    this.contar = contar;
    this.porLlamada = porLlamada;
    this.log = log;
    // Lo que se espera tras colgar por si la llamada estaba diciéndolo justo entonces.
    this.graciaMs = graciaMs;
    this.todos = new Map();
    this.colgadas = new Set();
  }

  cabe(callId) {
    let n = 0;
    for (const t of this.todos.values()) if (t.callId === callId && !t.listo) n++;
    return n < this.porLlamada;
  }

  nuevo(callId, promesa) {
    const id = randomUUID();
    const t = { id, callId, listo: false, bien: false, response: '', contado: false, desde: Date.now() };
    this.todos.set(id, t);
    this.log(`TRABAJO ${id}: aparte (llamada ${callId})`);
    t.fin = promesa.then((r) => { t.bien = true; t.response = String(r || ''); },
      (e) => { this.log(`TRABAJO ${id}: falló (${e.message})`); })
      .then(() => {
        t.listo = true;
        this.log(`TRABAJO ${id}: ${t.bien ? 'hecho' : 'sin resultado'} en ${Date.now() - t.desde} ms`);
        const olvidar = setTimeout(() => this.todos.delete(id), VIDA_MS);
        if (olvidar.unref) olvidar.unref();
        if (this.colgadas.has(callId)) return this._porTelefono(t);
      });
    return id;
  }

  async mirar(id, esperaMs) {
    const t = this.todos.get(id);
    if (!t) return null;
    if (!t.listo && esperaMs > 0) {
      let reloj;
      await Promise.race([t.fin, new Promise((r) => { reloj = setTimeout(r, esperaMs); })]);
      clearTimeout(reloj);
    }
    return t;
  }

  contado(id) {
    const t = this.todos.get(id);
    if (!t) return false;
    t.contado = true;
    return true;
  }

  /** Ha colgado: lo que acabe a partir de ahora, y lo acabado sin contar, va por teléfono. */
  colgado(callId) {
    const suyos = Array.from(this.todos.values()).filter((t) => t.callId === callId && !t.contado);
    if (!suyos.length) return;
    this.colgadas.add(callId);
    const reloj = setTimeout(() => {
      for (const t of suyos) if (t.listo) this._porTelefono(t);
    }, this.graciaMs);
    if (reloj.unref) reloj.unref();
  }

  async _porTelefono(t) {
    if (t.contado) return;
    t.contado = true;
    const linea = t.bien ? lineaDeVoz(t.response) : '';
    try {
      await this.contar(linea || 'Lo que me pidió antes no ha salido. Pídamelo otra vez si quiere.');
      this.log(`TRABAJO ${t.id}: contado por teléfono`);
    } catch (e) {
      this.log(`TRABAJO ${t.id}: no se le pudo contar (${e.message})`);
    }
  }
}

module.exports = { Trabajos, lineaDeVoz };
