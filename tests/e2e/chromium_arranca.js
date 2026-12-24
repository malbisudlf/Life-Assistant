// ¿Arranca el Chromium de Playwright con lo que ya trae esta máquina?
//
// Lo pregunta el CI (`.github/workflows/ci.yml`) antes de tocar apt: si sale con 0, las
// librerías del sistema ya están y no hay nada que instalar. No es un test —el nombre no
// acaba en `.spec.js`, así que Playwright no lo recoge—, es la prueba previa a correrlos.
//
// Se arranca en vez de mirar `ldd` a mano porque cubre más: Playwright ya pasa `ldd` por
// el binario al lanzarlo (y dice qué librería falta), y además así salen las que se cargan
// en marcha, que `ldd` no ve. Y se pinta un texto y se hace una captura porque un Chromium
// sin ninguna fuente arranca igual de bien y deja las letras a cero.
import { chromium } from '@playwright/test'

let navegador
try {
  // Las mismas opciones que playwright.config.js: hay que probar el binario que se usará.
  navegador = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
    : {})
  const pagina = await navegador.newPage()
  await pagina.setContent('<span id="t">Hola, señor</span>')
  const ancho = await pagina.evaluate(() => document.getElementById('t').getBoundingClientRect().width)
  if (!(ancho > 0)) throw new Error('el texto sale con ancho cero: no hay fuentes')
  await pagina.screenshot()
  console.log(`Chromium ${navegador.version()} arranca y pinta.`)
} catch (e) {
  console.error(`Chromium no arranca: ${e.message}`)
  process.exitCode = 1
} finally {
  await navegador?.close()
}
