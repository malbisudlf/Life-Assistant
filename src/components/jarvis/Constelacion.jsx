// La constelación: el mapa de todo el stack (nube, IA, caja, jacobo, el Green, el PC y los
// aparatos) por zonas, con quién llama a quién, y encima la salud en vivo de lo que mide el
// Prometheus de caja: cada tarjeta con su punto de estado, los enlaces que laten al ritmo de
// la actividad, la cabecera de cada máquina con su CPU y su calor, y el túnel entre las dos.
// Tocar una tarjeta abre su ficha; pasar por encima enciende sus conexiones.
//
// Los datos vivos son los de `GET /jarvis/constelacion` y se piden cada 10 s mientras está
// abierta; sin ellos el mapa se pinta igual, sin puntos, y dice por qué. HTML + SVG, con pan y
// zoom propios (sin dependencias). El inventario y toda la lógica pura, en src/lib/constelacion.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API, authHeaders, apiFetch } from "../../lib/api";
import {
  CAPAS, TEXTO_ESTADO, alertas, ampliar, colorDe, encaje, enlaceRoto, fichaDe, filtrar, lineaNucleo,
  lineaServicio, maquetar, resumenTexto, ritmoEnlace, trazoFlotante, trazoTunel, vecinos, bytes,
} from "../../lib/constelacion";

const SIN_MOVIMIENTO = typeof window !== "undefined"
  && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const REFRESCO_MS = 10000;
const TODAS = Object.keys(CAPAS);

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

const alPulsar = fn => e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } };

function Zona({ z, nucleo, onElegir }) {
  return (
    <div className="mc-zona" style={{ left: z.x, top: z.y, width: z.w, height: z.h, "--zc": z.color }}>
      <div className="mc-zona-cab">
        <span className="mc-zona-nombre">{z.nombre}</span>
        <span className="mc-zona-sub">{z.sub}</span>
        {nucleo && (
          <span className="mc-nucleo" role="button" tabIndex={0} style={{ "--ec": colorDe(nucleo.estado) }}
                aria-label={`${nucleo.nombre}: ${TEXTO_ESTADO[nucleo.estado] || nucleo.estado}`}
                onClick={() => onElegir(`nucleo:${nucleo.id}`)} onKeyDown={alPulsar(() => onElegir(`nucleo:${nucleo.id}`))}>
            <i className={`mc-punto mc-${nucleo.estado}`} />{lineaNucleo(nucleo)}
          </span>
        )}
      </div>
    </div>
  );
}

function Tarjeta({ n, zona, activo, apagado, onElegir, onEncima }) {
  const v = n.vivo;
  const clase = ["mc-svc", activo ? "activo" : "", apagado ? "apagado" : "", v ? `mc-${v.estado}` : ""].join(" ");
  return (
    <div className={clase} role="button" tabIndex={0}
         style={{ left: n.x, top: n.y, width: n.w, height: n.h, "--ac": zona.color, "--ec": v ? colorDe(v.estado) : undefined }}
         aria-label={v ? `${n.nombre}: ${TEXTO_ESTADO[v.estado] || v.estado}` : n.nombre}
         onClick={() => onElegir(n.id)} onKeyDown={alPulsar(() => onElegir(n.id))}
         onMouseEnter={() => onEncima(n.id)} onMouseLeave={() => onEncima(null)}>
      <div className="mc-svc-nombre">{n.nombre}</div>
      <div className="mc-svc-tech">{v ? lineaServicio(v) || n.tech : n.tech}</div>
      {v && <i className={`mc-punto mc-${v.estado}`} title={TEXTO_ESTADO[v.estado]} />}
      {!v && n.marca && <span className={`mc-marca ${n.marca}`}>{n.marca}</span>}
      <div className="mc-svc-capas">{n.capas.map(c => <i key={c} style={{ background: CAPAS[c].color }} />)}</div>
    </div>
  );
}

