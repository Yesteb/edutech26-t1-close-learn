// ABI v1 — CONTRACTS.md §3. Declaración de función de primer nivel con nombre y argumentos
// exactos: render(vista,modelo,baseURL) -> HTML autocontenido. Sin módulos, imports, export,
// require, DOM ni dependencias externas en el ámbito de carga. El HTML que esta función
// devuelve sí puede contener JavaScript de navegador (ese código corre en el cliente, no aquí).
function escaparHtml(valor) {
  return String(valor == null ? '' : valor).replace(/[&<>"']/g, function (caracter) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[caracter];
  });
}

function jsonParaHtml(valor) {
  return JSON.stringify(valor).replace(/</g, '\\u003c');
}

function plantilla(titulo, marcado, config, script) {
  return '<!doctype html>\n<html lang="es">\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<meta name="referrer" content="no-referrer">\n' +
    '<title>' + escaparHtml(titulo) + '</title>\n' +
    '<style>\n' +
    '  body{font:18px/1.5 system-ui,sans-serif;color:#182138;background:#f5f7fb;margin:0}\n' +
    '  main{max-width:44rem;margin:0 auto;padding:1.25rem}\n' +
    '  h1{line-height:1.15} label{display:block;margin:.75rem 0}\n' +
    '  button,input,select,textarea{box-sizing:border-box;font:inherit;padding:.5rem;max-width:100%}\n' +
    '  input[type=number]{width:8rem}\n' +
    '  input:not([type=number]),select,textarea{display:block;width:100%}\n' +
    '  button{cursor:pointer;margin:0 .5rem .5rem 0}\n' +
    '  a{color:#164d9a;overflow-wrap:anywhere} [hidden]{display:none!important}\n' +
    '  .code{font-size:3rem;letter-spacing:.12em;font-weight:bold}\n' +
    '  .qr{display:block;width:min(15rem,100%);height:auto}\n' +
    '  .pista{border-left:.25rem solid #164d9a;padding-left:.75rem}\n' +
    '  .parrafo-resaltado{background:#fff3b0;padding:.25rem .5rem;border-radius:.25rem}\n' +
    '  .error{color:#9e2020}\n' +
    '  .voz{background:none;border:1px solid #164d9a;border-radius:.3rem}\n' +
    '  [data-alto-contraste] body{background:#000;color:#fff}\n' +
    '  [data-alto-contraste] a{color:#9fd3ff}\n' +
    '  [data-letra-grande] body{font-size:24px}\n' +
    '  @media print{body{background:white;color:black} .no-print{display:none}}\n' +
    '</style>\n' +
    '<main><h1>' + escaparHtml(titulo) + '</h1>' + marcado + '</main>\n' +
    (script ? '<script type="application/json" id="config">' + jsonParaHtml(config) + '</script>\n' +
      '<script>(' + script.toString() + ')();</script>' : '') +
    '</html>';
}

