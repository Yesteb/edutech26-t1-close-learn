import { spawnSync } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const usage = 'Uso: node src/tools/track-a.mjs mock [--fixture base19] [--lan IPv4] | test'

async function run() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'test' && !args.length) {
    const path = fileURLToPath(new URL('../pruebas/mock.test.mjs', import.meta.url))
    const result = spawnSync(process.execPath, ['--test', path], { stdio: 'inherit' })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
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
