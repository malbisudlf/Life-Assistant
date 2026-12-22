// La memoria de Jarvis entre llamadas (`telefono/bitacora.js`, issue #238). Corre en caja,
// no en el navegador, y su `try/catch` se traga cualquier error para no cortar una llamada:
// si algo se rompe ahí, solo se nota en que Jarvis no recuerda.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

const require = createRequire(import.meta.url)
const AVISO = (texto) =>
  `[SYSTEM CONTEXT - DO NOT REPEAT]: You just called the user to tell them: "${texto}". They have answered. Now listen.`

let carpeta, bitacora

function guardadas() {
  return JSON.parse(fs.readFileSync(bitacora.RUTA, 'utf8'))
}

beforeEach(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'bitacora-'))
  process.env.BITACORA_PATH = path.join(carpeta, 'llamadas.json')
  // Es CommonJS y este paquete es "type": "module": se carga una copia .cjs, y de paso cada
  // test estrena módulo.
  const copia = path.join(carpeta, 'bitacora.cjs')
  fs.copyFileSync('telefono/bitacora.js', copia)
  bitacora = require(copia)
})

afterEach(() => {
  delete process.env.BITACORA_PATH
  fs.rmSync(carpeta, { recursive: true, force: true })
})

describe('la bitácora de llamadas', () => {
  it('saca el recado del aviso de llamada saliente, sin las instrucciones de alrededor', () => {
    expect(bitacora.apuntarConsulta('a', AVISO('Tiene el dentista a las 10'))).toBe(true)
    expect(guardadas()[0]).toMatchObject({ tipo: 'saliente', contestada: true, mensaje: 'Tiene el dentista a las 10' })
  })

  it('lo que dice Mikel no es un aviso, y no apunta nada', () => {
    expect(bitacora.apuntarConsulta('a', '¿qué tengo hoy?')).toBe(false)
    expect(fs.existsSync(bitacora.RUTA)).toBe(false)
  })

  it('el literal es el mismo que manda la voice-app', () => {
    // Si claude-phone cambia la frase, el recorte deja de casar sin dar ningún error.
    const foto = fs.readFileSync('telefono/claude-phone/cambios.diff', 'utf8')
    expect(foto).toContain('[SYSTEM CONTEXT - DO NOT REPEAT]: You just called the user to tell them: "${initialContext}". They have answered.')
  })

  it('la copia versionada es la que corre en caja', () => {
    const leer = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
    expect(leer('telefono/claude-phone/nuevos/claude-api-server/bitacora.js')).toBe(leer('telefono/bitacora.js'))
  })

  it('de cada turno guarda lo hablado, no la respuesta entera, y solo los últimos ocho', () => {
    for (let i = 0; i < 10; i++) {
      bitacora.apuntarTurno('a', `pregunta ${i}`, `📖 LEER: x\nVOICE_RESPONSE: respuesta ${i}\nCOLOR: azul`)
    }
    const { turnos } = guardadas()[0]
    expect(turnos).toHaveLength(8)
    expect(turnos.at(-1)).toEqual({ mikel: 'pregunta 9', jarvis: 'respuesta 9' })
  })

  it.each([
    ['la cogió', { state: 'completed', userTurns: 2 }, 'y lo cogió'],
    ['contestó el buzón', { answeredBy: 'voicemail', userTurns: 0 }, 'contestó su buzón'],
    ['descolgó y nadie habló', { reason: 'no_speech', userTurns: 0 }, 'y NO lo cogió'],
    ['no se oyó, pero era una persona', { reason: 'no_speech', userTurns: 0, answeredBy: 'person' }, 'y lo cogió'],
    ['falló la voz', { reason: 'unplayed' }, 'falló su voz'],
    ['dejó el recado en el buzón', { reason: 'voicemail_message' }, 'dejó este mensaje en el buzón'],
  ])('%s', (_caso, datos, dice) => {
    const ahora = new Date().toISOString()
    bitacora.apuntarSaliente({ callId: 'a', createdAt: ahora, answeredAt: ahora, message: 'el recado', ...datos })
    const contexto = bitacora.contexto('otra')
    expect(contexto).toContain(dice)
    expect(contexto).toContain('«el recado»')
  })

  it('no se cuenta a sí misma la llamada en curso, y olvida las de hace días', () => {
    const vieja = new Date(Date.now() - 100 * 3600 * 1000).toISOString()
    bitacora.apuntarSaliente({ callId: 'vieja', createdAt: vieja, answeredAt: vieja, message: 'caducado' })
    bitacora.apuntarTurno('actual', 'hola', 'VOICE_RESPONSE: hola')
    expect(bitacora.contexto('actual')).toBe('')
  })

  it('con el fichero roto la llamada sigue, y vuelve a empezar', () => {
    fs.writeFileSync(bitacora.RUTA, '{a medias')
    expect(bitacora.contexto('a')).toBe('')
    bitacora.apuntarTurno('a', 'hola', 'VOICE_RESPONSE: buenas')
    expect(guardadas()).toHaveLength(1)
  })

  it('si no puede escribir, avisa y no revienta', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fs.mkdirSync(bitacora.RUTA + '.tmp')
    expect(() => bitacora.apuntarTurno('a', 'hola', 'buenas')).not.toThrow()
    expect(aviso).toHaveBeenCalled()
    aviso.mockRestore()
  })
})
