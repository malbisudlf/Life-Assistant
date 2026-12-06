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
| `.github/workflows/arreglar-issue.yml` | Aquí | En cada `issues: opened` del dueño, llama al `/fire` de la routine con el número del issue |
| La routine `Arreglar issue — Life-Assistant` | claude.ai/code/routines, **no en el repositorio** | La sesión Opus que arregla |
| `.claude/skills/arreglar-issue/SKILL.md` | Aquí | Las reglas de esa sesión: qué se arregla, qué solo se comenta, la verificación y que **nunca mergea** |

## Por qué así

- **Solo issues del dueño.** El repositorio es público: el issue de un desconocido
  llegaría a una sesión con permiso de escritura. Los agentes de Mikel abren con su
  cuenta, así que el filtro `user.login == repository_owner` los deja pasar a todos. La
  skill lo vuelve a comprobar por si alguien lanza la routine a mano.
- **Solo viaja el número.** El título y el cuerpo los lee la sesión desde GitHub, donde
  puede ver quién los escribió.
- **No mergea.** Aquí nadie ha aprobado nada. La rama es `arreglo/issue-N`, así que cuando
  el CI se pone en verde lo recoge `pr-listo.yml` como cualquier arreglo.
- **No abre issues.** Cada issue del dueño la vuelve a lanzar, así que uno suyo sería un
  bucle.
- **Convive con el botón «Arreglarlo».** Los issues de la revisión nocturna y del
  vigilante tienen ya su camino (`docs/REVISION_NOCTURNA.md`). Este se lanza antes, al
  abrirse el issue; si luego se pulsa el botón, las dos sesiones pueden coincidir. La
  skill sale si ya hay un PR abierto que cita el issue, pero esa comprobación no cubre a
  dos sesiones que arranquen a la vez.
- **Gasta el tope diario de routines**, el mismo que usa la revisión nocturna. Con uno o
  dos issues al día sobra; si un día se abren muchos, un 429 en el workflow es el tope.
- **Para dejar uno fuera**, la etiqueta `sin-arreglo` al abrirlo. Para un issue viejo o un
  reintento: *Actions → Arreglar issue → Run workflow* con el número.

## Montarlo

1. **La routine**, en [claude.ai/code/routines](https://claude.ai/code/routines) →
   **New routine**:

   - **Nombre**: `Arreglar issue — Life-Assistant`
   - **Modelo**: **Opus**.
   - **Repositorio**: este, **con permiso de escritura**.
   - **Entorno**: el Default (deja pasar los registros de paquetes para los tests).
   - **Conectores**: los mínimos para GitHub (leer issues, comentar, abrir PR). Nada más:
     durante la ejecución puede usar cualquier herramienta de un conector incluido sin
     pedir permiso.
   - **Trigger**: **API**, sin schedule.
   - **Instrucciones**:

   ```text
   Arregla un issue de este repositorio.

   El número viene en el bloque <routine-fire-payload> de esta sesión, en la línea
   "Arregla el issue #N de este repositorio." Úsalo. Si no hay bloque, termina sin
   tocar nada.

   Sigue la skill `arreglar-issue` del repositorio
   (.claude/skills/arreglar-issue/SKILL.md): ahí están qué se arregla, qué solo se
   comenta, la verificación obligatoria y las reglas.

   No mergees ni despliegues nada, y no abras issues.
   ```

   La segunda frase hace falta: el `text` del disparo llega envuelto en
   `<routine-fire-payload>` como dato no fiable, y la sesión lo ignora salvo que el
   prompt guardado lo cite.

2. **El token**: en la routine, lápiz → *Add another trigger* → **API** → *Generate
   token*. **Se enseña una sola vez.**

3. **El repositorio** (*Settings → Secrets and variables → Actions*):

   - **Secret** `ARREGLO_ISSUE_TOKEN`: el token del paso anterior.
   - **Variable** `ARREGLO_ISSUE_FIRE_URL`: la URL del `/fire`.

4. **Probarlo**: abre un issue de prueba con un fallo pequeño y real, o lanza el workflow
   a mano con el número de uno abierto.
