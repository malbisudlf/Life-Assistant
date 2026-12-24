<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# Jarvis en un Echo: el skill de Alexa

«Alexa, abre Jarvis», y desde ahí se le habla sin repetir «Alexa». **Escrito el 2026-12-24 y
sin encender**: falta el permiso del dueño de la cuenta de Amazon de los Echo, crear el skill
con ella y desplegar. Nada de esto se ha probado aún contra un Echo de verdad.

## Las piezas

| Fichero | Qué |
|---|---|
| `backend/alexa.py` | Lógica pura: la firma de Amazon, lo que se ha dicho y la forma de la respuesta |
| «JARVIS EN EL ECHO» de `backend/main.py` | `POST /alexa`: el turno, la espera y la confirmación |
| `alexa/interactionModels/custom/es-ES.json` | El modelo de voz: se pega en la consola |
| `alexa/skill.json` | El manifiesto, por si se usa la CLI de Alexa (`ask`). En la consola no hace falta |
| `tests/backend/test_alexa.py` | Los tests, con una cadena de certificados hecha en el propio test |

## Qué se puede esperar

- **No se queda siempre a la escucha.** Tras cada respuesta el micro se abre unos segundos;
  si nadie habla, dice «¿Algo más, señor?», espera otra vez y Alexa cierra. Un skill no puede
  evitarlo.
- **Alexa da unos ocho segundos por turno.** Se espera `ALEXA_ESPERA_S` (6). Si no ha
  acabado, dice «Sigo en ello, señor»; la siguiente frase, sea la que sea, recoge el
  resultado, y si la sesión se cerró, lo cuenta al volver a abrirlo (10 min).
- **La voz es «Enrique», de Amazon, y no la de Jarvis.** Se puede meter un MP3 propio en la
  respuesta, pero tiene que estar en una URL pública y Amazon prohíbe que lleve datos
  personales, que es justo lo que dice Jarvis.
- **Lo que se dice pasa por Amazon**: transcribe la pregunta y lee la respuesta.

## Quién entra

`/alexa` no lleva token, porque Alexa no sabe mandarlo. La cierran, en este orden:

1. **La firma** (`Signature-256` + `SignatureCertChainUrl`): solo certificados de
   `s3.amazonaws.com/echo.api/`, vigentes, de `echo-api.amazon.com` y con cadena a una raíz
   conocida. Se comprueba sobre los bytes crudos del cuerpo.
2. **La hora** (150 s) y que el `requestId` no se haya visto ya.
3. **El skill** (`ALEXA_SKILL_ID`). Vacío = la ruta responde 404.
4. **El Echo** (`ALEXA_DEVICE_IDS`). Vacío = ninguno. Los Echo de casa comparten cuenta, así
   que el skill aparece en todos: es esta lista la que lo deja solo en el cuarto de Mikel.
5. **La voz**, si se pone `ALEXA_PERSON_ID` (el Voice ID de Alexa). Opcional: sin ella,
   cualquiera que esté en el cuarto le puede hablar; con ella, el día que Alexa no le
   reconozca, no le atiende.

Lo que hay que confirmar se pregunta con la frase del backend y solo vale el «sí» de la frase
siguiente, en la misma sesión y en dos minutos.

## Ponerlo en marcha

**Antes: el permiso del dueño de la cuenta de Amazon.** Un skill en desarrollo solo sale en
los Echo de la cuenta que lo crea.

1. **Desplegar el backend** con este código. Sin variables, `/alexa` da 404 y no cambia nada.
2. **Crear el skill** en <https://developer.amazon.com/alexa/console/ask>, con la cuenta de
   los Echo: nombre `Jarvis`, idioma **Español (ES)**, modelo **Custom**, alojamiento
   **Provision your own**, plantilla **Start from Scratch**.
3. **El modelo de voz**: *Interaction Model → JSON Editor*, pegar
   `alexa/interactionModels/custom/es-ES.json` y guardar.
4. **El endpoint**: *Endpoint → HTTPS*, en la región por defecto `https://<tu-backend>/alexa`,
   y como certificado **«My development endpoint is a sub-domain of a domain that has a
   wildcard certificate…»**. En esa página está el **Skill ID**.
5. **Construir** el skill (*Build*).
6. En `~/stack/backend.env` de caja, `ALEXA_SKILL_ID=<ese id>`, y recrear el backend.
7. **Activar las pruebas**: pestaña *Test* → **Development**. **No** pasar por *Distribution*
   ni *Certification*: así no se publica.
8. **Dar de alta el Echo**: decirle «Alexa, abre Jarvis». Contestará «Este Echo no está
   autorizado», y su id queda en el registro:

   ```bash
   docker logs --since 5m backend 2>&1 | grep "Echo sin autorizar"
   ```

   Va a `ALEXA_DEVICE_IDS=` (varios, con comas), y a recrear el backend otra vez.
9. **Probar**: «Alexa, abre Jarvis» → «¿qué tengo mañana?» → «y el viernes» → «gracias».
   Después, algo con confirmación, contestando «no» la primera vez.

**Si la consola no admite `jarvis`**: para publicar, Amazon no acepta nombres de invocación de
una sola palabra salvo marcas propias. Sin publicar debería valer; si no, `mi jarvis`
(«Alexa, abre mi Jarvis»), cambiando `invocationName`.

**Si Alexa dice que hay un problema con la respuesta del skill**: `docker logs backend | grep
Alexa` dice por qué se rechazó. Si no aparece nada, la petición no llega (Cloudflare, URL).

**Para apagarlo**: vaciar `ALEXA_SKILL_ID` y recrear el backend.

## Trampas

- **`AMAZON.SearchQuery` se come la palabra de arranque**: «qué tengo mañana» llega como
  «tengo mañana». Por eso hay un intent por arranque y `ARRANQUES` la devuelve; los dos
  sitios van a la vez (lo comprueba un test).
- **`Dialog.ElicitSlot` es lo que permite la frase libre**, y necesita el bloque `dialog` del
  modelo. Sin él, Alexa da error en vez de escuchar.
- **`cryptography` y `certifi` son la puerta**: si la verificación falla tras actualizar una
  de las dos, `/alexa` contesta 400 a todo, que es el lado bueno.