function Ficha({ id, mapa, zonasPorId, onElegir, onCerrar }) {
  const esNucleo = id.startsWith("nucleo:");
  const nucleo = esNucleo ? mapa.nucleos[id.slice(7)] : null;
  const n = esNucleo ? null : mapa.porId[id];
  if (!n && !nucleo) return null;
  const z = zonasPorId[n ? n.zona : nucleo.id];
  const vivo = n ? n.vivo : nucleo;
  const salen = n ? mapa.enlaces.filter(e => e.de === id) : [];
  const entran = n ? mapa.enlaces.filter(e => e.a === id) : [];
  const fila = (otro, dir, e) => (
    <button key={dir + otro + (e.et || "")} type="button" className="mc-vecino" onClick={() => onElegir(otro)}>
      <span className="mc-dir" style={{ color: CAPAS[e.capa].color }}>{dir}</span>
      <span>{mapa.porId[otro].nombre}</span>
      {mapa.porId[otro].vivo && <i className={`mc-punto mc-${mapa.porId[otro].vivo.estado}`} />}
      <span className="mc-et">{e.et || zonasPorId[mapa.porId[otro].zona].nombre}</span>
    </button>
  );
  return (
    <aside className="mc-ficha" aria-live="polite">
      <button type="button" className="mc-x" onClick={onCerrar} aria-label="Cerrar la ficha">×</button>
      <div className="mc-ficha-zona" style={{ color: z.color }}>{esNucleo ? "máquina" : z.nombre}</div>
      <h2>{n ? n.nombre : nucleo.nombre}</h2>
      {n && <div className="mc-ficha-tech">{n.tech}</div>}
      {n && (
        <div className="mc-ficha-capas">
          {n.capas.map(c => <span key={c} style={{ color: CAPAS[c].color, borderColor: `${CAPAS[c].color}55` }}>{CAPAS[c].nombre}</span>)}
          {n.marca && <span className={`mc-marca-chip ${n.marca}`}>{n.marca}</span>}
        </div>
      )}
      {n && <p>{n.desc}</p>}
      {vivo && (
        <>
          <h3>En vivo</h3>
          {fichaDe(vivo).map(([k, v], i) => <div key={`${k}-${i}`} className="mc-linea"><span>{k}</span><b>{v}</b></div>)}
          {vivo.incidencias?.length
            ? vivo.incidencias.map(t => <div key={t} className="mc-incidencia">▸ {t}</div>)
            : <div className="mc-nada">Nada que contar, señor.</div>}
        </>
      )}
      {salen.length > 0 && <><h3>Llama a · {salen.length}</h3>{salen.map(e => fila(e.a, "→", e))}</>}
      {entran.length > 0 && <><h3>Le llaman · {entran.length}</h3>{entran.map(e => fila(e.de, "←", e))}</>}
    </aside>
  );
}

