function escaparHtml(valor) {
  const entidades = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(valor ?? '').replace(/[&<>"']/g, (caracter) => entidades[caracter]);
}

function render(vista, modelo, baseURL) {
  const titulos = { practica: 'Práctica', panel: 'Panel docente', revision: 'Revisión', proyeccion: 'Cierre', papel: 'Hoja de práctica' };
  if (!Object.hasOwn(titulos, vista)) throw new Error('Vista desconocida.');
  const titulo = titulos[vista];
  const contenido = contenidoVista(vista, modelo);
  const datos = JSON.stringify({ modelo, baseURL }).replace(/</g, '\\u003c');
  const interaccion = vista === 'practica' && modelo.abierta ? `<script>(${iniciarSesionVista.toString()})()</script>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title><style>body{font:1.2rem system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem}input,button{font:inherit}</style></head><body><main><h1>${titulo}</h1>${contenido}</main><script type="application/json" id="datos">${datos}</script>${interaccion}</body></html>`;
}

function contenidoVista(vista, modelo) {
  switch (vista) {
    case 'practica':
      return `<p>Código: <strong>${escaparHtml(modelo.codigo)}</strong></p>${modelo.abierta ? '<form id="sesion"><label>Número de lista <input name="numero_lista" type="number" min="1" step="1" required></label> <button>Entrar</button></form><p id="estado" role="status"></p>' : '<p>Práctica cerrada.</p>'}`;
    case 'proyeccion':
      return `<p>Código: <strong>${escaparHtml(modelo.codigo)}</strong></p><p>Cierra: ${escaparHtml(modelo.cierra_en)}</p>`;
    case 'panel':
      return `<p>Practicaron: ${escaparHtml(modelo.practicaron)}</p><p>Con patrón: ${escaparHtml(modelo.con_patron)}</p>`;
    case 'revision':
      return `<h2>${escaparHtml(modelo.contenido?.titulo)}</h2><p>${escaparHtml(modelo.contenido?.objetivo)}</p>`;
    case 'papel':
      return (modelo.items ?? []).map((item) => `<article><h2>${escaparHtml(item.enunciado)}</h2><ol>${item.pasos.map((paso) => `<li>${escaparHtml(paso.enunciado)}</li>`).join('')}</ol></article>`).join('');
  }
}

function iniciarSesionVista() {
  const { modelo, baseURL } = JSON.parse(document.getElementById('datos').textContent);
  const formulario = document.getElementById('sesion');
  const salida = document.getElementById('estado');
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const boton = formulario.querySelector('button');
    boton.disabled = true;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const clave = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    try {
      const respuesta = await fetch(`${baseURL}/sesion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': clave },
        body: JSON.stringify({ codigo: modelo.codigo, numero_lista: formulario.elements.numero_lista.valueAsNumber, origen: 'clase' }),
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.error?.mensaje || 'No se pudo abrir la sesión.');
      const actual = datos.estado.actual;
      salida.textContent = actual ? `${actual.enunciado} · ${actual.paso.enunciado}` : 'Práctica terminada.';
    } catch (error) {
      salida.textContent = error.message;
    } finally {
      boton.disabled = false;
    }
  });
}