function qr(url) {
  // Los enlaces del mock caben en un bloque versión 4-L. Se renderizan sus módulos localmente.
  var bytes = [];
  for (var i = 0; i < url.length; i++) bytes.push(url.charCodeAt(i) & 0xff);
  if (bytes.length > 78) return '';

  var bits = [];
  function anexar(valor, ancho) {
    for (var bit = ancho - 1; bit >= 0; bit--) bits.push((valor >>> bit) & 1);
  }
  anexar(4, 4);
  anexar(bytes.length, 8);
  for (var b = 0; b < bytes.length; b++) anexar(bytes[b], 8);
  anexar(0, 4);
  var datos = [];
  for (var i2 = 0; i2 < bits.length; i2 += 8) {
    var byte = 0;
    for (var j = 0; j < 8; j++) byte = (byte << 1) | (bits[i2 + j] || 0);
    datos.push(byte);
  }
  for (var k = 0; datos.length < 80; k++) datos.push(k % 2 === 0 ? 0xec : 0x11);

  function multiplicar(izq, der) {
    var producto = 0;
    for (; der > 0; der >>>= 1) {
      if (der & 1) producto ^= izq;
      izq = (izq << 1) ^ ((izq & 0x80) ? 0x11d : 0);
    }
    return producto;
  }
  var generador = [1];
  var raiz = 1;
  for (var g = 0; g < 20; g++) {
    var siguiente = new Array(generador.length + 1).fill(0);
    for (var idx = 0; idx < generador.length; idx++) {
      siguiente[idx] ^= generador[idx];
      siguiente[idx + 1] ^= multiplicar(generador[idx], raiz);
    }
    generador = siguiente;
    raiz = multiplicar(raiz, 2);
  }
  var resto = datos.concat(new Array(20).fill(0));
  for (var r = 0; r < datos.length; r++) {
    var factor = resto[r];
    for (var idx2 = 0; idx2 < generador.length; idx2++) {
      resto[r + idx2] ^= multiplicar(factor, generador[idx2]);
    }
  }
  var codewords = datos.concat(resto.slice(datos.length));

  var tamano = 33;
  var matriz = [];
  for (var y0 = 0; y0 < tamano; y0++) matriz.push(new Array(tamano).fill(null));
  function marcar(x, y, valor) { matriz[y][x] = Boolean(valor); }

  for (var i3 = 0; i3 < tamano; i3++) {
    marcar(i3, 6, i3 % 2 === 0);
    marcar(6, i3, i3 % 2 === 0);
  }
  var centros = [[3, 3], [tamano - 4, 3], [3, tamano - 4]];
  for (var c = 0; c < centros.length; c++) {
    var cx = centros[c][0];
    var cy = centros[c][1];
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx;
        var y = cy + dy;
        var distancia = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && y >= 0 && x < tamano && y < tamano) marcar(x, y, distancia !== 2 && distancia !== 4);
      }
    }
  }
  for (var dy2 = -2; dy2 <= 2; dy2++) {
    for (var dx2 = -2; dx2 <= 2; dx2++) {
      marcar(26 + dx2, 26 + dy2, Math.max(Math.abs(dx2), Math.abs(dy2)) !== 1);
    }
  }

  function bitFormato(indice) { return (0x77c4 >>> indice) & 1; }
  for (var f = 0; f <= 5; f++) marcar(8, f, bitFormato(f));
  marcar(8, 7, bitFormato(6));
  marcar(8, 8, bitFormato(7));
  marcar(7, 8, bitFormato(8));
  for (var f2 = 9; f2 < 15; f2++) marcar(14 - f2, 8, bitFormato(f2));
  for (var f3 = 0; f3 < 8; f3++) marcar(tamano - 1 - f3, 8, bitFormato(f3));
  for (var f4 = 8; f4 < 15; f4++) marcar(8, tamano - 15 + f4, bitFormato(f4));
  marcar(8, tamano - 8, true);

  var posicion = 0;
  var subiendo = true;
  for (var der = tamano - 1; der >= 1; der -= 2) {
    if (der === 6) der--;
    for (var fila = 0; fila < tamano; fila++) {
      var y2 = subiendo ? tamano - 1 - fila : fila;
      var columnas = [der, der - 1];
      for (var cc = 0; cc < columnas.length; cc++) {
        var x2 = columnas[cc];
        if (matriz[y2][x2] !== null) continue;
        var bit = (codewords[posicion >> 3] >>> (7 - (posicion & 7))) & 1;
        marcar(x2, y2, bit ^ Number((x2 + y2) % 2 === 0));
        posicion++;
      }
    }
    subiendo = !subiendo;
  }

  var camino = '';
  for (var yy = 0; yy < tamano; yy++) {
    for (var xx = 0; xx < tamano; xx++) {
      if (matriz[yy][xx]) camino += 'M' + (xx + 4) + ' ' + (yy + 4) + 'h1v1h-1z';
    }
  }
  return '<svg class="qr" viewBox="0 0 41 41" role="img" aria-label="Código QR de la práctica" ' +
    'shape-rendering="crispEdges"><rect width="41" height="41" fill="white"/><path d="' + camino + '"/></svg>';
}