/** La capa entera. `datosFijos` la pinta sin pedir nada (tests y capturas). */
export default function Constelacion({ onCerrar, datosFijos }) {
  const { datos, fallo } = useConstelacion(datosFijos);
  const mapa = useMemo(() => maquetar(datos), [datos]);
  const zonasPorId = useMemo(() => Object.fromEntries(mapa.zonas.map(z => [z.id, z])), [mapa]);
  const [capas, setCapas] = useState(() => new Set(TODAS));
  const [busca, setBusca] = useState("");
  const [encima, setEncima] = useState(null);
  const [elegido, setElegido] = useState(null);
  const [vista, setVista] = useState({ x: 0, y: 0, k: 0.5 });
  const marco = useRef(null);
  const tocado = useRef(false);
  const arrastre = useRef(null);

  const visibles = useMemo(() => filtrar(mapa.nodos, capas, busca), [mapa, capas, busca]);
  const foco = encima ?? (elegido && mapa.porId[elegido] ? elegido : null);
  const iluminados = useMemo(() => (foco ? vecinos(mapa.enlaces, foco) : null), [foco, mapa]);
  const avisos = useMemo(() => alertas(datos, mapa.nodoDeVivo).slice(0, 5), [datos, mapa]);

  const ajustar = useCallback(() => {
    const el = marco.current;
    if (el) setVista(encaje(mapa.ancho, mapa.alto, el.clientWidth, el.clientHeight));
  }, [mapa.ancho, mapa.alto]);

  // Encaja al abrir y cada vez que cambia el tamaño, mientras no lo hayas movido tú.
  useEffect(() => {
    if (!tocado.current) ajustar();
    if (typeof ResizeObserver === "undefined" || !marco.current) return undefined;
    const ro = new ResizeObserver(() => { if (!tocado.current) ajustar(); });
    ro.observe(marco.current);
    return () => ro.disconnect();
  }, [ajustar]);

  // La rueda: pasiva no puede frenar el scroll de la página, así que va a mano.
  useEffect(() => {
    const el = marco.current;
    if (!el) return undefined;
    function rueda(e) {
      e.preventDefault();
      tocado.current = true;
      const r = el.getBoundingClientRect();
      setVista(v => ampliar(v, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top));
    }
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, []);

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

  function empezar(e) {
    if (e.target.closest?.(".mc-svc, .mc-nucleo, button")) return;
    arrastre.current = { px: e.clientX, py: e.clientY, x: vista.x, y: vista.y, movido: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function mover(e) {
    const a = arrastre.current;
    if (!a) return;
    const dx = e.clientX - a.px, dy = e.clientY - a.py;
    if (!a.movido && Math.hypot(dx, dy) < 4) return;
    a.movido = true;
    tocado.current = true;
    setVista(v => ({ ...v, x: a.x + dx, y: a.y + dy }));
  }
  function soltar() {
    const a = arrastre.current;
    arrastre.current = null;
    if (a && !a.movido) setElegido(null);
  }
  function zoomBoton(f) {
    const el = marco.current;
    tocado.current = true;
    setVista(v => ampliar(v, f, (el?.clientWidth || 0) / 2, (el?.clientHeight || 0) / 2));
  }
  const elegir = useCallback(id => setElegido(p => (p === id ? null : id)), []);
  const ir = useCallback(id => setElegido(id), []);
  const alternar = c => setCapas(p => {
    const n = new Set(p);
    if (n.has(c)) n.delete(c); else n.add(c);
    return n.size ? n : new Set([c]);
  });

  const tunel = mapa.tunel;
  const dTunel = trazoTunel(zonasPorId.caja, zonasPorId.jacobo);

  return (
    <div className="mc-capa" role="dialog" aria-label="La constelación de casa">
      <style>{CSS}</style>
      <div className={`mc-marco${elegido ? " con-ficha" : ""}`} ref={marco}
           onPointerDown={empezar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
        <div className="mc-lienzo" style={{ width: mapa.ancho, height: mapa.alto,
                                            transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.k})` }}>
          {mapa.zonas.map(z => <Zona key={z.id} z={z} nucleo={mapa.nucleos[z.id]} onElegir={ir} />)}
          <svg className="mc-aristas" width={mapa.ancho} height={mapa.alto} aria-hidden="true">
            <defs>
              {TODAS.map(c => (
                <marker key={c} id={`mc-flecha-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={CAPAS[c].color} />
                </marker>
              ))}
            </defs>
            {dTunel.d && (
              <g className="mc-tunel" style={{ "--tc": tunel ? colorDe(tunel.estado) : "#64748b" }}>
                <path d={dTunel.d} className="mc-tunel-aura" />
                <path d={dTunel.d} className={`mc-tunel-linea${tunel && !SIN_MOVIMIENTO ? " fluye" : ""}`} />
              </g>
            )}
            {mapa.enlaces.map((e, i) => {
              const a = mapa.porId[e.de], b = mapa.porId[e.a];
              const { d } = trazoFlotante(a, b);
              const tocada = !!iluminados && (e.de === foco || e.a === foco);
              const ves = visibles.has(e.de) && visibles.has(e.a);
              const op = iluminados ? (tocada ? 1 : 0.05) : ves ? 0.45 : 0.04;
              const roto = enlaceRoto(a, b);
              const ritmo = roto || SIN_MOVIMIENTO ? null : ritmoEnlace(e, a, b);
              return (
                <path key={i} d={d} className={`mc-arista${ritmo ? " fluye" : ""}${roto ? " rota" : ""}`}
                      markerEnd={`url(#mc-flecha-${e.capa})`}
                      style={{ stroke: roto ? colorDe("caido") : CAPAS[e.capa].color, opacity: op,
                               strokeWidth: tocada ? 2.2 : 1.3, animationDuration: ritmo ? `${ritmo}s` : undefined }} />
              );
            })}
          </svg>
          {dTunel.d && (
            <div className="mc-tunel-et" style={{ left: dTunel.mx, top: dTunel.my - 22 }}>
              TÚNEL{tunel?.bps != null ? ` · ${bytes(tunel.bps)}/s` : ""}{tunel?.latencia_ms != null ? ` · ${Math.round(tunel.latencia_ms)} ms` : ""}
            </div>
          )}
          {mapa.enlaces.map((e, i) => {
            if (!e.et) return null;
            // Solo las del foco: en reposo se pisarían con las tarjetas.
            if (!iluminados || (e.de !== foco && e.a !== foco)) return null;
            const { mx, my } = trazoFlotante(mapa.porId[e.de], mapa.porId[e.a]);
            return (
              <div key={`et${i}`} className="mc-arista-et" style={{ left: mx, top: my,
                     color: CAPAS[e.capa].color, borderColor: `${CAPAS[e.capa].color}66` }}>
                {e.et}
              </div>
            );
          })}
          {mapa.nodos.map(n => (
            <Tarjeta key={n.id} n={n} zona={zonasPorId[n.zona]} activo={foco === n.id}
                     apagado={iluminados ? !iluminados.has(n.id) : !visibles.has(n.id)}
                     onElegir={elegir} onEncima={setEncima} />
          ))}
        </div>
      </div>

      <header className="mc-cab">
        <div className="mc-titulo">J.A.R.V.I.S. · <b>CONSTELACIÓN</b></div>
        <div className="mc-resumen">{mapa.nodos.length} servicios · {mapa.enlaces.length} conexiones</div>
        <div className="mc-resumen mc-vivo">
          {datos ? resumenTexto(datos.resumen) : fallo ? null : "Conectando con Prometheus…"}
        </div>
        {fallo && <div className="mc-fallo">{fallo}</div>}
        <input className="mc-buscar" placeholder="Buscar servicio o tecnología…" value={busca}
               onChange={e => setBusca(e.target.value)} aria-label="Buscar en la constelación" />
        <div className="mc-chips">
          {TODAS.map(c => (
            <button key={c} type="button" className={`mc-chip${capas.has(c) ? " on" : ""}`} style={{ "--cc": CAPAS[c].color }}
                    onClick={() => alternar(c)} aria-pressed={capas.has(c)}>
              <i style={{ background: CAPAS[c].color }} />{CAPAS[c].nombre}
            </button>
          ))}
        </div>
        {datos && (
          <div className="mc-avisos" aria-live="polite">
            <div className="mc-avisos-t">Vigilancia</div>
            {avisos.length === 0
              ? <div className="mc-nada">Todo en orden, señor.</div>
              : avisos.map(a => (
                <button key={a.id} type="button" className="mc-aviso" onClick={() => ir(a.elegir)}>
                  <i className={`mc-punto mc-${a.estado}`} />{a.nombre}
                  <span className="mc-aviso-que">{a.incidencias?.[0] || TEXTO_ESTADO[a.estado]}</span>
                </button>
              ))}
          </div>
        )}
      </header>

      <button type="button" className="mc-cerrar" onClick={onCerrar} aria-label="Cerrar la constelación">✕</button>
      {elegido && <Ficha id={elegido} mapa={mapa} zonasPorId={zonasPorId} onElegir={ir} onCerrar={() => setElegido(null)} />}

      <div className="mc-zoom">
        <button type="button" onClick={() => zoomBoton(1.25)} aria-label="Acercar">+</button>
        <button type="button" onClick={() => zoomBoton(0.8)} aria-label="Alejar">−</button>
        <button type="button" onClick={() => { tocado.current = false; ajustar(); }} aria-label="Ver todo">⤢</button>
      </div>
      <div className="mc-leyenda" aria-hidden="true">
        {["arriba", "degradado", "caido", "dormido"].map(e => (
          <span key={e}><i className={`mc-punto mc-${e}`} />{TEXTO_ESTADO[e]}</span>
        ))}
        <span className="mc-leyenda-flujo">— — late con la actividad</span>
      </div>
    </div>
  );
}

const CSS = `
.mc-capa {
  --mc-texto: #dbeafe; --mc-tenue: #7b8ca6; --mc-cian: #22d3ee; --mc-borde: rgba(103,232,249,.18);
  --mc-panel: rgba(10,20,34,.93); --mc-mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
  --mc-sans: 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif;
  position: absolute; inset: 0; z-index: 30; overflow: hidden; color: var(--mc-texto); font-family: var(--mc-sans);
  background:
    radial-gradient(1200px 700px at 30% 20%, rgba(34,211,238,.07), transparent 60%),
    radial-gradient(900px 600px at 85% 80%, rgba(167,139,250,.06), transparent 60%),
    radial-gradient(rgba(148,163,184,.13) 1px, transparent 1.2px) 0 0 / 28px 28px,
    #050b14;
  animation: mcEntrada .35s ease-out;
}
.mc-marco { position: absolute; inset: 0; cursor: grab; touch-action: none; }
.mc-marco:active { cursor: grabbing; }
.mc-lienzo { position: absolute; left: 0; top: 0; transform-origin: 0 0; }

.mc-zona { position: absolute; border-radius: 18px; border: 1px solid color-mix(in srgb, var(--zc) 35%, transparent);
  background: linear-gradient(180deg, color-mix(in srgb, var(--zc) 8%, transparent), color-mix(in srgb, var(--zc) 2%, transparent) 70px, rgba(5,11,20,.35)); }
.mc-zona-cab { position: absolute; top: 14px; left: 18px; right: 18px; display: flex; align-items: baseline; gap: 12px; white-space: nowrap; }
.mc-zona-nombre { font-family: var(--mc-mono); font-size: 17px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--zc); }
.mc-zona-sub { font-size: 12px; color: var(--mc-tenue); overflow: hidden; text-overflow: ellipsis; }
.mc-nucleo { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; font-family: var(--mc-mono); font-size: 12px;
  padding: 3px 9px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--ec) 45%, transparent);
  color: var(--ec); background: color-mix(in srgb, var(--ec) 10%, transparent); cursor: pointer; outline: none; }
.mc-nucleo:hover, .mc-nucleo:focus-visible { background: color-mix(in srgb, var(--ec) 22%, transparent); }

.mc-svc { position: absolute; box-sizing: border-box; border-radius: 11px; padding: 9px 12px 8px 14px; background: rgba(9,18,31,.96);
  border: 1px solid rgba(148,163,184,.18); overflow: hidden; cursor: pointer; outline: none;
  transition: opacity .18s, border-color .18s, box-shadow .18s; }
.mc-svc::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--ac); }
.mc-svc:hover, .mc-svc:focus-visible { border-color: var(--ac); }
.mc-svc.activo { border-color: var(--ac); box-shadow: 0 0 0 1px var(--ac), 0 0 24px -4px var(--ac); }
.mc-svc.apagado { opacity: .16; }
.mc-svc.mc-caido { border-color: color-mix(in srgb, var(--ec) 60%, transparent); background: linear-gradient(90deg, rgba(248,113,113,.09), rgba(9,18,31,.96) 60%); }
.mc-svc.mc-degradado { border-color: color-mix(in srgb, var(--ec) 45%, transparent); }
.mc-svc.mc-dormido { opacity: .55; }
.mc-svc-nombre { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 22px; }
.mc-svc-tech { font-family: var(--mc-mono); font-size: 10.5px; color: var(--mc-tenue); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 30px; }
.mc-svc.mc-caido .mc-svc-tech { color: #fca5a5; }
.mc-svc-capas { position: absolute; right: 9px; bottom: 8px; display: flex; gap: 3px; }
.mc-svc-capas i { width: 6px; height: 6px; border-radius: 50%; display: block; }
.mc-svc > .mc-punto { position: absolute; top: 10px; right: 10px; }
.mc-marca { position: absolute; top: 8px; right: 9px; font-family: var(--mc-mono); font-size: 9px; padding: 1px 5px; border-radius: 4px; text-transform: uppercase; letter-spacing: .05em; }
.mc-marca.pendiente, .mc-marca-chip.pendiente { background: rgba(251,191,36,.15); color: #fbbf24; }
.mc-marca.parado, .mc-marca-chip.parado { background: rgba(248,113,113,.15); color: #f87171; }

.mc-punto { position: relative; display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #64748b; }
.mc-punto.mc-arriba { background: #34d399; box-shadow: 0 0 7px #34d399; }
.mc-punto.mc-degradado { background: #fbbf24; box-shadow: 0 0 7px #fbbf24; }
.mc-punto.mc-caido { background: #f87171; box-shadow: 0 0 7px #f87171; }
.mc-punto.mc-dormido { background: #a78bfa; }
.mc-punto.mc-caido::after, .mc-punto.mc-degradado::after { content: ''; position: absolute; inset: -4px; border-radius: 50%;
  border: 1px solid currentColor; color: inherit; animation: mcOnda 1.6s ease-out infinite; }
.mc-punto.mc-caido::after { border-color: #f87171; } .mc-punto.mc-degradado::after { border-color: #fbbf24; }

.mc-aristas { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
.mc-arista { fill: none; transition: opacity .18s; }
.mc-arista.fluye { stroke-dasharray: 6 5; animation: mcFlujo 1.2s linear infinite; }
.mc-arista.rota { stroke-dasharray: 2 6; }
.mc-tunel-aura { fill: none; stroke: var(--tc); stroke-width: 12; opacity: .12; }
.mc-tunel-linea { fill: none; stroke: var(--tc); stroke-width: 2.2; opacity: .85; }
.mc-tunel-linea.fluye { stroke-dasharray: 10 7; animation: mcFlujo 1s linear infinite; }
.mc-tunel-et, .mc-arista-et { position: absolute; transform: translate(-50%, -50%); pointer-events: none; white-space: nowrap; font-family: var(--mc-mono); }
.mc-tunel-et { font-size: 12px; letter-spacing: .14em; color: #cfe9f5; }
.mc-arista-et { font-size: 10px; padding: 1px 6px; border-radius: 5px; background: rgba(5,11,20,.9); border: 1px solid rgba(148,163,184,.2); color: var(--mc-tenue); z-index: 3; }
.mc-svc { z-index: 2; }

.mc-cab { position: absolute; top: 16px; left: 16px; z-index: 5; width: 330px; max-height: calc(100% - 32px); overflow-y: auto; box-sizing: border-box;
  padding: 14px 18px; background: var(--mc-panel); border: 1px solid var(--mc-borde); border-radius: 14px; backdrop-filter: blur(8px); }
.mc-titulo { font-family: var(--mc-mono); font-size: 12.5px; letter-spacing: .14em; color: var(--mc-cian); white-space: nowrap; }
.mc-titulo b { color: var(--mc-texto); }
.mc-resumen { font-size: 12px; color: var(--mc-tenue); margin-top: 4px; }
.mc-vivo { color: #a7f3d0; }
.mc-fallo { font-size: 12px; color: #fbbf24; margin-top: 4px; }
.mc-buscar { margin-top: 12px; width: 100%; box-sizing: border-box; background: rgba(2,6,12,.7); border: 1px solid rgba(148,163,184,.2);
  border-radius: 8px; padding: 8px 10px; color: var(--mc-texto); font: 13px var(--mc-sans); outline: none; }
.mc-buscar:focus { border-color: var(--mc-cian); }
.mc-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.mc-chip { font: 12px var(--mc-sans); padding: 5px 10px; border-radius: 999px; cursor: pointer; background: transparent;
  border: 1px solid rgba(148,163,184,.25); color: var(--mc-tenue); display: flex; align-items: center; gap: 6px; }
.mc-chip i { width: 8px; height: 8px; border-radius: 50%; display: block; }
.mc-chip.on { color: var(--mc-texto); border-color: var(--cc); background: color-mix(in srgb, var(--cc) 14%, transparent); }
.mc-avisos { margin-top: 14px; padding-top: 10px; border-top: 1px solid rgba(148,163,184,.14); }
.mc-avisos-t, .mc-ficha h3 { font-family: var(--mc-mono); font-size: 11px; letter-spacing: .16em; color: var(--mc-tenue); text-transform: uppercase; font-weight: 500; }
.mc-aviso { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: 0; color: inherit; padding: 5px 0; font: 13px var(--mc-sans); text-align: left; cursor: pointer; }
.mc-aviso:hover { color: #fff; }
.mc-aviso-que { margin-left: auto; color: var(--mc-tenue); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 150px; }
.mc-nada { margin-top: 4px; font-size: 12.5px; color: var(--mc-tenue); font-style: italic; }

.mc-cerrar { position: absolute; top: 16px; right: 16px; z-index: 6; width: 34px; height: 34px; border-radius: 10px; cursor: pointer;
  background: var(--mc-panel); border: 1px solid var(--mc-borde); color: var(--mc-texto); font-size: 14px; }
.mc-cerrar:hover { border-color: var(--mc-cian); }
.mc-ficha { position: absolute; top: 62px; right: 16px; bottom: 16px; z-index: 5; width: 340px; box-sizing: border-box; overflow-y: auto;
  padding: 20px; background: var(--mc-panel); border: 1px solid var(--mc-borde); border-radius: 14px; backdrop-filter: blur(8px); animation: mcEntrada .25s ease-out; }
.mc-x { position: absolute; top: 12px; right: 12px; background: none; border: 0; color: var(--mc-tenue); font-size: 18px; cursor: pointer; }
.mc-ficha-zona { font-family: var(--mc-mono); font-size: 11px; letter-spacing: .16em; text-transform: uppercase; }
.mc-ficha h2 { margin: 6px 0 2px; font-size: 22px; font-weight: 600; }
.mc-ficha h3 { margin: 18px 0 8px; }
.mc-ficha-tech { font-family: var(--mc-mono); font-size: 12px; color: var(--mc-tenue); }
.mc-ficha p { font-size: 14px; line-height: 1.55; color: #c3d1e6; }
.mc-ficha-capas { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.mc-ficha-capas span { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid; }
.mc-marca-chip { border-color: transparent !important; text-transform: uppercase; font-family: var(--mc-mono); }
.mc-linea { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: 13px; border-bottom: 1px dashed rgba(148,163,184,.12); }
.mc-linea span { color: var(--mc-tenue); }
.mc-linea b { font-family: var(--mc-mono); font-weight: 500; text-align: right; }
.mc-incidencia { margin-top: 6px; font-size: 13px; color: #fcd34d; }
.mc-vecino { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border: 0; border-radius: 8px; background: none;
  color: inherit; font: 13px var(--mc-sans); text-align: left; cursor: pointer; }
.mc-vecino:hover { background: rgba(148,163,184,.08); }
.mc-dir { font-family: var(--mc-mono); width: 14px; }
.mc-et { margin-left: auto; font-family: var(--mc-mono); font-size: 10.5px; color: var(--mc-tenue); }

.mc-zoom { position: absolute; left: 16px; bottom: 16px; z-index: 5; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: var(--mc-panel); border: 1px solid var(--mc-borde); }
.mc-zoom button { width: 32px; height: 30px; background: none; border: 0; border-bottom: 1px solid var(--mc-borde); color: var(--mc-texto); font-size: 16px; cursor: pointer; }
.mc-zoom button:last-child { border-bottom: 0; }
.mc-zoom button:hover { background: rgba(34,211,238,.1); }
.mc-leyenda { position: absolute; right: 16px; bottom: 16px; z-index: 4; display: flex; gap: 14px; align-items: center; padding: 7px 12px;
  border-radius: 10px; background: var(--mc-panel); border: 1px solid var(--mc-borde); font-family: var(--mc-mono); font-size: 10.5px; color: var(--mc-tenue); }
.mc-leyenda span { display: inline-flex; align-items: center; gap: 6px; }
.mc-marco.con-ficha ~ .mc-leyenda { right: 372px; }

@keyframes mcFlujo { to { stroke-dashoffset: -22; } }
@keyframes mcOnda { from { transform: scale(.7); opacity: .9; } to { transform: scale(1.9); opacity: 0; } }
@keyframes mcEntrada { from { opacity: 0; transform: scale(.99); } to { opacity: 1; transform: none; } }
@media (max-width: 820px) {
  .mc-cab { left: 10px; right: 58px; top: 10px; width: auto; max-height: 45%; }
  .mc-avisos, .mc-leyenda { display: none; }
  .mc-ficha { left: 10px; right: 10px; top: auto; bottom: 10px; width: auto; max-height: 55%; }
}
@media (prefers-reduced-motion: reduce) {
  .mc-capa, .mc-ficha, .mc-arista, .mc-tunel-linea, .mc-punto::after { animation: none !important; }
}
`;
