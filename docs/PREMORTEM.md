<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# El pre-mortem del día

«Jarvis, ¿qué puede salir mal hoy?» (2026-12-10). Un pre-mortem da el día por fracasado
y pregunta **por qué**, antes de que pase. Jarvis cruza todo lo que sabe de hoy, busca los
puntos donde el día se rompe y, para cada uno, propone **una** acción que se hace con un
«sí».

| Qué | Dónde |
|---|---|
| Las reglas, la probabilidad, el impacto y la acción de cada riesgo | `backend/premortem.py` (sin red ni reloj) |
| De dónde sale cada dato, la herramienta y la sección del correo | «PRE-MORTEM DEL DÍA» en `backend/main.py` |
| Las pruebas, con días sintéticos enteros | `tests/backend/test_premortem.py` |

## En qué se diferencia de lo que ya había

Cada fuente ya avisaba de lo suyo **por separado**: el «Sal ya» y el «no llegas» de la
noche (`docs/JARVIS_PROACTIVO.md`, 1.1 y 1.2), la firma de malestar (1.4), el hueco para
entrenar (1.5), la anticipación (`docs/JARVIS_ANTICIPA.md`, propone lo que sueles pedir),
el gemelo (`docs/GEMELO.md`, prueba reglas de la casa contra el pasado) y los recados
(`docs/RECADOS.md`, lleva un asunto con otra persona) y la agenda fuera de lo común
(`docs/LLAMADAS.md`, lunes y jueves te cuenta por teléfono QUÉ hay de raro en el
calendario; no mira si cabe ni propone nada). Lo que no existía:

- **El cruce.** El pádel de las 19:00 *y* haber dormido cinco horas *y* el 85 % de lluvia
  a esa hora. La entrega de las 23:59 *y* un día sin un bloque seguido de hora y media. El
  rato de ir de la gestoría al laboratorio, que no es «libre para comer».
- **La cascada.** Si no llegas a la segunda cita, cuántas de las siguientes se lleva por
  delante, con los minutos de cada una (el retraso se va comiendo con la holgura de cada
  tramo).
- **El contraataque.** No es un aviso: cada riesgo trae la herramienta de Jarvis y los
  argumentos exactos que lo evitan (`editar_evento`, `reservar_bloques`, `recordarme`).
- **Todo de una vez, por la mañana o cuando lo pidas**, ordenado por gravedad y con un
  tope de cinco: es una revisión del día, no cinco interrupciones.

## Lo que cruza

| Fuente | De dónde | Para qué regla |
|---|---|---|
| Calendario de Outlook y de clases (hoy y mañana) | `get_events`, `get_class_events` | todas |
| Trayectos entre citas seguidas, con tráfico | `_hora_salida` (Google Maps), como mucho `PREMORTEM_TRAYECTOS_MAX` | no cabe, cascada, comida, lluvia |
| Lluvia por horas | Open-Meteo (`hourly=precipitation_probability`); si no, el máximo del día | lluvia |
| La noche (horas) y las tres señales del Watch (7 días contra 30) | `_j_sueno`, `_brief_salud` | recuperación |
| Baterías que importan | Home Assistant en directo, lista blanca `PREMORTEM_BATERIAS` | batería |
| Lo prometido por WhatsApp con plazo hoy | `_wa_pend_abiertos` (`WHATSAPP_PENDIENTES`) | compromisos |
| Tareas de To Do que vencen hoy | `_todo_pendientes` (`TAREAS_TODO`) | tareas |

El turno («NTT») y las sesiones que da Mikel como entrenador (las del preparador,
`WA_PREP_TITULO`, o cualquier «entreno … (Ane)») cuentan como **trabajo**, con las mismas
expresiones que la agenda fuera de lo común (`_AGENDA_TRABAJO`, `_AGENDA_DE_OTROS`), no como entreno propio: no se mueven y su impacto es alto.

## Las reglas

Probabilidad e impacto van de 1 a 3 (baja/media/alta, bajo/medio/alto), **cada uno con su
razón escrita**; la puntuación es el producto y ordena la lista.