function clientePractica() {
  var config = JSON.parse(document.getElementById('config').textContent);
  var base = config.base;
  var codigo = config.codigo;
  function porId(id) { return document.getElementById(id); }
  var mensajes = porId('messages');
  var login = porId('login');
  var ejercicio = porId('exercise');
  var intentos = porId('attempts');
  var respuesta = porId('respuesta');
  var razon = porId('razon');
  var lista = porId('numero_lista');
  var claveAlmacen = 'mock-practica-lista-' + codigo;
  var sesion;
  var estado;
  var enviando = false;
  var sintesisActiva = false;

  function uuid() {
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    var hex = Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  function hablar(texto) {
    if (!sintesisActiva || !texto || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      var enunciado = new SpeechSynthesisUtterance(texto);
      enunciado.lang = 'es';
      speechSynthesis.speak(enunciado);
    } catch (error) { /* síntesis no disponible en este navegador */ }
  }

  async function pedir(ruta, cuerpo) {
    var headers = { Accept: 'application/json' };
    if (sesion) headers.Authorization = 'Bearer ' + sesion;
    var opciones = { headers: headers };
    if (cuerpo) {
      opciones.method = 'POST';
      opciones.body = JSON.stringify(cuerpo);
      headers['Content-Type'] = 'application/json';
      headers['Idempotency-Key'] = uuid();
    }
    var reintentos = ruta === '/intento' ? 1 : 0;
    for (var intento = 0; intento <= reintentos; intento++) {
      var resultado;
      var json;
      try {
        resultado = await fetch(base + ruta, Object.assign({}, opciones,
          { signal: AbortSignal.timeout(ruta === '/intento' ? 3000 : 5000) }));
        json = await resultado.json();
      } catch (error) {
        if (intento < reintentos) continue;
        throw new Error('El servidor no confirmó la operación. Consulta tu estado o vuelve a ingresar.');
      }
      if (resultado.ok) return json;
      if ([503, 504].indexOf(resultado.status) !== -1 && intento < reintentos) continue;
      var problema = new Error((json.error && json.error.mensaje) || 'La operación falló.');
      problema.code = json.error && json.error.codigo;
      throw problema;
    }
  }

  function render(siguiente, solucion) {
    estado = siguiente;
    login.hidden = true;
    ejercicio.hidden = false;
    porId('progress').textContent = estado.items_terminados + ' de ' + estado.items_asignados + ' ejercicios terminados.';
    porId('solution').textContent = solucion || '';
    porId('hint').textContent = estado.pista ? ('Pista ' + estado.pista.nivel + '. ' + estado.pista.texto) : '';
    var actual = estado.actual;
    intentos.hidden = !actual;
    var enunciadoItem = actual ? actual.enunciado : 'Práctica terminada';
    var enunciadoPaso = actual ? actual.paso.enunciado : '';
    porId('item').textContent = enunciadoItem;
    porId('question').textContent = enunciadoPaso;
    var lectura = porId('reading');
    lectura.replaceChildren();
    if (actual && actual.texto) {
      // CONTRACTS.md: "la segunda pista... resalta el párrafo pertinente" (parrafo_ref es
      // 1-based: 1 = primer párrafo). Cada párrafo es su propio <p> para poder resaltar solo uno.
      var resaltado = estado.pista ? estado.pista.parrafo_ref : null;
      actual.texto.parrafos.forEach(function (parrafo, indice) {
        var elemento = document.createElement('p');
        elemento.textContent = parrafo;
        if (resaltado === indice + 1) elemento.className = 'parrafo-resaltado';
        lectura.appendChild(elemento);
      });
    }
    if (estado.adaptaciones) {
      document.documentElement.toggleAttribute('data-letra-grande', Boolean(estado.adaptaciones.letra_grande));
      document.documentElement.toggleAttribute('data-alto-contraste', Boolean(estado.adaptaciones.alto_contraste));
      sintesisActiva = Boolean(estado.adaptaciones.voz);
    }
    if (actual && solucion === undefined) hablar(enunciadoPaso);
    else if (solucion) hablar(solucion);
    if (!actual) return;

    razon.replaceChildren(new Option('Selecciona una razón', ''));
    for (var i = 0; i < actual.paso.razones.length; i++) {
      razon.add(new Option(actual.paso.razones[i].texto, actual.paso.razones[i].id));
    }
    respuesta.value = '';
    porId('help').hidden = estado.modo !== 'practica' || estado.fase !== 'paso';
    porId('otra_pista').hidden = !estado.pista || estado.pista.nivel >= 3;
    porId('ver_solucion').hidden = (estado.pista && estado.pista.nivel) !== 3;
  }

  async function entrar() {
    if (enviando) return;
    enviando = true;
    mensajes.textContent = '';
    try {
      var resultado = await pedir('/sesion', { codigo: codigo, numero_lista: Number(lista.value), origen: 'clase' });
      sesion = resultado.sesion;
      try { sessionStorage.setItem(claveAlmacen, lista.value); } catch (error) { /* el reingreso manual sigue disponible */ }
      render(resultado.estado);
    } catch (error) {
      mensajes.textContent = error.message;
    } finally {
      enviando = false;
    }
  }

  async function actuar(accion) {
    if (enviando || !estado || !estado.actual) return;
    enviando = true;
    mensajes.textContent = '';
    try {
      var cuerpo = { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: accion };
      if (accion === 'responder') {
        cuerpo.respuesta = respuesta.value;
        cuerpo.razon = razon.value;
      }
      var resultado = await pedir('/intento', cuerpo);
      render(resultado.estado, resultado.solucion);
      if (resultado.correcta === false && !resultado.pista && estado.modo === 'practica') {
        mensajes.textContent = 'Revisa tu respuesta.';
      }
    } catch (error) {
      mensajes.textContent = error.message;
      if (error.code === 'REVISION_OBSOLETA') {
        try { render(await pedir('/estado')); } catch (recuperacion) {
          mensajes.textContent = recuperacion.message;
        }
      }
    } finally {
      enviando = false;
    }
  }

  login.addEventListener('submit', function (evento) { evento.preventDefault(); entrar(); });
  intentos.addEventListener('submit', function (evento) { evento.preventDefault(); actuar('responder'); });
  var botonesAyuda = porId('help').querySelectorAll('button');
  for (var h = 0; h < botonesAyuda.length; h++) {
    botonesAyuda[h].addEventListener('click', function () { actuar(this.id); });
  }
  porId('change').addEventListener('click', function () {
    if (enviando) return;
    sesion = undefined;
    estado = undefined;
    try { sessionStorage.removeItem(claveAlmacen); } catch (error) { /* almacenamiento bloqueado */ }
    login.hidden = false;
    ejercicio.hidden = true;
    mensajes.textContent = '';
    lista.focus();
  });

  try { lista.value = sessionStorage.getItem(claveAlmacen) || ''; } catch (error) { /* almacenamiento bloqueado */ }
  if (lista.value && lista.checkValidity()) entrar();
}

function clientePanel() {
  var config = JSON.parse(document.getElementById('config').textContent);
  function porId(id) { return document.getElementById(id); }
  var actualizando = false;
  async function actualizar() {
    if (actualizando) return;
    actualizando = true;
    try {
      var resultado = await fetch(config.url, {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + config.token },
        signal: AbortSignal.timeout(5000),
      });
      var panel = await resultado.json();
      if (!resultado.ok) throw new Error((panel.error && panel.error.mensaje) || 'No se pudo actualizar el panel.');
      porId('pattern').textContent = panel.con_patron + '/' + panel.practicaron;
      porId('ce').textContent = panel.datos_insuficientes ? 'Datos insuficientes.' :
        [panel.ce_id, panel.paso_frecuente ? ('Paso ' + panel.paso_frecuente) : null].filter(Boolean).join(' · ');
      porId('health').textContent = (panel.salud && panel.salud.semaforo) || '';
      porId('panel-message').textContent = '';
    } catch (error) {
      porId('panel-message').textContent = error.message;
    } finally {
      actualizando = false;
    }
  }
  setInterval(actualizar, 5000);
}

