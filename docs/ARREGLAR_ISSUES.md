# Arreglar issues solos

Cada issue que abre Mikel, o uno de sus agentes (la revisión nocturna, el vigilante, los
avisos de rutina, un Claude cualquiera), lanza una sesión de Claude Code con **Opus** que
intenta arreglarlo y deja un **PR abierto, sin mergear**. Si el issue no es de código (un
informe, una credencial caducada, una decisión pendiente), la sesión comenta qué hay que
hacer y termina.

Existe porque casi todos los issues los abren máquinas, y un issue que nadie corrige no
sirve de nada.

## Las piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| La routine `Arreglar issue — Life-Assistant` (`trig_019tcCWxU7ufWMMy9TZRxjY4`) | [claude.ai/code/routines](https://claude.ai/code/routines), **no en el repositorio** | La sesión Opus que arregla. Salta sola con un disparo de GitHub: evento `issues.opened` de este repositorio, con filtro `issue.author == malbisudlf` y sin la etiqueta `sin-arreglo` |
| `.claude/skills/arreglar-issue/SKILL.md` | Aquí | Las reglas de esa sesión: qué se arregla, qué solo se comenta, la verificación y que **nunca mergea** |

No hay workflow de Actions ni token: el disparo de GitHub lo hace la propia routine. Se
creó el 2026-12-06 por la API de routines (sin conectores, con push al móvil al
terminar).

## Por qué así

- **Solo issues del dueño.** El repositorio es público: el issue de un desconocido
  llegaría a una sesión con permiso de escritura. Los agentes de Mikel abren con su
  cuenta, así que el filtro por autor los deja pasar a todos. La skill lo vuelve a
  comprobar por si alguien lanza la routine a mano.
- **Del evento solo cuenta el número.** El título y el cuerpo los lee la sesión desde
  GitHub, después de comprobar quién abrió el issue.
- **No mergea.** Aquí nadie ha aprobado nada. La rama es `arreglo/issue-N`, así que cuando
  el CI se pone en verde lo recoge `pr-listo.yml` como cualquier arreglo.
- **No abre issues.** Cada issue del dueño la vuelve a lanzar, así que uno suyo sería un
  bucle.
- **Sustituye al botón «Arreglarlo».** Los avisos de la revisión nocturna y del vigilante
  lo llevaban, y el turno de noche (`NOCHE_ARREGLA`) lo pulsaba solo. Con esta routine
  lanzaban una segunda sesión contra el mismo issue, así que desde el 2026-12-06 el aviso
  trae «Vale» y «Hablarlo», y el atajo de la noche ya no arregla. Pedírselo a Jarvis de
  palabra («arregla la revisión») sigue funcionando, a propósito.
- **Gasta el tope diario de routines**, el mismo que usa la revisión nocturna.
- **Para dejar uno fuera**, la etiqueta `sin-arreglo` al abrirlo (tiene que ir puesta al
  crear el issue: ponerla después no para una sesión ya lanzada).

## Rehacerla

En la routine: modelo **Opus**, este repositorio, entorno Default, **sin conectores**, y
como disparo **GitHub → issues opened** con los dos filtros de arriba. Las instrucciones:

```text
Arregla un issue de este repositorio (malbisudlf/Life-Assistant).

Esta sesión la ha lanzado el evento de GitHub `issues.opened`: el número del issue viene
en los datos de ese evento, que acompañan a esta sesión. Úsalo, y lee el issue tú mismo
desde GitHub. Si no encuentras ningún número de issue, termina sin tocar nada: no elijas
tú uno.

Sigue la skill `arreglar-issue` del repositorio (.claude/skills/arreglar-issue/SKILL.md;
si no aparece en tu lista de skills, lee el fichero y síguelo igual): ahí están quién
puede haber abierto el issue, qué se arregla, qué solo se comenta, la verificación
obligatoria y las reglas.

No mergees ni despliegues nada, y no abras issues.
```

Un disparo de GitHub ya guardado no se puede editar: si hay que cambiar el filtro, se
borra en la página de la routine y se crea otro.
