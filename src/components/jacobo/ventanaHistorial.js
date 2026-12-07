// Lo que viaja como historial a `/jacobo/chat`. El backend admite 40 mensajes
// (JACOBO_MAX_HISTORIAL); recortar «los 40 últimos» movería el principio de la
// conversación en cada turno, y el Qwen de jacobo, que solo reaprovecha lo leído si el
// prompt nuevo CONTIENE el anterior, lo releería entero cada vez. Así el corte avanza a
// saltos de 16 mensajes: una relectura cada 8 turnos, y entre medias solo lee lo nuevo.
// Cada mensaje viaja tal como se envió (`enviado`: con la hora y los adjuntos dentro).
const MAXIMO = 40;
const MINIMO = 24;
const SALTO = 16;
const MAX_TEXTO = 120000;

export function ventanaHistorial(mensajes) {
  const lista = mensajes.filter(m => m.rol === "user" || m.rol === "assistant");
  const n = lista.length;
  const desde = n <= MAXIMO ? 0 : (n - MINIMO) - ((n - MINIMO) % SALTO);
  return lista.slice(desde).map(m => ({ rol: m.rol, texto: String(m.enviado || m.texto || "").slice(0, MAX_TEXTO) }));
}