function render(vista, modelo, baseURL) {
  var html = escaparHtml;
  function enlace(url, etiqueta) { return '<a href="' + html(url) + '">' + html(etiqueta) + '</a>'; }

  if (vista === 'practica') {
    return plantilla(modelo.modo === 'cierre' ? 'Cierre' : 'Práctica', '' +
      '<p>Código <strong>' + html(modelo.codigo) + '</strong></p>' +
      '<p id="messages" aria-live="polite" class="error"></p>' +
      '<form id="login">' +
      '<label>Número de lista <input name="numero_lista" id="numero_lista" type="number" min="1" required></label>' +
      '<button>Ingresar</button></form>' +
      '<section id="exercise" hidden>' +
      '<p id="progress"></p><h2 id="item"></h2><div id="reading"></div><p id="question"></p>' +
      '<p id="hint" class="pista" aria-live="polite"></p><p id="solution" aria-live="polite"></p>' +
      '<form id="attempts">' +
      '<label>Respuesta <input id="respuesta" maxlength="120" required autocomplete="off"></label>' +
      '<label>Razón <select id="razon" required></select></label>' +
      '<button>Enviar respuesta</button>' +
      '<div id="help"><button type="button" id="otra_pista">Otra pista</button>' +
      '<button type="button" id="ver_solucion">Ver solución</button>' +
      '<button type="button" id="finalizar_sin_resolver">Terminar sin resolver</button></div>' +
      '</form><button type="button" id="change">Cambiar número de lista</button></section>',
      { base: baseURL, codigo: modelo.codigo }, clientePractica);
  }

  if (vista === 'panel') {
    var sufijo = '?token=' + encodeURIComponent(modelo.token);
    var rutaClase = '/' + encodeURIComponent(modelo.clase_id);
    var explicacion = modelo.datos_insuficientes ? 'Datos insuficientes.' :
      [modelo.ce_id, modelo.paso_frecuente ? ('Paso ' + modelo.paso_frecuente) : null].filter(Boolean).join(' · ');
    return plantilla('Panel docente', '' +
      (modelo.datos_ficticios ? '<p>Datos ficticios</p>' : '') +
      '<p><strong id="pattern">' + html(modelo.con_patron) + '/' + html(modelo.practicaron) + '</strong> estudiantes con patrón</p>' +
      '<p id="ce">' + html(explicacion) + '</p><p>Estado de los servicios <strong id="health">' + html(modelo.salud && modelo.salud.semaforo) + '</strong></p>' +
      '<p id="panel-message" aria-live="polite" class="error"></p>' +
      '<p>' + enlace(baseURL + '/papel' + rutaClase + sufijo + '&forma=A', 'Ver hoja A') + '</p>' +
      '<p>' + enlace(baseURL + '/papel' + rutaClase + sufijo + '&forma=B', 'Ver hoja B') + '</p>' +
      (modelo.actividad ? '<p>' + enlace(baseURL + '/revision/' + encodeURIComponent(modelo.actividad.actividad_id) + sufijo, 'Ver refuerzo') + '</p>' : ''),
      { url: baseURL + '/panel' + rutaClase, token: modelo.token }, clientePanel);
  }

  if (vista === 'papel') {
    var items = modelo.items.map(function (item) {
      return '<section><h2>' + html(item.enunciado) + '</h2><ol>' +
        item.pasos.map(function (paso) {
          return '<li>' + html(paso.enunciado) + '<p>Respuesta y razón ____________________</p></li>';
        }).join('') + '</ol></section>';
    }).join('');
    return plantilla('Hoja de práctica ' + modelo.forma, '' +
      '<button class="no-print" onclick="print()">Imprimir</button>' +
      (modelo.texto ? '<h2>' + html(modelo.texto.titulo) + '</h2>' +
        modelo.texto.parrafos.map(function (p) { return '<p>' + html(p) + '</p>'; }).join('') : '') +
      items);
  }

  if (vista === 'revision') {
    return plantilla('Revisión del refuerzo', '' +
      '<p>' + html(modelo.estado) + ' · ' + html(modelo.origen) + ' · ' + html(modelo.fuente) + '</p>' +
      '<h2>' + html(modelo.contenido.titulo) + '</h2><p>' + html(modelo.contenido.objetivo) + '</p>' +
      '<p>' + html(modelo.contenido.minutos) + ' minutos · ' + html(modelo.contenido.materiales.join(', ')) + '</p>' +
      '<ol>' + modelo.contenido.pasos.map(function (p) { return '<li>' + html(p) + '</li>'; }).join('') + '</ol>' +
      '<p>' + html(modelo.contenido.pregunta_cierre) + '</p>');
  }

  if (vista === 'proyeccion') {
    return plantilla('Cierre de la práctica', '' +
      '<p class="code">' + html(modelo.codigo) + '</p>' +
      '<p>' + enlace(modelo.practica_url, modelo.practica_url) + '</p>' +
      '<p>Cierra a las <time datetime="' + html(modelo.cierra_en) + '">' + html(modelo.cierra_en) + '</time>.</p>' +
      qr(modelo.practica_url));
  }

  throw new Error('Vista desconocida: ' + vista);
}
