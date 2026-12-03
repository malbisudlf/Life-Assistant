<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# Las misiones: lo que Jarvis persigue solo mientras no estás

Pedido el 2026-11-30, el día que llegaba la P100: *«quiero que Jarvis se sienta más como un
agente, que haga cosas cuando no estoy»*.

Hasta aquí, todo lo que trabaja solo hace **una cosa fija**: el recado llama, la
investigación lee la web, el turno de noche redacta correos. Una misión es un **objetivo
abierto** que Jarvis persigue a pasos, durante horas o días, con sus propias herramientas,
hasta cumplirlo, darlo por imposible o agotar el plazo:

> «Jarvis, encárgate de encontrarme fisio en Deusto para el jueves por la tarde.»
> «Mientras estoy fuera, vigila vuelos a Londres en marzo por menos de 100 € y dime cuando haya uno.»
> «Déjame lista la peli de esta noche: que esté bajada, en 4K y con subtítulos.»

Y luego: «¿qué has hecho mientras no estaba?», «lo del fisio, mejor el viernes», «deja lo de
los vuelos».

| Dónde | Qué |
|---|---|
| `backend/main.py`, sección «LAS MISIONES» | El motor: la tabla, el paso, el reloj y las tres herramientas del chat |
| `supabase/migrations/20261130_jarvis_misiones.sql` | La tabla `jarvis_misiones`. **La aplica Mikel** |
| `tests/backend/test_misiones.py` | Las fronteras, una a una |

## Cómo trabaja

```
«encárgate de…»  ──encargar_mision──►  jarvis_misiones (activa, próximo = ya)
                                            │
cada 5 min  POST /ha/brief-tick  ──►  _misiones_tick()
                                            ├─ ¿contestó a la pregunta?  → activa
                                            ├─ ¿se acabó el plazo?       → fallida + aviso
                                            └─ la que toca → UN paso, en su hilo
                                                   │
                                   _mision_paso(): un turno sin nadie delante
                                     contexto = misión + sus notas + lo último que pasó
                                              + lo que le has dicho después + cómo van
                                                sus propuestas en tu móvil
                                     herramientas (lista cerrada) … hasta 8
                                     y cierra con UNA de:
                                       mision_esperar(minutos, notas, contarle?)
                                       mision_preguntar(pregunta, opciones, notas)
                                       mision_terminar(logrado, resultado)
```

- **Las notas son su memoria.** El modelo no recuerda nada de un paso a otro salvo lo que
  escribe en `notas` (las reescribe enteras cada vez) y la bitácora, que escribe el backend.
- **Decide él cuándo vuelve**: veinte minutos para seguir mirando, ocho horas si espera una
  descarga, dos días si la cita es el jueves. Entre 10 minutos y 72 horas.
- **Un paso a la vez en todo el backend**, en un hilo: el tick de Home Assistant contesta
  enseguida. La misión se **aparta** con un `UPDATE … where estado = 'activa' and proximo <=
  now()` (`_mision_reservar`): dos backends no pueden trabajar la misma, y si el proceso
  muere a medias vuelve sola a los 45 minutos.
- Lo que pasó **mientras** el paso trabajaba no se pisa (`_mision_paso_y_guardar`): si la
  cancelaste, sigue cancelada; si le dijiste algo, vuelve enseguida a leerlo.

## El cerebro: el Qwen de la P100

Cada paso lo piensa el modelo de `AGENTE_LLM_URL`, cualquier servidor compatible con la
API de OpenAI. El de casa es **llama-server en jacobo con el Qwen de la P100**: pensar no
cuesta dinero, y por eso una misión puede volver cada veinte minutos sin que nadie mire la
factura. Sin URL piensa `JARVIS_MODEL_ACCION` en la nube, que sí cuesta (y lo apunta en
`jarvis_gasto` con la boca `misiones`).

Si jacobo no contesta, **el paso espera media hora** y no gasta ninguno de los suyos. Ir a la
nube en ese caso es una decisión: `AGENTE_RESPALDO_NUBE=1`.

El razonamiento del Qwen (`<think>…</think>`) se quita antes de apuntar nada.

## Lo que no se relaja

Esto es lo que permite dejarlo corriendo sin nadie mirando. Cada punto tiene su test.

1. **Lista cerrada de herramientas.** `_MISION_LEER` (mirar lo tuyo y la web),
   `_MISION_HACER` (recordatorios, ideas, encargar una investigación, vigilar una página,
   probar indexadores) y, **como propuesta**, lo de `PREGUNTAS_ACCIONES`. Fuera, a
   propósito: `recordar` (la memoria de Jarvis la escribe una conversación contigo, no un
   paso que acaba de leer una web), `recado_encargar` (llama a una persona ya),
   `camaras_cuando` y `proponer_regla` (dejan algo funcionando para siempre), el garaje y
   todo lo que lanza código o despliega.
