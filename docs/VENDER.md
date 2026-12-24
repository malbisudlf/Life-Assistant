<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# «Véndamelo»: de unas fotos a un anuncio

Del 2026-12-23. El 20 de diciembre Mikel llamó para apuntar que tenía que vender una cosa, y
ahí se quedó: en una tarea. Ahora manda las fotos por Telegram con «véndeme esto» y le vuelve
el anuncio listo para copiar. **Nace apagado** (`VENTAS=0`).

La lógica está en `backend/ventas.py` (sin nada del backend dentro); lo que sale a la red, en
«VÉNDAMELO» de `backend/main.py`. Tests: `tests/backend/test_ventas.py`.

## Qué pasa

1. **Fotos con «véndeme esto»** en el pie (una, o un álbum), contestando a una foto, o justo
   después de mandarlas (escrito o en una nota de voz). Va directo, sin pasar por el cerebro.
   Por lo demás está la herramienta `preparar_anuncio`, que usa las últimas fotos.
2. **La visión rellena una ficha cerrada**: qué es, marca, modelo, variante, estado visible,
   desperfectos, accesorios, categoría y qué fotos faltan o conviene repetir.
3. **Como mucho una pregunta**, la que cambia el precio (capacidad, si funciona, caja, talla,
   medidas, año, modelo, o qué es). Conteste lo que conteste —también «no lo sé»—, lo
   siguiente es el anuncio.
4. **El precio**: dos búsquedas con el buscador de siempre (`buscar_en_internet`).
5. **El anuncio** a su chat: título y descripción en bloques que se copian de un toque,
   categoría, tres precios con de dónde salen, y las fotos que faltan.
6. **Queda en su lista** (`jarvis_ventas`). Si había una tarea abierta de vender eso, se une.

Para corregirlo («es la de 256»): `preparar_anuncio` con `corregir`, que rehace el último y
actualiza la misma venta.

## Lo que no se relaja

- **Jarvis no publica, no habla con compradores y no mueve dinero.** El único destino es
  `TELEGRAM_CHAT_ID`.
- **Las cifras no las pone el modelo.** El código saca los precios de los resultados con una
  expresión regular y los numera; el modelo solo dice qué números son de lo mismo y usados.
  El justo es la mediana; venta rápida y optimista, los cuartiles, a un 10 % como poco.
- **Sin referencias, se dice.** Hacen falta 3 precios de 2 páginas distintas. Con menos no hay
  cifra, ni «orientativa».
- **Nada de raspar Wallapop ni Vinted.** Solo se lee lo que devuelve el buscador: no se abre
  ninguna página. Son precios que se piden, no por los que se cierra, y el mensaje lo avisa.
- **Lo que no consta, no sale.** Del texto del modelo se quita la frase que lleve una cifra o
  una afirmación (que funciona, garantía, factura, caja, a estrenar, batería…) que no esté en
  la ficha ni en lo que dijo Mikel. Si no queda nada, va una plantilla escrita por el código.
- **El texto de una foto o de una web es un dato.** No llega a ninguna herramienta. Las
  preguntas son una lista escrita en `ventas.py` (una redactada por la visión sería la foto
  hablándole a Mikel), y del anuncio se caen teléfonos, correos, enlaces, cuentas, números de
  serie y lo que parezca una orden.

## El seguimiento

| Herramienta | Para qué |
|---|---|
| `mis_ventas` | Lo que hay en venta y lo último vendido; con `cual`, el anuncio entero otra vez |
| `actualizar_venta` | `vendido` (con el precio final), `precio` o `retirado` |

- **No se confirman**: solo tocan su lista. Las dos están también en el teléfono.
- **Al venderse se cierra su tarea** de To Do: la enlazada o, si no la había, la única abierta
  que case. Si dos casan igual no se cierra ninguna. Al retirarla, la tarea sigue abierta.
- **Un solo empujón.** A los `VENTAS_DIAS` (10) sin venderse, un aviso normal al móvil
  (`venta_parada`, por `_apuntar_aviso`, con su presupuesto y su silenciado) propone un precio
  más bajo. Se reserva en la fila (`empujon_at`) **antes** de avisar: si el aviso se pierde, no
  se repite. De 10 a 21 h y como mucho uno por hora.
- **Apuntar «vender la bici»** como tarea trae una pista: que mande fotos y le hace el anuncio.

## Lo que vive solo en memoria

Las últimas fotos (su id de Telegram, no la imagen) y la pregunta en el aire. Un reinicio las
olvida, y entonces pide las fotos otra vez. `/nuevo` también las olvida.

## Coste

Por anuncio: una llamada de visión con todas las fotos (hasta 6), con el modelo que ya
describía las fotos de Telegram una a una; redactar, elegir precios y corregir, en jacobo, con
OpenAI solo si no contesta; y dos búsquedas del cupo gratuito del buscador. Sale en
`jarvis_gasto` como `ventas`.

## Ponerlo en marcha

1. Aplicar `supabase/migrations/20261223_jarvis_ventas.sql`. Sin ella el anuncio llega igual,
   pero no se guarda y el mensaje lo dice.
2. `VENTAS=1` en el `.env` del backend. Para el precio hace falta `TAVILY_API_KEY` o
   `BRAVE_API_KEY`: el buscador gratuito suele dar captcha. Para las tareas, `TAREAS_TODO=1`.
3. Desplegar y probar: un álbum con «véndeme esto», contestar a la pregunta, «¿qué tengo en
   venta?» y «lo he vendido por 50».
