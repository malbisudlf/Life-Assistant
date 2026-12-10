// La constelación: la infraestructura de casa como una red viva, en una capa de la vista
// J.A.R.V.I.S. Dos núcleos (caja y jacobo) y alrededor sus servicios como estrellas; cada
// una brilla según su salud, los enlaces lanzan pulsos de luz al ritmo de su actividad y el
// calor se ve como un halo. Tocar una estrella abre su ficha con métricas e incidencias.
//
// Los datos son los de `GET /jarvis/constelacion` (el Prometheus de caja, resumido en el
// backend) y se piden cada 10 s mientras está abierta. Es SVG con animaciones SMIL y CSS,
// sin motor gráfico ni dependencias; con `prefers-reduced-motion` no hay pulsos ni giros.
// La lógica pura (posiciones, colores, ritmos, fichas) está en src/lib/constelacion.js.
import { useEffect, useMemo, useState } from "react";
import { API, authHeaders, apiFetch } from "../../lib/api";
import {
  alertas, colocar, colocarEtiquetas, colorDe, duracionPulso, estrellasFondo, fichaDe, haloDe, pulsosDe, radioDe,
  resumenTexto, trazo, bytes, TEXTO_ESTADO,
} from "../../lib/constelacion";

const SIN_MOVIMIENTO = typeof window !== "undefined"
  && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const ANCHO = 1200;
const ALTO = 720;
const REFRESCO_MS = 10000;
const FONDO = estrellasFondo(160, ANCHO, ALTO);

function useConstelacion(fijos) {
  const [datos, setDatos] = useState(fijos || null);
  const [fallo, setFallo] = useState(null);
  useEffect(() => {
    if (fijos) return undefined;
    let vivo = true;
    let reloj = null;
    async function pedir() {
      try {
        const r = await apiFetch(`${API}/jarvis/constelacion`, { headers: authHeaders() });
        const d = r.ok ? await r.json() : null;
        if (!vivo) return;
        if (d?.ok) { setDatos(d); setFallo(null); } else setFallo(d?.motivo || "La constelación no contesta");
      } catch {
        if (vivo) setFallo("Sin conexión con el backend");
      }
      if (vivo) reloj = setTimeout(pedir, REFRESCO_MS);
    }
    pedir();
    return () => { vivo = false; clearTimeout(reloj); };
  }, [fijos]);
  return { datos, fallo };
}

function Pulsos({ d, actividad, color, inverso = false, grande = false }) {
  const n = pulsosDe(actividad);
  if (SIN_MOVIMIENTO || !n || !d) return null;
  const dur = duracionPulso(actividad);
  return Array.from({ length: n }, (_, i) => (
    <circle key={i} r={grande ? 3.4 : 2.2} fill={color} style={{ color }} className="jc-pulso">
      <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={d} begin={`-${((dur / n) * i).toFixed(2)}s`}
                     {...(inverso ? { keyPoints: "1;0", keyTimes: "0;1", calcMode: "linear" } : {})} />
    </circle>
  ));
}