| Regla | Cuándo salta | Contraataque |
|---|---|---|
| `no_cabe` | Dos citas seguidas en sitios distintos con menos de 5 min de holgura sobre el trayecto medido. Alta si faltan 10 min o más. Sube el impacto si arrastra a las siguientes | Retrasar la segunda lo que falte más 5 min (`editar_evento`), si es suya, sin gente y no pisa la siguiente. Si no, un recordatorio 15 min antes de que acabe la primera: avisar de que llega tarde o salir sin entretenerse |
| `solape` | Dos compromisos a la vez | Mover el que se pueda (ni clase, ni entrega, ni trabajo, ni con gente) al primer hueco tras el otro; si ninguno se puede, un recordatorio para decidir |
| `recuperacion` | Entreno propio y (menos de 6 h de sueño o dos de las tres señales del Watch a la baja). Alta con las dos cosas | Pasarlo a mañana a la misma hora si mañana está libre; si no, recordatorio una hora antes: versión suave |
| `entrega` | Una entrega de hoy sin un bloque seguido de 90 min antes de la hora límite (y del fin del día útil) | Reservar el hueco más largo, hasta 2 h (`reservar_bloques`); si no hay ni 45 min, recordatorio para decidir qué quitar |
| `tareas` | Tareas de To Do que vencen hoy y ni un hueco de 30 min | Recordatorio para pasarlas a mañana |
| `lluvia` | ≥ 50 % de lluvia en el rato de ir a una cita (o durante algo que se hace fuera: pádel, correr). Sin dato por horas, un escalón menos | Paraguas 10 min antes de salir; si lo de fuera se cae, aviso dos horas antes para confirmarlo o cambiarlo |
| `comida` | Ni 30 min libres entre las 13:00 y las 16:00 (contando los trayectos como ocupados) | Reservar «Comer» en el hueco más cercano de 20 min o más; si no hay, recordatorio para llevarse algo |
| `bateria` | Un aparato de la lista blanca por debajo del 20 % | Recordatorio para cargarlo una hora antes de salir |
| `compromiso` | Algo prometido por WhatsApp con plazo hoy. Alta si no queda ni un hueco de 15 min antes | Recordatorio en el primer hueco |

## Lo que no se relaja

1. **Reglas deterministas; el modelo solo redacta.** Ningún riesgo sale de «al modelo le
   parece»: es la misma regla que el resto de lo proactivo (`docs/JARVIS_PROACTIVO.md`,
   «Lo que no haría»). Las frases de la acción las escribe el código.
2. **Nada se hace solo.** `premortem_dia` es de solo lectura. El modelo ofrece la acción con
   su `frase` como única pregunta («¿Retraso «Gestoría» 20 minutos, a las 11:30?») y, con el
   «sí», llama a la herramienta indicada **con sus argumentos tal cual**; esa herramienta
   lleva su propia puerta (`editar_evento` se confirma en el móvil si hay invitados).
3. **Lo que no se ha podido mirar se dice** (`sin_mirar`). Sin clave de Maps no se afirma
   que no llegas; con Outlook caído no hay pre-mortem («no le digo que el día esté
   despejado»), y una fuente que revienta no tumba las demás.
4. **De WhatsApp no entra el texto.** Solo con quién y el plazo: el «qué» lo escribió otra
   persona y lo resumió un modelo. Por eso la herramienta puede estar en
   `_TRAS_AJENO_SE_PUEDE` y en el MCP del teléfono (`_MCP_SERVIDOR_SOLO_LECTURA`). Si hace
   falta el qué, `whatsapp_pendientes`.
5. **Hoy o mañana, nada más.** Más allá, el tráfico y el tiempo no dicen nada. Para mañana
   no se usa la noche (todavía no ha pasado) y se dice.

## Por dónde sale

- **Chat, voz y Telegram**: la herramienta `premortem_dia` (`dia`: hoy, mañana o la fecha).
  También por teléfono, como lectura.
- **El correo de la mañana**: con `BRIEF_PREMORTEM=1`, la sección `## PRE-MORTEM DEL DÍA`
  justo después del tiempo, con el calendario que el correo ya ha leído (no se pide dos
  veces). Si el calendario no ha contestado, no va; si el pre-mortem revienta, la sección
  sale como avería. **Nace apagada**: la rutina que redacta el briefing tiene que saber que
  existe (su prompt no vive en este repositorio), igual que con la economía.

