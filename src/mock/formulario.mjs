// W1 GET/POST /form/asignar-practica es, en producción, el Form Trigger NATIVO de n8n
// (CONTRACTS.md §4: "Formulario nativo"), no una vista del paquete de Julio. Este módulo
// solo imita esa pantalla para que el doble de B funcione sin n8n; no forma parte del ABI
// de src/vistas/vistas.js ni se empaqueta en src/dist/v1/.
import { cargarVistas } from '../vistas/cargar.mjs'

const { qr } = cargarVistas()

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

function shell(title, markup) {
  return `<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>
  body{font:18px/1.5 system-ui,sans-serif;color:#182138;background:#f5f7fb;margin:0}
  main{max-width:44rem;margin:0 auto;padding:1.25rem}
  label{display:block;margin:.75rem 0}
  button,input,select{box-sizing:border-box;font:inherit;padding:.5rem;max-width:100%;display:block;width:100%}
  button{cursor:pointer;width:auto;margin-top:.5rem}
  a{color:#164d9a;overflow-wrap:anywhere}
  .code{font-size:3rem;letter-spacing:.12em;font-weight:bold}
</style>
<main><h1>${escapeHtml(title)}</h1>${markup}</main>
</html>`
}

export function renderFormulario(kind, model) {
  const link = (url, label) => `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`
  if (kind === 'form') {
    return shell('Asignar práctica', `
      ${model?.panel_url ? `<p>${link(model.panel_url, 'Ver el panel del escenario de prueba')}</p>` : ''}
      <form method="post" action="/form/asignar-practica" onsubmit="this.querySelector('button').disabled=true">
        <label>Grado <input name="grado" value="8vo EGB" required></label>
        <label>Paralelo <input name="paralelo" value="B" required></label>
        <label>Área <select name="area"><option>Matemática</option><option>Lengua</option></select></label>
        <label>Código de destreza <input name="destreza_codigo" value="M.3.1.39" required></label>
        <label>Minutos de refuerzo <select name="minutos_refuerzo"><option>8</option><option>10</option><option>15</option></select></label>
        <label>Materiales (separados por comas) <input name="materiales" value="papel"></label>
        <label>Número de estudiantes <input type="number" name="n_estudiantes" value="20" min="1" required></label>
        <label>Código docente <input name="docente_codigo" value="DOC-DEMO" required></label>
        <button>Asignar práctica</button>
      </form>`)
  }
  if (kind === 'assigned') {
    return shell('Práctica asignada', `
      <p>${link(model.panel_url, 'Abrir panel docente')}</p>
      <p>${link(model.practica_url, model.practica_url)}</p>
      <p class="code">${escapeHtml(model.codigo)}</p>${qr(model.practica_url)}`)
  }
  throw new Error('Vista del formulario desconocida: ' + kind)
}
