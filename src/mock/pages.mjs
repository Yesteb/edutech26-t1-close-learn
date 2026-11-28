import { cargarVistas } from '../vistas/cargar.mjs'
import { renderFormulario } from './formulario.mjs'

const { render } = cargarVistas()

const formularioNativo = new Set(['form', 'assigned'])

// Adapta el modelo de ruta + token opcional al ABI `render(vista,modelo,baseURL)` de
// CONTRACTS.md §3: el token viaja DENTRO del modelo ("más token solo si esa vista está
// autorizada"), nunca como parámetro aparte.
export function page(kind, model, { base, token } = {}) {
  if (formularioNativo.has(kind)) return renderFormulario(kind, model)
  const modelo = token !== undefined ? { ...model, token } : model
  return render(kind, modelo, base)
}
