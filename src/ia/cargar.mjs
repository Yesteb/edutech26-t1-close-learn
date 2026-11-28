import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const path = fileURLToPath(new URL('./p1.js', import.meta.url))

// Mismo modo de carga que usará B en su nodo Code: sin módulos, en un ámbito aislado.
export function cargarP1() {
  const codigo = readFileSync(path, 'utf8')
  const contexto = vm.createContext({})
  vm.runInContext(codigo, contexto, { filename: 'p1.js' })
  const construirP1 = contexto.construirP1
  const validarE1 = contexto.validarE1
  if (typeof construirP1 !== 'function' || typeof validarE1 !== 'function') {
    throw new Error('p1.js no declaró construirP1()/validarE1() en el ámbito aislado.')
  }
  return { construirP1, validarE1, codigo }
}
