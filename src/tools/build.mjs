import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cargarBanco } from '../banco/cargar.mjs'

const raiz = fileURLToPath(new URL('../../', import.meta.url))
export const archivosPaquete = ['banco.json', 'motor.js', 'p1.js', 'vistas.js']
const fuentes = {
  'banco.json': 'src/banco/banco.json',
  'motor.js': 'src/motor/motor.js',
  'p1.js': 'src/ia/p1.js',
  'vistas.js': 'src/vistas/vistas.js',
}

function sha256(contenido) {
  return createHash('sha256').update(contenido, 'utf8').digest('hex')
}

// CONTRACTS.md §3: "Cada valor real son 64 hexadecimales del archivo emitido, sin
// reserializar." Se hashea el texto exacto que se escribe en el paquete, sin pasar por
// JSON.parse/stringify (eso cambiaría el byte a byte de banco.json).
export function build({ dir = raiz + 'src/dist/v1/', log = () => {} } = {}) {
  cargarBanco() // falla rápido si el banco está roto antes de empaquetar
  mkdirSync(dir, { recursive: true })
  const sha256Map = {}
  for (const nombre of archivosPaquete) {
    const contenido = readFileSync(raiz + fuentes[nombre], 'utf8')
    writeFileSync(dir + nombre, contenido, 'utf8')
    sha256Map[nombre] = sha256(contenido)
    log(nombre + ': ' + sha256Map[nombre])
  }
  const manifest = { version: 1, sha256: sha256Map }
  writeFileSync(dir + 'manifest.json', JSON.stringify(manifest) + '\n', 'utf8')
  return { dir, manifest }
}

export function verifyPackage(dir) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'))
  } catch {
    return { ok: false, error: 'MANIFIESTO_INVALIDO' }
  }
  if (manifest.version !== 1) return { ok: false, error: 'VERSION_INVALIDA' }
  for (const nombre of archivosPaquete) {
    if (typeof manifest.sha256?.[nombre] !== 'string') return { ok: false, error: 'HASH_FALTANTE: ' + nombre }
    let contenido
    try {
      contenido = readFileSync(dir + nombre, 'utf8')
    } catch {
      return { ok: false, error: 'ARCHIVO_FALTANTE: ' + nombre }
    }
    if (sha256(contenido) !== manifest.sha256[nombre]) return { ok: false, error: 'HASH_NO_COINCIDE: ' + nombre }
  }
  return { ok: true, version: manifest.version, sha256: manifest.sha256 }
}
