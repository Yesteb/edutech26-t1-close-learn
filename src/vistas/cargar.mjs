import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const path = fileURLToPath(new URL('./vistas.js', import.meta.url))

// Mismo modo de carga que usará B: el texto de vistas.js se ejecuta tal cual, sin módulos,
// en un ámbito aislado con las globales mínimas de navegador que sus vistas estáticas
// necesitan referenciar solo dentro de las cadenas de script embebidas (nunca al cargar).
export function cargarVistas() {
  const codigo = readFileSync(path, 'utf8')
  const contexto = vm.createContext({})
  vm.runInContext(codigo, contexto, { filename: 'vistas.js' })
  const render = contexto.render
  if (typeof render !== 'function') throw new Error('vistas.js no declaró render() en el ámbito aislado.')
  // qr() es una ayuda interna de vistas.js; se reexpone solo para que el doble del
  // formulario nativo de n8n (src/mock/formulario.mjs, fuera del ABI) no la duplique.
  return { render, qr: contexto.qr, codigo }
}
