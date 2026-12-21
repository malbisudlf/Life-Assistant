/**
 * El reloj de la copia del puente (`node --require hora-falsa.js server.js`).
 *
 * El simulador corre a las 03:40 y el puente le dice a Claude la hora en cada turno, así que
 * Jarvis contestaba a «¿qué tengo hoy?» con «son las tres y cuarenta, convendría dormir», y
 * el juez se lo apuntaba como roce (visto en 9 llamadas del 12 al 18 de diciembre de 2026).
 * Esto adelanta el reloj de ESE proceso, y de ningún otro, lo que diga SIMULADOR_DESFASE_MS.
 */
'use strict';

const desfase = parseInt(process.env.SIMULADOR_DESFASE_MS, 10) || 0;
if (desfase) {
  const DeVerdad = Date;
  globalThis.Date = class extends DeVerdad {
    constructor(...args) { if (args.length) super(...args); else super(DeVerdad.now() + desfase); }
    static now() { return DeVerdad.now() + desfase; }
  };
}