function Nucleo({ n, p, elegido, onElegir }) {
  const color = colorDe(n.estado);
  const halo = haloDe(n.metricas?.temperatura);
  const cpu = n.metricas?.cpu;
  return (
    <g className={`jc-nodo jc-nucleo${elegido ? " elegido" : ""}`} transform={`translate(${p.x} ${p.y})`}
       role="button" tabIndex={0} aria-label={`${n.nombre}: ${TEXTO_ESTADO[n.estado] || n.estado}`}
       onClick={() => onElegir(n.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") onElegir(n.id); }}
       style={{ color }}>
      <circle r={58} fill="url(#jc-niebla)" opacity={0.55} />
      {halo.fuerza > 0 && <circle r={34 + halo.fuerza * 26} fill={halo.color} opacity={0.12 + halo.fuerza * 0.25} className="jc-halo" />}
      <circle r={44} className="jc-orbita jc-gira" stroke={color} />
      <circle r={36} className="jc-orbita jc-gira-inv" stroke={color} strokeDasharray="2 7" />
      {cpu != null && (
        <circle r={30} className="jc-arco" stroke={color} pathLength={100}
                strokeDasharray={`${Math.max(1, Math.round(cpu * 100))} 100`} transform="rotate(-90)" />
      )}
      <circle r={radioDe(n, true)} className="jc-nucleo-cuerpo" stroke={color} />
      <circle r={9} fill={color} className="jc-corazon" />
      <text y={-66} className="jc-nucleo-nombre" fill={color}>{n.nombre.toUpperCase()}</text>
      <text y={76} className="jc-nucleo-dato">
        {[cpu != null ? `CPU ${Math.round(cpu * 100)} %` : null,
          n.metricas?.temperatura != null ? `${Math.round(n.metricas.temperatura)} °C` : null]
          .filter(Boolean).join(" · ") || TEXTO_ESTADO[n.estado]}
      </text>
    </g>
  );
}

function Estrella({ s, p, etiqueta, elegido, onElegir }) {
  const color = colorDe(s.estado);
  const r = radioDe(s, false);
  const halo = haloDe(s.temperatura);
  // Dónde va su nombre lo decide `colocarEtiquetas` (que no se pise con nada); sin eso,
  // hacia fuera del núcleo.
  const fuera = Math.cos(p.ang ?? 0) >= 0;
  const e = etiqueta || { dx: fuera ? r + 7 : -(r + 7), dy: 0, ancla: fuera ? "start" : "end" };
  return (
    <g className={`jc-nodo jc-estrella jc-${s.estado}${elegido ? " elegido" : ""}`}
       transform={`translate(${p.x} ${p.y})`} role="button" tabIndex={0}
       aria-label={`${s.nombre}: ${TEXTO_ESTADO[s.estado] || s.estado}`}
       onClick={() => onElegir(s.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") onElegir(s.id); }}>
      {s.grupo === "ia" && halo.fuerza > 0 && (
        <circle r={r + 6 + halo.fuerza * 14} fill={halo.color} opacity={0.15 + halo.fuerza * 0.3} className="jc-halo" />
      )}
      <circle r={r * 3.2} fill={color} opacity={0.1} className="jc-brillo" />
      <circle r={r} fill={color} className="jc-estrella-cuerpo" />
      {(s.estado === "caido" || s.estado === "degradado") && (
        <circle r={r + 7} fill="none" stroke={color} className="jc-alarma" />
      )}
      {elegido && <circle r={r + 11} fill="none" stroke={color} className="jc-mira" />}
      <text x={e.dx} y={e.dy + 4} textAnchor={e.ancla} className="jc-etiqueta">{s.nombre}</text>
    </g>
  );
}

function Ficha({ nodo, onCerrar }) {
  if (!nodo) return null;
  const color = colorDe(nodo.estado);
  return (
    <aside className="jc-ficha" aria-live="polite" style={{ "--jc-col": color }}>
      <div className="jc-ficha-cab">
        <span className="jc-ficha-punto" />
        <span className="jc-ficha-nombre">{nodo.nombre}</span>
        {nodo.maquina && <span className="jc-ficha-maq">{nodo.maquina}</span>}
        <button type="button" className="jh-mini" onClick={onCerrar} aria-label="Cerrar la ficha">×</button>
      </div>
      {fichaDe(nodo).map(([k, v], i) => (
        <div key={`${k}-${i}`} className="jc-ficha-linea"><span>{k}</span><b>{v}</b></div>
      ))}
      <div className="jc-ficha-sub">Incidencias</div>
      {nodo.incidencias?.length
        ? nodo.incidencias.map(t => <div key={t} className="jc-ficha-incidencia">▸ {t}</div>)
        : <div className="jc-ficha-nada">Nada que contar, señor.</div>}
    </aside>
  );
}

/** La capa entera. `datosFijos` la pinta sin pedir nada (tests y capturas). */
export default function Constelacion({ onCerrar, datosFijos }) {
  const { datos, fallo } = useConstelacion(datosFijos);
  const [elegido, setElegido] = useState(null);
  const pos = useMemo(() => colocar(datos, ANCHO, ALTO), [datos]);
  const etiquetas = useMemo(() => colocarEtiquetas(datos, pos), [datos, pos]);
  const nodos = useMemo(() => {
    const m = {};
    (datos?.nucleos || []).forEach(n => { m[n.id] = n; });
    (datos?.servicios || []).forEach(s => { m[s.id] = s; });
    return m;
  }, [datos]);
  const avisos = useMemo(() => alertas(datos).slice(0, 5), [datos]);
  const tunel = (datos?.enlaces || []).find(e => e.tipo === "tunel");
  const dTunel = trazo(pos.caja, pos.jacobo, 0.1);

  useEffect(() => {
    function tecla(e) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (elegido) setElegido(null); else onCerrar();
    }
    // En captura: va antes que el Esc de la vista, que la cerraría entera.
    document.addEventListener("keydown", tecla, true);
    return () => document.removeEventListener("keydown", tecla, true);
  }, [elegido, onCerrar]);

  return (
    <div className="jc-capa" role="dialog" aria-label="La constelación de casa">
      <style>{CSS}</style>
      <header className="jc-cab">
        <div className="jc-titulo">Constelación<span className="jc-sub">caja · jacobo · {Object.keys(nodos).length} nodos</span></div>
        <div className="jc-resumen">{datos ? resumenTexto(datos.resumen) : ""}</div>
        <button type="button" className="jh-boton-fino" onClick={onCerrar} aria-label="Cerrar la constelación">✕</button>
      </header>
      {!datos && <div className="jc-espera">{fallo || "Trazando la constelación…"}</div>}
      {datos && (
        <div className={`jc-cuerpo${nodos[elegido] ? " con-ficha" : ""}`}>
          <svg className="jc-lienzo" viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="xMidYMid meet"
               onClick={e => { if (e.target === e.currentTarget) setElegido(null); }}>
            <defs>
              <radialGradient id="jc-niebla">
                <stop offset="0%" stopColor="#5ee7ff" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#5ee7ff" stopOpacity="0" />
              </radialGradient>
            </defs>
            <g aria-hidden="true">
              {FONDO.map((e, i) => <circle key={i} cx={e.x} cy={e.y} r={e.r} fill="#bfefff" opacity={e.o} className={i % 9 ? "" : "jc-titila"} />)}
            </g>
            {/* Los enlaces de cada servicio con su núcleo */}
            <g aria-hidden="true">
              {(datos.enlaces || []).filter(e => e.tipo === "servicio").map(e => {
                const d = trazo(pos[e.de], pos[e.a]);
                const color = colorDe(e.estado);
                return (
                  <g key={e.a}>
                    <path d={d} className={`jc-enlace jc-enlace-${e.estado}`} stroke={color} />
                    <Pulsos d={d} actividad={e.actividad} color={color} />
                  </g>
                );
              })}
            </g>
            {/* El túnel entre las dos máquinas: el puente que lo une todo */}
            {tunel && pos.caja && pos.jacobo && (
              <g aria-hidden="true">
                <path d={dTunel} className="jc-tunel-aura" stroke={colorDe(tunel.estado)} />
                <path d={dTunel} className="jc-tunel" stroke={colorDe(tunel.estado)} />
                <Pulsos d={dTunel} actividad={Math.max(0.2, tunel.actividad)} color="#ffffff" grande />
                <Pulsos d={dTunel} actividad={Math.max(0.2, tunel.actividad)} color={colorDe(tunel.estado)} grande inverso />
                <text x={(pos.caja.x + pos.jacobo.x) / 2} y={pos.caja.y - 46} className="jc-tunel-texto">
                  TÚNEL{tunel.bps != null ? ` · ${bytes(tunel.bps)}/s` : ""}{tunel.latencia_ms != null ? ` · ${Math.round(tunel.latencia_ms)} ms` : ""}
                </text>
              </g>
            )}
            {(datos.servicios || []).map(s => pos[s.id] && (
              <Estrella key={s.id} s={s} p={pos[s.id]} etiqueta={etiquetas[s.id]} elegido={elegido === s.id} onElegir={setElegido} />
            ))}
            {(datos.nucleos || []).map(n => pos[n.id] && (
              <Nucleo key={n.id} n={n} p={pos[n.id]} elegido={elegido === n.id} onElegir={setElegido} />
            ))}
          </svg>
          {/* La ficha no flota encima de nada: con ella abierta, el lienzo se encoge y le deja
              su columna (en el móvil va abajo, encima de la leyenda y la vigilancia). */}
          <Ficha nodo={nodos[elegido]} onCerrar={() => setElegido(null)} />
          <div className="jc-avisos" aria-live="polite">
            <div className="jh-panel-titulo">Vigilancia</div>
            {avisos.length === 0
              ? <div className="jc-ficha-nada">Todo en orden, señor.</div>
              : avisos.map(a => (
                <button key={a.id} type="button" className="jc-aviso" onClick={() => setElegido(a.id)}
                        style={{ "--jc-col": colorDe(a.estado) }}>
                  <span className="jc-ficha-punto" />{a.nombre}
                  <span className="jc-aviso-que">{a.incidencias?.[0] || TEXTO_ESTADO[a.estado]}</span>
                </button>
              ))}
            {fallo && <div className="jc-ficha-nada">Último intento: {fallo}</div>}
          </div>
          <div className="jc-leyenda" aria-hidden="true">
            {["arriba", "degradado", "caido", "dormido"].map(e => (
              <span key={e}><i style={{ background: colorDe(e) }} />{TEXTO_ESTADO[e]}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const CSS = `
.jc-capa {
  position: absolute; inset: 0; z-index: 30; display: flex; flex-direction: column;
  background: radial-gradient(ellipse 70% 60% at 50% 50%, rgba(8,28,40,.92), rgba(2,6,11,.97) 75%);
  animation: jcEntrada .5s ease-out;
}
.jc-cab { display: flex; align-items: center; gap: 18px; padding: max(14px, env(safe-area-inset-top)) 22px 6px; }
.jc-titulo {
  font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 20px; letter-spacing: .32em; text-transform: uppercase;
  color: #5ee7ff; text-shadow: 0 0 14px rgba(94,231,255,.55); display: flex; align-items: baseline; gap: 12px;
}
.jc-sub { font-family: 'DM Mono', monospace; font-size: 10px; letter-spacing: .14em; color: rgba(190,235,250,.55); text-shadow: none; }
.jc-resumen { flex: 1; text-align: right; font-family: 'DM Mono', monospace; font-size: 12px; color: rgba(190,235,250,.75); }
.jc-espera { flex: 1; display: grid; place-items: center; font-family: 'DM Mono', monospace; color: rgba(190,235,250,.7); }
.jc-cuerpo { position: relative; flex: 1; min-height: 0; }
.jc-lienzo { width: 100%; height: 100%; display: block; }

.jc-enlace { fill: none; stroke-width: 1; opacity: .32; }
.jc-enlace-caido { stroke-dasharray: 3 5; opacity: .55; }
.jc-enlace-dormido, .jc-enlace-sin_datos { stroke-dasharray: 1 6; opacity: .25; }
.jc-pulso { filter: drop-shadow(0 0 4px currentColor); }
.jc-tunel { fill: none; stroke-width: 2.2; opacity: .85; }
.jc-tunel-aura { fill: none; stroke-width: 12; opacity: .12; }
.jc-tunel-texto {
  font-family: 'DM Mono', monospace; font-size: 11px; letter-spacing: .16em; fill: rgba(217,246,255,.8); text-anchor: middle;
}

.jc-nodo { cursor: pointer; outline: none; }
.jc-nodo:focus-visible .jc-estrella-cuerpo, .jc-nodo:focus-visible .jc-nucleo-cuerpo { stroke: #fff; stroke-width: 2; }
.jc-orbita { fill: none; stroke-width: 1; opacity: .55; stroke-dasharray: 18 6 2 6; transform-box: fill-box; transform-origin: center; }
.jc-gira { animation: jcGiro 24s linear infinite; }
.jc-gira-inv { animation: jcGiro 16s linear infinite reverse; }
.jc-arco { fill: none; stroke-width: 3; opacity: .9; stroke-linecap: round; }
.jc-nucleo-cuerpo { fill: rgba(3,14,22,.92); stroke-width: 1.6; }
.jc-corazon { filter: drop-shadow(0 0 10px currentColor); animation: jcLatido 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.jc-nucleo-nombre { font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 17px; letter-spacing: .35em; text-anchor: middle; }
.jc-nucleo-dato { font-family: 'DM Mono', monospace; font-size: 11px; fill: rgba(217,246,255,.75); text-anchor: middle; }
.jc-halo { animation: jcRespira 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.jc-estrella-cuerpo { filter: drop-shadow(0 0 5px currentColor); transition: r .4s; }
.jc-estrella { color: #5ee7ff; }
.jc-degradado { color: #ffb547; } .jc-caido { color: #ff5f57; } .jc-dormido { color: #9d8cff; } .jc-sin_datos { color: #5d7380; }
.jc-brillo { transform-box: fill-box; transform-origin: center; }
.jc-alarma { stroke-width: 1.2; animation: jcOnda 1.6s ease-out infinite; transform-box: fill-box; transform-origin: center; }
.jc-mira { stroke-width: 1; stroke-dasharray: 4 3; animation: jcGiro 6s linear infinite; transform-box: fill-box; transform-origin: center; }
.jc-etiqueta { font-family: 'DM Mono', monospace; font-size: 11px; fill: rgba(217,246,255,.82); pointer-events: none; }
.jc-caido .jc-etiqueta { fill: #ff8a84; } .jc-degradado .jc-etiqueta { fill: #ffd08a; }
.jc-nodo:hover .jc-etiqueta, .jc-nodo.elegido .jc-etiqueta { fill: #fff; }
.jc-titila { animation: jcTitila 4s ease-in-out infinite; }

.jc-ficha, .jc-avisos {
  position: absolute; width: 270px; padding: 14px 16px; background: rgba(3,10,17,.9);
  border: 1px solid rgba(94,231,255,.22); font-size: 12.5px; color: #d9f6ff;
  clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px));
}
.jc-ficha { right: 22px; top: 12px; border-color: var(--jc-col); animation: jcEntrada .3s ease-out; }
/* Su propia columna: el lienzo se encoge (y se reescala, es un SVG) para dejarle sitio, así
   que no tapa ninguna estrella. Opaca por si acaso. */
.jc-ficha { background: rgba(3,10,17,.985); z-index: 2; }
.jc-lienzo { transition: width .35s ease-out; }
@media (min-width: 821px) { .jc-cuerpo.con-ficha .jc-lienzo { width: calc(100% - 300px); } }
.jc-avisos { left: 22px; bottom: 16px; }
.jc-ficha-cab { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.jc-ficha-punto { width: 8px; height: 8px; border-radius: 50%; background: var(--jc-col); box-shadow: 0 0 8px var(--jc-col); flex: none; }
.jc-ficha-nombre { font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 16px; letter-spacing: .12em; flex: 1; }
.jc-ficha-maq { font-family: 'DM Mono', monospace; font-size: 10px; color: rgba(190,235,250,.55); text-transform: uppercase; }
.jc-ficha-linea { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; border-bottom: 1px dashed rgba(94,231,255,.1); }
.jc-ficha-linea span { color: rgba(190,235,250,.6); }
.jc-ficha-linea b { font-family: 'DM Mono', monospace; font-weight: 500; text-align: right; }
.jc-ficha-sub { margin-top: 10px; font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 11px; letter-spacing: .25em; text-transform: uppercase; color: var(--jc-col, #5ee7ff); }
.jc-ficha-incidencia { margin-top: 4px; color: #ffd08a; }
.jc-ficha-nada { margin-top: 4px; color: rgba(190,235,250,.55); font-style: italic; }
.jc-aviso {
  display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; color: inherit;
  padding: 4px 0; font: inherit; text-align: left; cursor: pointer;
}
.jc-aviso-que { margin-left: auto; color: rgba(190,235,250,.6); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px; }
.jc-leyenda {
  position: absolute; right: 22px; bottom: 16px; display: flex; gap: 14px;
  font-family: 'DM Mono', monospace; font-size: 10.5px; color: rgba(190,235,250,.6);
}
.jc-leyenda i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; box-shadow: 0 0 6px currentColor; }

@keyframes jcGiro { to { transform: rotate(360deg); } }
@keyframes jcLatido { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.25); } }
@keyframes jcRespira { 0%, 100% { transform: scale(.92); } 50% { transform: scale(1.08); } }
@keyframes jcOnda { from { transform: scale(.8); opacity: .9; } to { transform: scale(1.9); opacity: 0; } }
@keyframes jcTitila { 0%, 100% { opacity: .15; } 50% { opacity: .8; } }
@keyframes jcEntrada { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
@media (max-width: 820px) {
  .jc-ficha { left: 12px; right: 12px; width: auto; top: auto; bottom: 12px; }
  .jc-avisos, .jc-leyenda { display: none; }
  .jc-sub { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .jc-capa, .jc-ficha, .jc-gira, .jc-gira-inv, .jc-corazon, .jc-halo, .jc-alarma, .jc-mira, .jc-titila { animation: none !important; }
}
`;