## Encenderlo

Nada que migrar. La herramienta funciona desde que se despliega. Para el correo:

1. Añadir al prompt de la rutina del briefing que hay una sección «PRE-MORTEM DEL DÍA» y que
   cada contraataque se cuenta como pregunta.
2. `BRIEF_PREMORTEM=1` en el `backend.env` de `caja` (y, si se quiere, `PREMORTEM_BATERIAS`).

## Ejemplo (día sintético)

Jueves con clase de 9 a 11 en la uni, gestoría en el centro a las 11:10 (25 min de
trayecto), laboratorio de 12:00 a 16:30, pádel a las 19:00 y una práctica que vence a las
23:59; 5,2 h de sueño, FC en reposo arriba y HRV abajo, 85 % de lluvia a las 19:00, algo
prometido a Aimar para las 18:00, y Home Assistant sin contestar:

```
  5 puntos débiles; el peor, no llega a «Gestoría» (11:10). Sin mirar: casa: Home Assistant no responde en directo.
  1. [11:10] No llega a «Gestoría» — prob. alta, impacto alto
     Por qué: «Clase de Econometría» acaba a las 11:00 en Uni y «Gestoría» empieza a las 11:10 en Centro; el trayecto es de 25 min.
     Probabilidad: faltan 15 min: el trayecto (25 min) no cabe en el hueco (10 min). Impacto: es un compromiso suyo; y arrastra «Laboratorio» (+10 min).
     Contraataque (editar_evento): ¿Retraso «Gestoría» 20 minutos, a las 11:30?
  2. [19:00] «Pádel» sin haber recuperado — prob. alta, impacto medio
     Por qué: A las 19:00 tiene «Pádel» y ha dormido 5.2 h (por debajo de 6) y FC en reposo arriba, HRV abajo respecto a su mes.
     Probabilidad: ha dormido 5.2 h (por debajo de 6) y FC en reposo arriba, HRV abajo respecto a su mes. Impacto: forzar sin recuperar es como llegan las lesiones y los días perdidos.
     Contraataque (editar_evento): ¿Paso «Pádel» a mañana a la misma hora? Mañana la tiene libre.
  3. [19:00] Lluvia en su rato fuera — prob. alta, impacto medio
     Por qué: Un 85 % de lluvia (por horas) hacia las 19:00, cuando va a «Pádel».
     Probabilidad: 85 % de probabilidad de lluvia (por horas). Impacto: «Pádel» se hace fuera: con lluvia no se hace.
     Contraataque (recordarme): ¿Le aviso dos horas antes de «Pádel» para confirmarlo o cambiarlo?
  4. [13:00] Sin hueco para comer — prob. media, impacto medio
     Por qué: Entre las 13:00 y las 16:00 no hay 30 min seguidos libres («Laboratorio»).
     Probabilidad: la ventana de la comida está llena en el calendario. Impacto: un día largo sin comer se paga a la tarde.
     Contraataque (recordarme): ¿Le recuerdo a las 11:00 que se lleve comida?
  5. [18:00] Lo que le prometió a Aimar para hoy — prob. media, impacto medio
     Por qué: Tiene algo pendiente con Aimar con plazo hoy a las 18:00.
     Probabilidad: con el día lleno, lo que no tiene hora en el calendario se olvida. Impacto: Aimar cuenta con ello.
     Contraataque (recordarme): ¿Le recuerdo lo de Aimar a las 08:00, que tiene un hueco?
```

La práctica de las 23:59 no sale: de 16:30 a 19:00 hay dos horas y media seguidas.

## Lo que no hace todavía

- **El coche** (combustible, ITV) y **las misiones** de Jarvis: no hay dato del primero y
  las segundas no están en `main`.
- **Los recados**: los lleva Jarvis llamando a otros; no rompen el día de Mikel.
- **Aprender los umbrales** (6 h de sueño, 90 min para una entrega): son constantes de
  `CONFIG_DEFECTO`, a la vista y con su porqué.
