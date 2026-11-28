const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const jsonForHtml = value => JSON.stringify(value).replaceAll('<', '\\u003c');

function shell(title, markup, config, script) {
  return `<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>
  body{font:18px/1.5 system-ui,sans-serif;color:#182138;background:#f5f7fb;margin:0}
  main{max-width:44rem;margin:0 auto;padding:1.25rem}
  h1{line-height:1.15} label{display:block;margin:.75rem 0}
  button,input,select,textarea{box-sizing:border-box;font:inherit;padding:.5rem;max-width:100%}
  input[type=number]{width:8rem}
  input:not([type=number]),select,textarea{display:block;width:100%}
  button{cursor:pointer;margin:0 .5rem .5rem 0}
  a{color:#164d9a;overflow-wrap:anywhere} [hidden]{display:none!important}
  .code{font-size:3rem;letter-spacing:.12em;font-weight:bold}
  .qr{display:block;width:min(15rem,100%);height:auto}
  .pista{border-left:.25rem solid #164d9a;padding-left:.75rem}
  .error{color:#9e2020}
  @media print{body{background:white;color:black} .no-print{display:none}}
</style>
<main><h1>${escapeHtml(title)}</h1>${markup}</main>
${script ? `<script type="application/json" id="config">${jsonForHtml(config)}</script>
<script>(${script.toString()})();</script>` : ''}
</html>`;
}

function qr(url) {
  // Mock links fit in one version 4-L block. Render its modules locally.
  const bytes = Buffer.from(url, 'utf8');
  if (bytes.length > 78) return '';

  const bits = [];
  function append(value, width) {
    for (let bit = width - 1; bit >= 0; bit--) bits.push((value >>> bit) & 1);
  }
  append(4, 4);
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, 4);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  }
  for (let i = 0; data.length < 80; i++) data.push(i % 2 === 0 ? 0xec : 0x11);

  function multiply(left, right) {
    let product = 0;
    for (; right > 0; right >>>= 1) {
      if (right & 1) product ^= left;
      left = (left << 1) ^ ((left & 0x80) ? 0x11d : 0);
    }
    return product;
  }
  let generator = [1];
  let root = 1;
  for (let i = 0; i < 20; i++) {
    const next = new Array(generator.length + 1).fill(0);
    for (const [index, coefficient] of generator.entries()) {
      next[index] ^= coefficient;
      next[index + 1] ^= multiply(coefficient, root);
    }
    generator = next;
    root = multiply(root, 2);
  }
  const remainder = [...data, ...new Array(20).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = remainder[i];
    for (const [index, coefficient] of generator.entries()) {
      remainder[i + index] ^= multiply(factor, coefficient);
    }
  }
  const codewords = [...data, ...remainder.slice(data.length)];

  const size = 33;
  const matrix = Array.from({ length: size }, () => new Array(size).fill(null));
  const set = (x, y, value) => { matrix[y][x] = Boolean(value); };

  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const [centerX, centerY] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = centerX + dx;
        const y = centerY + dy;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, distance !== 2 && distance !== 4);
      }
    }
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      set(26 + dx, 26 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  // Format bits for level L and mask 0, including the format XOR mask.
  const formatBit = index => (0x77c4 >>> index) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, formatBit(i));
  set(8, 7, formatBit(6));
  set(8, 8, formatBit(7));
  set(7, 8, formatBit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, formatBit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, formatBit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, formatBit(i));
  set(8, size - 8, true);

  let position = 0;
  let upwards = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = upwards ? size - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (matrix[y][x] !== null) continue;
        const bit = (codewords[position >> 3] >>> (7 - (position & 7))) & 1;
        set(x, y, bit ^ Number((x + y) % 2 === 0));
        position++;
      }
    }
    upwards = !upwards;
  }

  const path = matrix.map((row, y) => row.map((dark, x) =>
    dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join('');
  return `<svg class="qr" viewBox="0 0 41 41" role="img" aria-label="Código QR de la práctica" shape-rendering="crispEdges"><rect width="41" height="41" fill="white"/><path d="${path}"/></svg>`;
}

function practiceClient() {
  const { base, codigo } = JSON.parse(document.getElementById('config').textContent);
  const byId = id => document.getElementById(id);
  const messages = byId('messages');
  const login = byId('login');
  const exercise = byId('exercise');
  const attempts = byId('attempts');
  const response = byId('respuesta');
  const reason = byId('razon');
  const list = byId('numero_lista');
  const storageKey = 'mock-practica-lista-' + codigo;
  let session;
  let state;
  let sending = false;

  function uuid() {
    // getRandomValues also works over HTTP on the test LAN.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  async function request(path, body) {
    const headers = { Accept: 'application/json' };
    if (session) headers.Authorization = 'Bearer ' + session;
    const options = { headers };
    if (body) {
      options.method = 'POST';
      options.body = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Idempotency-Key'] = uuid();
    }
    const retries = path === '/intento' ? 1 : 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      let result;
      let json;
      try {
        result = await fetch(base + path, {
          ...options, signal: AbortSignal.timeout(path === '/intento' ? 3000 : 5000),
        });
        json = await result.json();
      } catch {
        if (attempt < retries) continue;
        throw new Error('El servidor no confirmó la operación. Consulta tu estado o vuelve a ingresar.');
      }
      if (result.ok) return json;
      if ([503, 504].includes(result.status) && attempt < retries) continue;
      const error = new Error(json.error?.mensaje ?? 'La operación falló.');
      error.code = json.error?.codigo;
      throw error;
    }
  }

  function render(next, solution = null) {
    state = next;
    login.hidden = true;
    exercise.hidden = false;
    byId('progress').textContent = `${state.items_terminados} de ${state.items_asignados} ejercicios terminados.`;
    byId('solution').textContent = solution ?? '';
    byId('hint').textContent = state.pista ? `Pista ${state.pista.nivel}. ${state.pista.texto}` : '';
    const actual = state.actual;
    attempts.hidden = !actual;
    byId('item').textContent = actual?.enunciado ?? 'Práctica terminada';
    byId('question').textContent = actual?.paso.enunciado ?? '';
    byId('reading').textContent = actual?.texto?.parrafos.join('\n') ?? '';
    if (!actual) return;

    reason.replaceChildren(new Option('Selecciona una razón', ''));
    for (const option of actual.paso.razones) reason.add(new Option(option.texto, option.id));
    response.value = '';
    byId('help').hidden = state.modo !== 'practica' || state.fase !== 'paso';
    byId('otra_pista').hidden = !state.pista || state.pista.nivel >= 3;
    byId('ver_solucion').hidden = state.pista?.nivel !== 3;
  }

  async function enter() {
    if (sending) return;
    sending = true;
    messages.textContent = '';
    try {
      const result = await request('/sesion', { codigo, numero_lista: Number(list.value), origen: 'clase' });
      session = result.sesion;
      try { sessionStorage.setItem(storageKey, list.value); } catch { /* Manual reentry remains available. */ }
      render(result.estado);
    } catch (error) {
      messages.textContent = error.message;
    } finally {
      sending = false;
    }
  }

  async function act(accion) {
    if (sending || !state?.actual) return;
    sending = true;
    messages.textContent = '';
    try {
      const body = { paso_id: state.actual.paso.paso_id, revision: state.revision, accion };
      if (accion === 'responder') Object.assign(body, { respuesta: response.value, razon: reason.value });
      const result = await request('/intento', body);
      render(result.estado, result.solucion);
      if (result.correcta === false && !result.pista && state.modo === 'practica') {
        messages.textContent = 'Revisa tu respuesta.';
      }
    } catch (error) {
      messages.textContent = error.message;
      if (error.code === 'REVISION_OBSOLETA') {
        try { render(await request('/estado')); } catch (recovery) {
          messages.textContent = recovery.message;
        }
      }
    } finally {
      sending = false;
    }
  }

  login.addEventListener('submit', event => { event.preventDefault(); void enter(); });
  attempts.addEventListener('submit', event => { event.preventDefault(); void act('responder'); });
  for (const button of byId('help').querySelectorAll('button')) {
    button.addEventListener('click', () => { void act(button.id); });
  }
  byId('change').addEventListener('click', () => {
    if (sending) return;
    session = undefined;
    state = undefined;
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be blocked. */ }
    login.hidden = false;
    exercise.hidden = true;
    messages.textContent = '';
    list.focus();
  });

  try { list.value = sessionStorage.getItem(storageKey) ?? ''; } catch { /* Storage may be blocked. */ }
  if (list.value && list.checkValidity()) void enter();
}

