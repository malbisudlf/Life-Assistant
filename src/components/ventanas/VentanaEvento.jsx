import { INPUT_STYLE } from "../../lib/estilos";
import { formatShortDate } from "../../lib/helpers";
import { DateInput, TimeInput } from "../comunes";

const FIELD_LABEL_STYLE = { fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted2)", marginBottom: 6 };

// Crear o editar un evento de Outlook.
export default function VentanaEvento({
  calendarsList, closeEventModal, editingEventId, eventCreateError, eventCreating, eventForm,
  setEventForm, submitCreateEvent,
}) {
  return (
    <>
      <div onClick={closeEventModal} style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)",
        zIndex: 200, animation: "fadeInOverlay 0.2s ease",
      }} />
      <div style={{
        position: "fixed", top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
        borderRadius: 16, padding: "28px 32px", zIndex: 201,
        width: "min(420px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
        maxHeight: "90vh", overflowY: "auto",   // con el móvil tumbado no cabe entera
        animation: "fadeInOverlay 0.2s ease",
      }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)", marginBottom: 18, textAlign: "center" }}>
          {editingEventId ? "Editar evento de Outlook" : "Nuevo evento en Outlook"}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <input type="text" placeholder="Título" value={eventForm.subject}
            onChange={e => setEventForm(f => ({ ...f, subject: e.target.value }))}
            style={{ ...INPUT_STYLE, fontSize: 15, padding: "11px 12px" }} />

          <div>
            <div style={FIELD_LABEL_STYLE}>Fecha</div>
            <DateInput value={eventForm.date} onChange={v => setEventForm(f => ({ ...f, date: v }))} />
            <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 5 }}>
              {eventForm.date ? formatShortDate(eventForm.date) : ""}
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={FIELD_LABEL_STYLE}>Hora</div>
              {/* Casilla propia y no un <input type="checkbox">: el reset global
                  (`-webkit-appearance: none`) la deja invisible en Safari. */}
              <button type="button" role="checkbox" aria-checked={!!eventForm.allDay}
                onClick={() => setEventForm(f => ({ ...f, allDay: !f.allDay }))}
                style={{ display: "flex", alignItems: "center", gap: 6, padding: 0, marginBottom: 6,
                  background: "transparent", border: "none", cursor: "pointer",
                  color: eventForm.allDay ? "var(--text)" : "var(--muted)", fontSize: 12,
                  fontFamily: "'DM Sans', sans-serif" }}>
                <span style={{ width: 14, height: 14, lineHeight: "14px", borderRadius: 4,
                  textAlign: "center", fontSize: 10, color: "#0e0f11",
                  background: eventForm.allDay ? "var(--accent)" : "transparent",
                  border: `0.5px solid ${eventForm.allDay ? "var(--accent)" : "var(--border2)"}` }}>
                  {eventForm.allDay ? "✓" : ""}
                </span>
                Todo el día
              </button>
            </div>
            {!eventForm.allDay && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <TimeInput value={eventForm.startTime} onChange={v => setEventForm(f => {
                const [hh, mm] = v.split(":").map(Number);
                const total = (hh * 60 + mm + 30) % (24 * 60);
                const endTime = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
                return { ...f, startTime: v, endTime };
              })} />
              <span style={{ color: "var(--muted2)", fontSize: 13 }}>→</span>
              <TimeInput value={eventForm.endTime} onChange={v => setEventForm(f => ({ ...f, endTime: v }))} />
            </div>
            )}
          </div>

          <div>
            <div style={FIELD_LABEL_STYLE}>Ubicación</div>
            <input type="text" placeholder="Opcional" value={eventForm.location}
              onChange={e => setEventForm(f => ({ ...f, location: e.target.value }))}
              style={INPUT_STYLE} />
          </div>

          {!editingEventId && (
            <div>
              <div style={FIELD_LABEL_STYLE}>Calendario</div>
              <select value={eventForm.calendarId}
                onChange={e => setEventForm(f => ({ ...f, calendarId: e.target.value }))}
                style={INPUT_STYLE}>
                <option value="">Por defecto</option>
                {calendarsList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}

          <div>
            <div style={FIELD_LABEL_STYLE}>URL de Alud (opcional)</div>
            <input type="url" placeholder="https://alud.deusto.es/mod/assign/view.php?id=XXXXX" value={eventForm.alud_url}
              onChange={e => setEventForm(f => ({ ...f, alud_url: e.target.value }))}
              style={INPUT_STYLE} />
          </div>
        </div>
        {eventCreateError && (
          <div style={{ fontSize: 12, color: "#d4645a", marginTop: 10, textAlign: "center" }}>{eventCreateError}</div>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          <button onClick={closeEventModal} disabled={eventCreating} style={{
            flex: 1, padding: "10px 0", background: "transparent",
            border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
            color: "var(--muted)", fontSize: 13, cursor: "pointer",
            fontFamily: "'DM Sans', sans-serif",
          }}>Cancelar</button>
          <button onClick={submitCreateEvent} disabled={eventCreating} style={{
            flex: 1, padding: "10px 0",
            background: "var(--accent)", border: "none", borderRadius: 8,
            color: "#0e0f11", fontSize: 13, fontWeight: 600,
            cursor: eventCreating ? "not-allowed" : "pointer",
            fontFamily: "'DM Sans', sans-serif", opacity: eventCreating ? 0.6 : 1,
            transition: "all 0.2s",
          }}>{eventCreating ? (editingEventId ? "Guardando..." : "Creando...") : (editingEventId ? "Guardar" : "Crear")}</button>
        </div>
      </div>
    </>
  );
}
