// El disco de las pelis: qué se puede borrar para hacer sitio, y por qué (docs/PELIS.md,
// «Limpieza del disco»). Lo mismo que `pelis_limpieza` en el chat, con su botón.
//
// Va aquí y no en Cartelera: la lógica, la lectura de los cinco perfiles con la clave del
// servidor de Jellyfin y el borrado por Radarr/Sonarr viven en el backend de Life
// Assistant; Cartelera entra con el usuario de quien la abre y es de toda la casa.
//
// Nada viene marcado: se elige, y el botón dice qué títulos borra y cuántos GB libera.
import { useState, useEffect, useCallback } from "react";

import { MONO, panelStyle, tituloStyle, COLOR_TONO,
         leerLimpieza, limpiarDisco, botonLimpieza } from "../../lib/dev";
import { Boton, Vacio } from "./ui";

const MESES = [3, 6, 12];

export default function Disco() {
  const [meses, setMeses]       = useState(6);
  const [datos, setDatos]       = useState(null);
  const [error, setError]       = useState("");
  const [leyendo, setLeyendo]   = useState(true);
  const [tic, setTic]           = useState(0);
  const [elegidas, setElegidas] = useState(() => new Set());
  const [borrando, setBorrando] = useState(false);
  const [hecho, setHecho]       = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const d = await leerLimpieza(meses);
        if (vivo) { setDatos(d); setError(""); setElegidas(new Set()); }
      } catch (e) {
        if (vivo) { setDatos(null); setError(e.message || "no se pudo consultar"); }
      } finally {
        if (vivo) setLeyendo(false);
      }
    })();
    return () => { vivo = false; };
  }, [meses, tic]);

  const recargar = useCallback(() => { setLeyendo(true); setTic(t => t + 1); }, []);

  const propuestas = datos?.propuestas || [];
  const { marcadas, texto } = botonLimpieza(propuestas, elegidas);

  function alternar(clave) {
    setElegidas(prev => {
      const otra = new Set(prev);
      if (otra.has(clave)) otra.delete(clave); else otra.add(clave);
      return otra;
    });
  }

  async function borrar() {
    setBorrando(true);
    try {
      const r = await limpiarDisco(marcadas);
      setHecho(r.dile_al_usuario_literalmente || "Hecho.");
    } catch (e) {
      setHecho(`No se ha podido: ${e.message}`);
    } finally {
      setBorrando(false);
      recargar();
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...panelStyle, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ ...tituloStyle, marginBottom: 0 }}>Sin volver a verla en</span>
        {MESES.map(m => (
          <Boton key={m} tono={m === meses ? "acento" : "normal"}
                 onClick={() => { setLeyendo(true); setMeses(m); }}>{m} meses</Boton>
        ))}
        <Boton onClick={recargar} disabled={leyendo}>{leyendo ? "mirando…" : "Volver a mirar"}</Boton>
      </div>

      {hecho && <div style={{ ...panelStyle, fontSize: 13 }}>{hecho}</div>}

      {error ? (
        <Vacio>No se ha podido mirar: {error}</Vacio>
      ) : !datos ? (
        <Vacio>Mirando Jellyfin, Radarr y Sonarr…</Vacio>
      ) : datos.ok === false ? (
        <Vacio>{datos.dile_al_usuario_literalmente || datos.error}</Vacio>
      ) : (
        <>
          <div style={{ ...panelStyle }}>
            <div style={tituloStyle}>
              {datos.perfiles_mirados} perfiles mirados · se pueden liberar {datos.gb_que_libera} GB
              {datos.gb_a_mano ? ` · ${datos.gb_a_mano} GB más, a mano` : ""}
            </div>
            {!propuestas.length && <Vacio>No hay nada que se pueda borrar sin pisar a nadie.</Vacio>}
            {propuestas.map(p => (
              <label key={p.clave} style={{
                display: "flex", gap: 10, alignItems: "baseline", padding: "6px 0",
                borderTop: "0.5px solid var(--border)", cursor: p.borrable ? "pointer" : "default",
              }}>
                <input type="checkbox" disabled={!p.borrable || borrando}
                       checked={elegidas.has(p.clave)} onChange={() => alternar(p.clave)} />
                <span style={{ fontFamily: MONO, fontSize: 12, minWidth: 64, textAlign: "right",
                               color: COLOR_TONO.accent }}>{p.gb} GB</span>
                <span style={{ fontSize: 13 }}>
                  {p.titulo}
                  <span style={{ color: "var(--muted2)" }}> · {p.motivo}</span>
                  {!p.borrable && p.a_mano && (
                    <span style={{ color: "var(--muted2)" }}> · a mano: {p.a_mano}</span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {texto && (
            <div style={{ ...panelStyle, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, flex: 1 }}>{texto}, con sus ficheros (no hay papelera).</span>
              <Boton tono="peligro" onClick={borrar} disabled={borrando}>
                {borrando ? "borrando…" : "Sí, borrar"}
              </Boton>
            </div>
          )}

          {!!datos.protegidas?.length && (
            <div style={{ ...panelStyle }}>
              <div style={tituloStyle}>No se tocan</div>
              {datos.protegidas.map((p, i) => (
                <div key={`${i}-${p.titulo}`} style={{ fontSize: 12, color: "var(--muted)", padding: "2px 0" }}>
                  {p.titulo} · {p.motivo}
                </div>
              ))}
            </div>
          )}

          {!!datos.carpetas_sueltas?.length && (
            <div style={{ ...panelStyle }}>
              <div style={tituloStyle}>Carpetas que Radarr y Sonarr no conocen (a mano)</div>
              {datos.carpetas_sueltas.map(n => (
                <div key={n} style={{ fontFamily: MONO, fontSize: 12, color: "var(--muted)" }}>{n}</div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