function panelClient() {
  const { url, token } = JSON.parse(document.getElementById('config').textContent);
  const byId = id => document.getElementById(id);
  let updating = false;
  async function refresh() {
    if (updating) return;
    updating = true;
    try {
      const result = await fetch(url, {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(5000),
      });
      const panel = await result.json();
      if (!result.ok) throw new Error(panel.error?.mensaje ?? 'No se pudo actualizar el panel.');
      byId('pattern').textContent = `${panel.con_patron}/${panel.practicaron}`;
      byId('ce').textContent = panel.datos_insuficientes ? 'Datos insuficientes.' :
        [panel.ce_id, panel.paso_frecuente && 'Paso ' + panel.paso_frecuente].filter(Boolean).join(' · ');
      byId('health').textContent = panel.salud?.semaforo ?? '';
      byId('panel-message').textContent = '';
    } catch (error) {
      byId('panel-message').textContent = error.message;
    } finally {
      updating = false;
    }
  }
  setInterval(refresh, 5000);
}

export function page(kind, model, { base, token } = {}) {
  const html = escapeHtml;
  const link = (url, label) => `<a href="${html(url)}">${html(label)}</a>`;
  switch (kind) {
    case 'form':
      return shell('Asignar práctica', `
        ${model?.panel_url ? `<p>${link(model.panel_url, 'Ver el panel del escenario de prueba')}</p>` : ''}
        <form method="post" action="/form/asignar-practica">
          <label>Grado <input name="grado" value="8vo EGB" required></label>
          <label>Paralelo <input name="paralelo" value="B" required></label>
          <label>Área <select name="area"><option>Matemática</option><option>Lengua</option></select></label>
          <label>Código de destreza <input name="destreza_codigo" value="M.3.1.39" required></label>
          <label>Minutos de refuerzo <select name="minutos_refuerzo"><option>8</option><option>10</option><option>15</option></select></label>
          <label>Materiales (separados por comas) <input name="materiales" value="papel"></label>
          <label>Número de estudiantes <input type="number" name="n_estudiantes" value="20" min="1" required></label>
          <label>Código docente <input name="docente_codigo" value="DOC-DEMO" required></label>
          <button>Asignar práctica</button>
        </form>`);
    case 'assigned':
      return shell('Práctica asignada', `
        <p>${link(model.panel_url, 'Abrir panel docente')}</p>
        <p>${link(model.practica_url, model.practica_url)}</p>
        <p class="code">${html(model.codigo)}</p>${qr(model.practica_url)}`);
    case 'practice':
      return shell(model.modo === 'cierre' ? 'Cierre' : 'Práctica', `
        <p>Código <strong>${html(model.codigo)}</strong></p>
        <p id="messages" aria-live="polite" class="error"></p>
        <form id="login">
          <label>Número de lista <input name="numero_lista" id="numero_lista" type="number" min="1" required></label>
          <button>Ingresar</button>
        </form>
        <section id="exercise" hidden>
          <p id="progress"></p><h2 id="item"></h2><p id="reading"></p><p id="question"></p>
          <p id="hint" class="pista" aria-live="polite"></p><p id="solution" aria-live="polite"></p>
          <form id="attempts">
            <label>Respuesta <input id="respuesta" maxlength="120" required autocomplete="off"></label>
            <label>Razón <select id="razon" required></select></label>
            <button>Enviar respuesta</button>
            <div id="help">
              <button type="button" id="otra_pista">Otra pista</button>
              <button type="button" id="ver_solucion">Ver solución</button>
              <button type="button" id="finalizar_sin_resolver">Terminar sin resolver</button>
            </div>
          </form>
          <button type="button" id="change">Cambiar número de lista</button>
        </section>`, { base, codigo: model.codigo }, practiceClient);
    case 'panel': {
      const suffix = '?token=' + encodeURIComponent(token);
      const classPath = '/' + encodeURIComponent(model.clase_id);
      const explanation = model.datos_insuficientes ? 'Datos insuficientes.' :
        [model.ce_id, model.paso_frecuente && 'Paso ' + model.paso_frecuente].filter(Boolean).join(' · ');
      return shell('Panel docente', `
        ${model.datos_ficticios ? '<p>Datos ficticios</p>' : ''}
        <p><strong id="pattern">${html(model.con_patron)}/${html(model.practicaron)}</strong> estudiantes con patrón</p>
        <p id="ce">${html(explanation)}</p><p>Estado de los servicios <strong id="health">${html(model.salud?.semaforo)}</strong></p>
        <p id="panel-message" aria-live="polite" class="error"></p>
        <p>${link(base + '/papel' + classPath + suffix + '&forma=A', 'Ver hoja A')}</p>
        <p>${link(base + '/papel' + classPath + suffix + '&forma=B', 'Ver hoja B')}</p>
        ${model.actividad ? `<p>${link(base + '/revision/' + encodeURIComponent(model.actividad.actividad_id) + suffix, 'Ver refuerzo')}</p>` : ''}
        `, { url: base + '/panel' + classPath, token }, panelClient);
    }
    case 'paper':
      return shell('Hoja de práctica ' + model.forma, `
        <button class="no-print" onclick="print()">Imprimir</button>
        ${model.texto ? `<h2>${html(model.texto.titulo)}</h2>${model.texto.parrafos.map(text => `<p>${html(text)}</p>`).join('')}` : ''}
        ${model.items.map(item => `<section><h2>${html(item.enunciado)}</h2><ol>
          ${item.pasos.map(paso => `<li>${html(paso.enunciado)}<p>Respuesta y razón ____________________</p></li>`).join('')}
        </ol></section>`).join('')}`);
    case 'revision':
      return shell('Revisión del refuerzo', `
        <p>${html(model.estado)} · ${html(model.origen)} · ${html(model.fuente)}</p>
        <h2>${html(model.contenido.titulo)}</h2><p>${html(model.contenido.objetivo)}</p>
        <p>${html(model.contenido.minutos)} minutos · ${html(model.contenido.materiales.join(', '))}</p>
        <ol>${model.contenido.pasos.map(text => `<li>${html(text)}</li>`).join('')}</ol>
        <p>${html(model.contenido.pregunta_cierre)}</p>`);
    case 'projection':
      return shell('Cierre de la práctica', `
        <p class="code">${html(model.codigo)}</p>
        <p>${link(model.practica_url, model.practica_url)}</p>
        <p>Cierra a las <time datetime="${html(model.cierra_en)}">${html(model.cierra_en)}</time>.</p>
        ${qr(model.practica_url)}`);
    default:
      throw new Error('Vista del mock desconocida: ' + kind);
  }
}
