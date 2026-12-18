# Reflejos que se aprenden y «le nota el día» (2026-12-18)

Dos cosas que salen de las llamadas de Mikel con Jarvis y que van juntas en el parche 58 de
la voice-app (`telefono/PARCHES.md`), el repaso de la noche (`docs/SIMULADOR.md`) y el
backend.

## Los reflejos que se aprenden

Los reflejos de la llamada (`voice-app/lib/reflejos.js`, parche 34) cumplen sin Claude lo
que alguien escribió a mano: «apaga el jardín», «sube la tele». Los aprendidos salen solos de
sus llamadas: lo que pide **siempre con las mismas palabras** y que **siempre acaba igual**.

```
llamadas del mes ──► repaso 05:10 (aprender.js) ──► POST /telefono/reflejos/proponer
                                                        │ valida, guarda, ≤3 por noche
                                                        ▼
                                       móvil: «⚡ ¿Aprendo este reflejo?» [Sí, hazlo] [No]
                                                        │ sí → reflejo_activar
                                                        ▼
llamada: «enciende el jardín» ──► aprendidos.js ──► POST /telefono/reflejo/<id> ──► casa_ordenar
                                  (GET /telefono/reflejos cada 5 min)
```

**Qué cuenta como costumbre** (`telefono/simulador/aprender.js`):

- La frase, limpia de «Jarvis», «por favor» y la puntuación (`voice-app/lib/frase.cjs`, la
  MISMA función en la llamada y en el repaso), de 70 caracteres como mucho.
- El turno acabó en **una sola** herramienta de `ACCIONES`, sin errores, o en una lectura
  (`📖 LEER: semana`) de `LECTURAS` sin argumentos.
- Esa frase acabó **siempre** igual (mismos argumentos), al menos dos veces, y nunca mal:
  ni con la herramienta fallando, ni con él corrigiendo o repitiéndose justo después.
- Contando todas sus maneras de pedirlo, **3 veces en 2 días distintos** como poco (de los
  últimos 30).

**Qué puede ser un reflejo** (`backend/reflejos_aprendidos.py`, `ACCIONES` y `LECTURAS`, la
misma lista que en `aprender.js`): lo que con los mismos argumentos deja la casa igual cada
vez — la casa (`casa_ordenar`), la tele, la música, el PC, el holograma, «estoy despierto» —
y las lecturas que la llamada ya lee sola. **Nunca** lo que manda mensajes, depende de la
hora (una alarma), o se confirmaría si lo pidiera Claude (`_reflejo_pide_confirmar`: la
alarma, el garaje, las cámaras). Esa frontera se mira **dos veces**: al aprenderlo y cada vez
que se cumple, porque entre medias pueden cambiar la lista o la casa.

**Su sí.** Ninguno hace nada hasta que pulsa «Sí, hazlo» (`reflejo_activar`, en
`PREGUNTAS_ACCIONES`; la pregunta vale `REFLEJOS_PREGUNTA_MIN`, un día). Si no contesta, se
le vuelve a preguntar a las dos semanas, y no más de dos veces. Por teléfono puede
preguntar «¿qué reflejos tienes?» (`mis_reflejos`) y quitar uno («olvida el del jardín»,
`olvidar_reflejo`): lo olvidado vuelve a pasar por Claude y **no se le vuelve a proponer**.

**En la llamada** (`voice-app/lib/aprendidos.js`): si la frase no es un reflejo escrito a
mano, se busca entre los aprendidos, **exacta** tras limpiarla (nada de parecidos: un
reflejo que se dispara con otra frase es peor que no tenerlo). Una acción la cumple el
backend con los argumentos que guarda él — la llamada solo conoce frases e id — y dice lo
que conteste la herramienta o «Hecho, señor.». Una lectura la lee `lectura.js` como si
Claude hubiera puesto `📖 LEER:`. Claude se entera en el turno siguiente, como con los
reflejos de la casa.

**Lo que no hace.** Las preguntas que necesitan redactar una respuesta («¿qué tengo
mañana?», «¿cómo va jacobo?») siguen pasando por Claude: no acaban en una acción fija ni en
una lectura de la lista.

Apagar: `REFLEJOS_APRENDIDOS=0` en la voice-app (los escritos a mano siguen), o sacar
`--aprender` del servicio del repaso. Se guardan en `REFLEJOS_FICHERO`
(`/datos-wa/reflejos.json`).

## Le nota el día

La llamada mide cómo suena cada frase suya (`voice-app/lib/prosodia.js`, ~10 ms por frase
de 10 s, sobre el mismo audio que va a Whisper): **tono** (mediana, Hz), **cuánto varía**
(rango intercuartílico en semitonos), **ritmo** (sílabas del texto por segundo de habla),
**pausas** (fracción de silencio) y volumen. Manda solo esos números a
`POST /telefono/voz-rasgos`: **ni el audio ni el texto salen de la llamada**. Solo de las
frases de Mikel a Jarvis, no de las llamadas a otros.

El backend (`backend/animo.py`) junta las frases de cada día (`VOZ_RASGOS_FICHERO`, 120
días) y compara la mediana de hoy con **su propia voz** de los 28 días anteriores, en
desviaciones robustas, con un suelo para que una base muy quieta no exagere:

| Suena | Cómo |
|---|---|
| **apagado** (cansado) | más lento, más plano, más pausas, algo más grave |
| **acelerado** (tenso) | más rápido, más agudo, menos pausas |

Y lo cruza con el cuerpo de esa mañana: HRV por debajo del 85 % de su mes, pulso en reposo
por encima del 105 %, menos de 6 h de sueño. El veredicto es **cargado** si la voz se sale
y el cuerpo lo confirma, si la voz se sale mucho (1,8 desviaciones), o si el cuerpo da dos
señales; **en forma** si el cuerpo va bien y la voz no dice lo contrario; si no, **normal**.

- **Sin datos no opina, y lo dice**: hacen falta 5 frases y 15 s de habla hoy, y 7 días de
  base. Las primeras semanas solo cuenta el cuerpo.
- **El volumen se guarda y no se juzga**: depende de si llama del coche o del altavoz.
- **Cargado** pone una línea al principio del contexto del teléfono (`_contexto_animo`):
  más corto de lo normal, solo lo importante, ofrecer mover lo que se pueda, decírselo una
  vez con tacto como mucho. El cuerpo se guarda media hora para no ir a Supabase en cada
  descolgar.
- «¿Cómo me notas?» → `como_me_notas`: el veredicto, las señales con sus números y la
  semana de su voz día a día. El informe del domingo trae la misma semana en una línea.

Límites conocidos: en la llamada a tres (parche 53) puede colarse la voz de otro (las
medianas del día lo amortiguan); el ruido del coche baja la fiabilidad del tono. No es un
diagnóstico de nada. Apagar: `LE_NOTA_EL_DIA=0` en el backend, `PROSODIA=0` en la
voice-app.
