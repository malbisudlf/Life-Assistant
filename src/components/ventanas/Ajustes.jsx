import { DAYS_ES, formatShortDate, isoHoy, isoToDdMmYyyy, permisoNotificaciones } from "../../lib/helpers";
import { AvisoEscritura, DateInput } from "../comunes";

// El panel ⚙ (ver «Panel ⚙ de ajustes» en docs/FRONTEND.md). No guarda nada suyo: el estado y
// lo que se manda al backend siguen en `Dashboard.jsx`.
export default function Ajustes({
  bodyGoalFat, bodyGoalWeight, briefCfg, briefError, briefGuardando, cambioSugerido,
  cargarEstadoSistema, changeNumColumns, corteDispositivo, deleteTrainingSession, dispositivoError,
  dispositivoFecha, dispositivoGuardando, dispositivoNombre, exportData, exportError, exporting,
  filasEstadoDelDashboard, guardarBriefAjustes, guardarCambioDispositivo, healthAjustes,
  moveWidget, notificationsEnabled, numColumns, resumenEstado, setBodyGoalFat, setBodyGoalWeight,
  setBodyGoals, setDispositivoFecha, setDispositivoNombre, setIsEditMode, setNotificationsEnabled,
  setShowSettings, setTrainingDays, setTrainingSettingsPrice, setTrainingSettingsSpp, setZonaDev,
  simpleMode, simpleWidgetConfig, sysLoading, sysStatus, toggleSimpleMode, toggleWidget, training,
  trainingDays, trainingError, trainingSettingsPrice, trainingSettingsSaving, trainingSettingsSpp,
  updateTrainingClient, widgetConfig,
}) {
  return (
    <>
      <div onClick={() => setShowSettings(false)} style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", zIndex: 200,
      }} />
      <div style={{
        position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
        background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
        borderRadius: 16, padding: "28px 32px", zIndex: 201,
        width: "min(340px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
        maxHeight: "90vh", overflowY: "auto",
      }}>
        <div style={{ marginBottom: 18, paddingBottom: 16, borderBottom: "0.5px solid var(--border)" }}>
          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Modo de vista</div>
          <div style={{ display: "flex", gap: 6 }}>
            {[["full", "Completo"], ["simple", "Simple"]].map(([mode, label]) => {
              const active = mode === "simple" ? simpleMode : !simpleMode;
              return (
                <button key={mode} onClick={() => { if (active) return; toggleSimpleMode(); }} aria-pressed={active} style={{
                  flex: 1, padding: "6px 0",
                  background: active ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                  border: `0.5px solid ${active ? "var(--accent)" : "var(--border2)"}`,
                  borderRadius: 6, color: active ? "var(--accent)" : "var(--muted)",
                  fontSize: 12, fontWeight: active ? 600 : 400,
                  cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                }}>{label}</button>
              );
            })}
          </div>
          <div style={{ fontSize: 10, color: "var(--muted2)", marginTop: 6, lineHeight: 1.4 }}>
            Cada modo recuerda sus propios widgets. {simpleMode
              ? "El modo simple se adapta a la orientación del móvil (vertical / horizontal)."
              : "Estás editando los del modo completo."}
          </div>
        </div>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, color: "var(--text)", marginBottom: 14, letterSpacing: "0.04em" }}>
          Widgets · {simpleMode ? "modo simple" : "modo completo"}
        </div>
        {/* Columnas y distribución solo aplican al grid del modo completo. */}
        {!simpleMode && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Columnas</div>
            <div style={{ display: "flex", gap: 6 }}>
              {[2, 3].map(n => (
                <button key={n} onClick={() => changeNumColumns(n)} aria-label={`${n} columnas`} aria-pressed={numColumns === n} style={{
                  flex: 1, padding: "6px 0",
                  background: numColumns === n ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                  border: `0.5px solid ${numColumns === n ? "var(--accent)" : "var(--border2)"}`,
                  borderRadius: 6, color: numColumns === n ? "var(--accent)" : "var(--muted)",
                  fontSize: 12, fontWeight: numColumns === n ? 600 : 400,
                  cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                }}>{n}</button>
              ))}
            </div>
          </div>
        )}
        {!simpleMode && (
          <button onClick={() => { setShowSettings(false); setIsEditMode(true); }} style={{
            width: "100%", marginBottom: 14, padding: "9px 0",
            background: "rgba(200,169,110,0.1)", border: "0.5px solid rgba(200,169,110,0.35)",
            borderRadius: 8, color: "var(--accent)", fontSize: 12, cursor: "pointer",
            fontFamily: "'DM Sans', sans-serif", letterSpacing: "0.03em",
          }}>Editar distribución →</button>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {(simpleMode ? simpleWidgetConfig : widgetConfig).map((w, i, arr) => (
            <div key={w.id} style={{
              display: "flex", alignItems: "center", gap: 10,
              padding: "8px 10px", borderRadius: 8,
              background: "rgba(255,255,255,0.03)", border: "0.5px solid rgba(255,255,255,0.06)",
            }}>
              {/* Pinta una casilla, así que se anuncia como tal: sin esto era un botón
                  sin nombre ni estado, imposible de distinguir de los otros veinte. */}
              <button onClick={() => toggleWidget(w.id)} role="checkbox" aria-checked={w.visible}
                aria-label={`Mostrar ${w.label}`} style={{
                width: 16, height: 16, borderRadius: 4,
                border: `0.5px solid ${w.visible ? "var(--accent)" : "rgba(255,255,255,0.2)"}`,
                background: w.visible ? "var(--accent)" : "transparent",
                cursor: "pointer", flexShrink: 0, padding: 0,
              }} />
              <span style={{ flex: 1, fontSize: 13, color: w.visible ? "var(--text)" : "var(--muted)", fontFamily: "'DM Sans', sans-serif" }}>{w.label}</span>
              <div style={{ display: "flex", gap: 0 }}>
                <button onClick={() => moveWidget(w.id, -1)} disabled={i === 0} aria-label={`Subir ${w.label}`} style={{
                  background: "transparent", border: "none",
                  color: i === 0 ? "rgba(255,255,255,0.15)" : "var(--muted)",
                  cursor: i === 0 ? "default" : "pointer", fontSize: 13, padding: "2px 6px",
                }}>↑</button>
                <button onClick={() => moveWidget(w.id, 1)} disabled={i === arr.length - 1} aria-label={`Bajar ${w.label}`} style={{
                  background: "transparent", border: "none",
                  color: i === arr.length - 1 ? "rgba(255,255,255,0.15)" : "var(--muted)",
                  cursor: i === arr.length - 1 ? "default" : "pointer", fontSize: 13, padding: "2px 6px",
                }}>↓</button>
              </div>
            </div>
          ))}
        </div>
        {/* ── Sección entrenamiento ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Entrenamiento</div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Días de entrenamiento</div>
            <div style={{ display: "flex", gap: 4 }}>
              {[["L",1],["M",2],["X",3],["J",4],["V",5],["S",6],["D",0]].map(([label, d]) => {
                const active = trainingDays.includes(d);
                return (
                  <button key={d} aria-label={DAYS_ES[d]} aria-pressed={active} onClick={() => {
                    const next = active ? trainingDays.filter(x => x !== d) : [...trainingDays, d];
                    setTrainingDays(next);
                    localStorage.setItem("la_training_days", JSON.stringify(next));
                  }} style={{
                    width: 30, height: 30, borderRadius: 6, border: "0.5px solid",
                    borderColor: active ? "var(--accent)" : "var(--border2)",
                    background: active ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                    color: active ? "var(--accent)" : "var(--muted)",
                    fontSize: 11, fontWeight: active ? 600 : 400,
                    cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                  }}>{label}</button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>€ / hora</div>
              <input type="number" min="0" step="0.5" value={trainingSettingsPrice}
                onChange={e => setTrainingSettingsPrice(e.target.value)}
                style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Sesiones / cobro</div>
              <input type="number" min="1" step="1" value={trainingSettingsSpp}
                onChange={e => setTrainingSettingsSpp(e.target.value)}
                style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
            </div>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button disabled={trainingSettingsSaving} onClick={() => updateTrainingClient({
                price_per_hour: parseFloat(trainingSettingsPrice),
                sessions_per_payment: parseInt(trainingSettingsSpp),
              })} style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                Guardar
              </button>
            </div>
          </div>
          {trainingError && (
            <div style={{ fontSize: 12, color: "#d4645a", marginBottom: 10 }}>{trainingError}</div>
          )}

          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Sesiones recientes</div>
          {(!training?.all_recent_sessions || training.all_recent_sessions.length === 0) ? (
            <div style={{ fontSize: 12, color: "var(--muted2)" }}>Sin sesiones</div>
          ) : training.all_recent_sessions.map((s, i, arr) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "5px 0", borderBottom: i < arr.length - 1 ? "0.5px solid var(--border)" : "none" }}>
              <div>
                <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: "var(--text)" }}>{formatShortDate(s.date)}</span>
                <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 8 }}>{s.duration_hours}h</span>
              </div>
              <button onClick={() => deleteTrainingSession(s.id)} aria-label={`Borrar la sesión del ${formatShortDate(s.date)}`} style={{
                background: "transparent", border: "none", color: "var(--muted2)", fontSize: 12,
                cursor: "pointer", padding: "2px 6px", lineHeight: 1,
              }}>✕</button>
            </div>
          ))}
        </div>

        {/* ── Sección composición corporal ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Composición corporal</div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Objetivo peso (kg)</div>
              <input type="number" min="40" max="150" step="0.1" value={bodyGoalWeight}
                onChange={e => setBodyGoalWeight(e.target.value)}
                style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Objetivo % grasa</div>
              <input type="number" min="3" max="40" step="0.1" value={bodyGoalFat} placeholder="—"
                onChange={e => setBodyGoalFat(e.target.value)}
                style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
            </div>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button onClick={() => {
                const goals = { targetWeight: parseFloat(bodyGoalWeight) || 67, targetBodyFat: bodyGoalFat !== "" ? parseFloat(bodyGoalFat) : null };
                setBodyGoals(goals);
                localStorage.setItem("la_body_goals", JSON.stringify(goals));
              }} style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                Guardar
              </button>
            </div>
          </div>
          <div style={{ fontSize: 11, color: "var(--muted2)", lineHeight: 1.5 }}>Fase de definición: el dashboard prioriza bajar % grasa conservando masa magra.</div>
        </div>

        {/* ── Cambio de dispositivo de salud ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Dispositivo de salud</div>
          {corteDispositivo ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: "var(--text)" }}>
                Datos del aparato actual desde <strong>{isoToDdMmYyyy(corteDispositivo)}</strong>
                {healthAjustes?.dispositivo ? ` · ${healthAjustes.dispositivo}` : ""}
              </div>
              <button onClick={() => guardarCambioDispositivo({ cambio_dispositivo: null, dispositivo: null })}
                disabled={dispositivoGuardando}
                style={{ marginLeft: "auto", padding: "4px 10px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--muted)", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                Quitar
              </button>
            </div>
          ) : (
            <>
            {cambioSugerido && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, padding: "8px 10px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.5 }}>
                  Parece que cambiaste de aparato el <strong style={{ color: "var(--text)" }}>{isoToDdMmYyyy(cambioSugerido.fecha)}</strong>:
                  {" "}{cambioSugerido.etiquetas.join(", ")} dejaron de llegar a la vez y el resto sigue entrando.
                </div>
                <button onClick={() => setDispositivoFecha(cambioSugerido.fecha)}
                  style={{ marginLeft: "auto", flexShrink: 0, padding: "4px 10px", background: "var(--surface)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                  Usar
                </button>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Fecha del cambio</div>
                <input type="date" value={dispositivoFecha} max={isoHoy()}
                  onChange={e => setDispositivoFecha(e.target.value)}
                  style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Aparato</div>
                <input type="text" value={dispositivoNombre} maxLength={64} placeholder="Amazfit Helio Strap"
                  onChange={e => setDispositivoNombre(e.target.value)}
                  style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button onClick={() => guardarCambioDispositivo({ cambio_dispositivo: dispositivoFecha, dispositivo: dispositivoNombre })}
                  disabled={dispositivoGuardando || !dispositivoFecha}
                  style={{ padding: "6px 12px", background: dispositivoFecha ? "var(--accent)" : "var(--surface2)", border: "none", borderRadius: 6, color: dispositivoFecha ? "#0e0f11" : "var(--muted2)", fontSize: 12, fontWeight: 600, cursor: dispositivoFecha ? "pointer" : "default", fontFamily: "'DM Sans', sans-serif" }}>
                  Guardar
                </button>
              </div>
            </div>
            </>
          )}
          <AvisoEscritura texto={dispositivoError} estilo={{ marginTop: 0, marginBottom: 8 }} />
          <div style={{ fontSize: 11, color: "var(--muted2)", lineHeight: 1.5 }}>
            Las puntuaciones comparan cada día contra tu propia historia (HRV, respiración, FC en reposo).
            Marcar el cambio evita que la referencia se haga con datos del aparato anterior, que mide distinto.
            El histórico no se borra: sigue en las gráficas, solo deja de servir de referencia.
          </div>
        </div>

        {/* ── Notificaciones ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Notificaciones</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <button disabled={permisoNotificaciones() === "no_hay"} onClick={() => {
              const permiso = permisoNotificaciones();
              if (permiso === "default") {
                Notification.requestPermission().then(perm => {
                  if (perm === "granted") {
                    localStorage.setItem("la_notifications", "true");
                    setNotificationsEnabled(true);
                  } else {
                    localStorage.setItem("la_notifications", "false");
                    setNotificationsEnabled(false);
                  }
                });
              } else if (permiso === "granted") {
                localStorage.setItem("la_notifications", "false");
                setNotificationsEnabled(false);
              }
            }} style={{
              padding: "6px 12px",
              background: notificationsEnabled ? "rgba(200,169,110,0.15)" : "var(--surface2)",
              border: `0.5px solid ${notificationsEnabled ? "var(--accent)" : "var(--border2)"}`,
              borderRadius: 6,
              color: notificationsEnabled ? "var(--accent)" : "var(--muted)",
              fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
            }}>
              {notificationsEnabled ? "Activadas" : "Desactivadas"}
            </button>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              {{
                granted: "Evento en 15 min, job completado",
                denied:  "Permisos denegados",
                default: "Pulsa para solicitar permiso",
                // Safari en el iPhone solo tiene notificaciones con la app instalada.
                no_hay:  "Este navegador no tiene notificaciones (en el iPhone, solo con la app en la pantalla de inicio)",
              }[permisoNotificaciones()]}
            </span>
          </div>
        </div>

        {/* ── Resumen diario ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Resumen diario</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <button
              onClick={() => guardarBriefAjustes({ activo: !briefCfg?.activo })}
              disabled={!briefCfg || briefGuardando}
              style={{
                padding: "6px 12px",
                background: briefCfg?.activo ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                border: `0.5px solid ${briefCfg?.activo ? "var(--accent)" : "var(--border2)"}`,
                borderRadius: 6,
                color: briefCfg?.activo ? "var(--accent)" : "var(--muted)",
                fontSize: 12, cursor: !briefCfg || briefGuardando ? "default" : "pointer",
                fontFamily: "'DM Sans', sans-serif",
              }}>
              {!briefCfg ? "Comprobando…" : briefCfg.activo ? "Activado" : "Desactivado"}
            </button>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              {!briefCfg ? "abre y actualiza el estado del sistema"
                : briefCfg.activo ? "El correo con los datos del día sale al despertarte"
                : "No saldrá ningún correo hasta que lo vuelvas a activar"}
            </span>
          </div>
          {/* La pausa se agota sola: es lo que separa "me voy una semana" de
              "no lo quiero más", y evita tener que acordarse de reactivarlo. */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>Pausar hasta</span>
            <div style={{ width: 130 }}>
              <DateInput
                value={briefCfg?.pausado_hasta || ""}
                onChange={iso => guardarBriefAjustes({ pausado_hasta: iso })}
              />
            </div>
            {briefCfg?.pausado && (
              <button onClick={() => guardarBriefAjustes({ pausado_hasta: null })} disabled={briefGuardando} style={{
                background: "transparent", border: "none", padding: 0,
                cursor: briefGuardando ? "default" : "pointer",
                color: "var(--accent)", fontSize: 11, fontFamily: "'DM Sans', sans-serif",
              }}>Quitar pausa</button>
            )}
          </div>
          <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 6 }}>
            Último día sin resumen, incluido. Después vuelve solo.
          </div>
          <AvisoEscritura texto={briefError} />
        </div>

        {/* ── Estado del sistema ── */}
        {/* El panel entero se mudó a la zona dev (docs/ZONA_DEV.md). Aquí queda el
            semáforo de una línea, que es lo que se mira deprisa desde el móvil: si
            dice que algo va mal, el detalle está a un toque. */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase" }}>Estado del sistema</div>
            <button onClick={cargarEstadoSistema} disabled={sysLoading} style={{
              background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 6,
              color: "var(--muted)", fontSize: 11, cursor: sysLoading ? "default" : "pointer",
              padding: "3px 8px", fontFamily: "'DM Sans', sans-serif",
            }}>{sysLoading ? "Comprobando…" : "Actualizar"}</button>
          </div>
          {(() => {
            const resumen = resumenEstado
              ? resumenEstado(sysStatus, filasEstadoDelDashboard)
              : { tono: "muted", texto: "comprobando…" };
            const color = { green: "var(--green)", accent: "var(--accent)", red: "#d4645a", muted: "var(--muted2)" };
            return (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: color[resumen.tono], flexShrink: 0 }} />
                <span style={{ fontSize: 12, color: "var(--muted)", flex: 1 }}>{resumen.texto}</span>
                <button onClick={() => { setShowSettings(false); setZonaDev(true); }} style={{
                  background: "transparent", border: "none", padding: 0, cursor: "pointer",
                  color: "var(--accent)", fontSize: 11, fontFamily: "'DM Sans', sans-serif",
                }}>Zona dev →</button>
              </div>
            );
          })()}
        </div>

        {/* ── Datos ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Datos</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button onClick={exportData} disabled={exporting} style={{
              padding: "6px 12px",
              background: "var(--surface2)", border: "0.5px solid var(--border2)",
              borderRadius: 6, color: exporting ? "var(--muted2)" : "var(--muted)",
              fontSize: 12, cursor: exporting ? "default" : "pointer", fontFamily: "'DM Sans', sans-serif",
            }}>
              {exporting ? "Exportando…" : "Exportar backup"}
            </button>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>Descarga un JSON con todos tus datos</span>
          </div>
          {exportError && (
            <div style={{ fontSize: 12, color: "#d4645a", marginTop: 8 }}>{exportError}</div>
          )}
        </div>

        {/* ── Logout ── */}
        <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
          <button onClick={() => {
            localStorage.removeItem("la_token");
            window.location.reload();
          }} style={{
            width: "100%", padding: "9px 0",
            background: "rgba(212,100,90,0.1)", border: "0.5px solid rgba(212,100,90,0.3)",
            borderRadius: 8, color: "#d4645a", fontSize: 13, cursor: "pointer",
            fontFamily: "'DM Sans', sans-serif", fontWeight: 500,
          }}>
            Cerrar sesión
          </button>
        </div>

        <button onClick={() => setShowSettings(false)} style={{
          marginTop: 12, width: "100%", padding: "9px 0",
          background: "transparent", border: "0.5px solid rgba(255,255,255,0.12)",
          borderRadius: 8, color: "var(--muted)", fontSize: 13, cursor: "pointer",
          fontFamily: "'DM Sans', sans-serif",
        }}>Cerrar</button>
      </div>
    </>
  );
}
