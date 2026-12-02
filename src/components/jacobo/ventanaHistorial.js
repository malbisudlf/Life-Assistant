// Lo que viaja como historial. El backend admite 10 mensajes; recortar «los 10 últimos»
// movería el principio de la conversación en cada turno, y el Qwen de jacobo, que solo
// reaprovecha lo leído si el prompt nuevo CONTIENE el anterior, lo releería entero cada
// vez (~16 s). Así el corte avanza a saltos de 6 y solo hay una relectura cada 3 turnos.
export function ventanaHistorial(mensajes) {
  const lista = mensajes.filter(m => m.rol === "user" || m.rol === "assistant");
  const n = lista.length;
  const desde = n <= 10 ? 0 : (n - 4) - ((n - 4) % 6);
  return lista.slice(desde).map(m => ({ rol: m.rol, texto: (m.enviado || m.texto).slice(0, 2000) }));
}
