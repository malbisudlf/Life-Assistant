// Lee una respuesta SSE (`/jacobo/chat`) evento a evento: [tipo, datos].
// Con fetch + getReader y no EventSource, que no admite POST ni la cabecera del token.
export async function* leerEventos(respuesta) {
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = "";
  for (;;) {
    const { value, done } = await lector.read();
    if (done) break;
    resto += decodificador.decode(value, { stream: true });
    let corte;
    while ((corte = resto.indexOf("\n\n")) >= 0) {
      const bloque = resto.slice(0, corte);
      resto = resto.slice(corte + 2);
      let tipo = "message", datos = "";
      for (const linea of bloque.split("\n")) {
        if (linea.startsWith("event: ")) tipo = linea.slice(7).trim();
        else if (linea.startsWith("data: ")) datos += linea.slice(6);
      }
      if (!datos) continue;
      try {
        yield [tipo, JSON.parse(datos)];
      } catch {
        // un evento roto no tumba la conversación
      }
    }
  }
}
