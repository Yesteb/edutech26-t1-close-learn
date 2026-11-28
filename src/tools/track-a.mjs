import { spawnSync } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const usage = 'Uso: node src/tools/track-a.mjs mock [--fixture base19] [--lan IPv4] | test | build | verify-model'

async function run() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'build') {
    const { build } = await import('./build.mjs')
    const { dir, manifest } = build({ log: console.log })
    console.log('Paquete generado en', dir)
    console.log(JSON.stringify(manifest, null, 2))
    return
  }
  if (command === 'test') {
    // Regenera src/dist/v1/ antes de probar: las pruebas de paquete (ABI, hashes del
    // manifiesto, carga aislada de los cuatro archivos) necesitan un dist fresco y
    // determinista, no uno que pudo quedar de una build anterior con otras fuentes.
    const { build } = await import('./build.mjs')
    build()
    const dir = fileURLToPath(new URL('../pruebas/', import.meta.url))
    const glob = fileURLToPath(new URL('../pruebas/**/*.test.mjs', import.meta.url))
    const result = spawnSync(process.execPath, ['--test', ...args, glob], { stdio: 'inherit', cwd: dir })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
    return
  }
  if (command === 'verify-model') {
    const { verifyModel } = await import('./verify-model.mjs')
    const resultado = await verifyModel()
    const fallo = resultado.salud.ok && (!resultado.fria?.ok || !resultado.caliente?.ok ||
      !resultado.fria?.validacion?.ok || !resultado.caliente?.validacion?.ok)
    process.exitCode = fallo ? 1 : 0
    return
  }
  if (command !== 'mock') throw new Error(usage)
  const { values } = parseArgs({ args, options: { fixture: { type: 'string', default: 'base19' }, lan: { type: 'string' } } })
  const host = values.lan ?? '127.0.0.1'
  if (values.lan && !Object.values(networkInterfaces()).flat().some(entry =>
    entry.family === 'IPv4' && !entry.internal && entry.address === host)) {
    throw new Error('--lan requiere una dirección IPv4 de una interfaz de este equipo.')
  }
  const origin = 'http://' + host + ':15678'
  const { createMock } = await import('../mock/server.mjs')
  const { server } = createMock({ profile: values.fixture, publicOrigin: origin })
  server.on('error', error => {
    console.error(error.message)
    process.exitCode = 1
  })
  server.listen(15678, host, () => {
    console.log('Fixture:', values.fixture)
    console.log('Formulario:', origin + '/form/asignar-practica')
    console.log('Práctica:', origin + '/webhook/p/K7M3A')
  })
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