2. **Lo que se confirma no se hace: se propone.** Crear una cita, mandar un WhatsApp, pedir
   una peli, llamar a alguien… le llega al móvil con el botón de siempre
   (`_proponer_en_movil`), cuya frase escribe **el backend** a partir de los argumentos, no
   el modelo. El «sí» vale `MISIONES_PROPUESTA_H` horas, no los 30 minutos de una
   conversación. En el paso siguiente la misión ve si dijiste sí, no o nada.
3. **Lo ajeno contamina la misión entera.** Las fronteras de `_ajeno_bloquea` son las del
   chat, con una diferencia: las notas que escribe el modelo tras leer una web o un
   WhatsApp viajan al paso siguiente. Por eso las herramientas ajenas usadas se guardan en
   la fila (`fuentes_ajenas`) y **cada paso empieza con ellas puestas**. Lo que autoriza
   algo tras leerlo es lo que escribiste tú: el objetivo, los detalles y lo que le dijiste
   después (`_mision_texto_de_mikel` → `_ajeno_pedidas`).
4. **No despierta a nadie.** Preguntas y propuestas solo de `MISIONES_MOLESTAR_DESDE` a
   `MISIONES_MOLESTAR_HASTA` (9 a 22). Fuera de esa franja la misión apunta lo que quería
   preguntar y espera a la mañana. Los avances y el resultado van por `_apuntar_aviso`
   (regla `mision`, que es tuya: no compite por el presupuesto del día, y respeta el
   silencio de la noche).
5. **Topes.** `MISIONES_MAX` abiertas, `MISIONES_PASOS_MAX` pasos y `MISIONES_DIAS_MAX` días
   por misión, `MISIONES_VUELTAS` herramientas por paso y un avance contado
   (`contarle`) cada `MISIONES_AVISO_CADA_H` horas como mucho. Agotar los pasos o el plazo la
   cierra como fallida y te dice lo que llevaba.
6. **Nace apagado** (`MISIONES=0`).

## Las tres herramientas del chat

| Herramienta | Confirma | Qué hace |
|---|---|---|
| `encargar_mision` | No | La apunta y da el primer paso ya. Como `investigar`: encargar no cambia nada ni le habla a nadie; cada acción de dentro pasa por las fronteras de arriba |
| `misiones` | No | Las que van en marcha (lo último y cuándo vuelve) y las terminadas; con `mision`, una entera; con `cancelar`, la deja. Trae lo que leyó de otros: cuenta como ajena |
| `mision_decir` | No | Le pasa algo que dices tú («mejor el viernes»). Lo lee en el siguiente paso, marcado como nuevo, y manda sobre lo anterior |

Las tres están también en el MCP del teléfono y del chat de Claude (`misiones` como
lectura, las otras dos como acciones): el trabajo lo hace el backend, no esa sesión con
shell.

## Ponerlo en marcha

### Lo hace Mikel

1. **Aplicar la migración** `20261130_jarvis_misiones` en Supabase. Sin ella el reloj lo dice
   una vez en el registro y no hace nada.
2. **La P100 en jacobo**: alimentación por el EPS de CPU (no PCIe),
   un ventilador para su disipador pasivo, *Above 4G Decoding* en la BIOS de la Z390 D,
   driver NVIDIA de la rama 580 o anterior (Pascal) y CUDA 12.x.
3. **El servidor del modelo.** llama.cpp compilado con CUDA para `sm_60` y el Qwen elegido
   (`Qwen3.8-27B-GSQ-RCO-GGUF`, IQ3_S, 11,8 GB). Siempre cargado, como servicio de systemd:

   ```
   llama-server -m /srv/modelos/qwen3.8-27b-iq3_s.gguf -ngl 99 -c 24576 \
     --jinja --host 0.0.0.0 --port 8080 --api-key <AGENTE_LLM_CLAVE>
   ```

   `--jinja` es lo que hace que entienda herramientas. El prompt de cada paso (personaje,
   reglas y ~60 herramientas) es casi igual siempre: llama-server lo guarda y desde el
   segundo paso no lo vuelve a leer entero.
4. **En `~/stack/backend.env` de caja**, y desplegar:

   ```
   MISIONES=1
   AGENTE_LLM_URL=http://<ip de jacobo>:8080/v1
   AGENTE_LLM_MODELO=qwen
   AGENTE_LLM_CLAVE=<la misma de --api-key>
   ```

5. **Probarla**: por Telegram, «encárgate de mirar qué pelis de mi lista de seguir tienen
   versión en 4K y pídeme las que falten». Debe contestar al momento, dar el primer paso en
   menos de cinco minutos y, al rato, proponerte las que falten con su botón.

### Si algo no pasa

- **No da ningún paso**: el registro dice «el modelo … no contesta» una vez por hora. Mira
  `curl http://<jacobo>:8080/v1/models`.
- **Da pasos pero no avanza**: `misiones` con su código enseña las notas y la bitácora. Un
  modelo que cierra todos los pasos sin herramientas es un modelo sin `--jinja`.
- **No le llega lo que propone**: fuera de 9 a 22 espera, a propósito; y el tope de
  `PREGUNTAS_MAX_HORA` vale también aquí.
