import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const path = fileURLToPath(new URL('./motor.js', import.meta.url))

// A prueba aquí el mismo modo de carga que usará B: el texto de motor.js se ejecuta
// tal cual, sin módulos, en un ámbito aislado, y se extrae la función declarada.
export function cargarMotor() {
  const codigo = readFileSync(path, 'utf8')
  const contexto = vm.createContext({})
  vm.runInContext(codigo, contexto, { filename: 'motor.js' })
  const calificar = contexto.calificar
  if (typeof calificar !== 'function') throw new Error('motor.js no declaró calificar() en el ámbito aislado.')
  return { calificar, codigo }
}
