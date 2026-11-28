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

function marca() {
  // Isotipo propio (sin emoji): un trazo que simula el "cierre" de un paso aprendido.
  return '<svg class="marca" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
    '<circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".35"/>' +
    '<path d="M9 17.5 13.5 22 23 10.5" fill="none" stroke="currentColor" stroke-width="3" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function ilustracion() {
  return '<div class="ilustracion" aria-hidden="true">' +
    '<i class="arcos"></i><i class="hoja hoja-grande"></i><i class="hoja hoja-chica"></i>' +
    '<i class="fraccion fraccion-grande"></i><i class="fraccion fraccion-chica"></i><i class="punto"></i></div>';
}

function estilosVista() {
  return `
    :root{
      --fondo:#f2f5ff;--superficie:#fff;--texto:#142447;--tenue:#4c5b7c;--borde:#d7dff3;
      --azul-profundo:#142861;--azul:#254bd4;--azul-fuerte:#1d3ba8;--claro:#f8faff;
      --menta:#c4f1df;--cielo:#e8efff;--dorado:#ffce78;--aviso:#fff2d8;--peligro:#8c3029;--foco:#1746c8;
      --titular:"Segoe UI",system-ui,sans-serif;--sombra:0 20px 54px #203d960d;--radio:1.5rem;
    }
    *{box-sizing:border-box}
    html{-webkit-text-size-adjust:100%}
    body{font:18px/1.55 "Segoe UI",system-ui,sans-serif;color:var(--texto);margin:0;min-height:100vh;
      background:radial-gradient(ellipse at 100% 0%,#e3ebff,transparent 55%),var(--fondo)}
    [hidden]{display:none!important}
    .marca-barra, main{width:min(75rem,calc(100% - 3rem));margin-inline:auto}
    .marca-barra{min-height:5.25rem;display:flex;align-items:center;justify-content:space-between;gap:.75rem;
      border-bottom:1px solid var(--borde);margin-bottom:clamp(1.3rem,3.5vw,3.5rem)}
    .marca-enlace{display:inline-flex;align-items:center;gap:.65rem;min-height:44px;text-decoration:none;color:var(--texto)}
    .marca-enlace strong{font-size:1.28rem;letter-spacing:-.045em}
    .marca-enlace strong span{color:var(--azul)}
    .marca{width:2.25rem;height:2.25rem;padding:.25rem;flex:none;border-radius:50%;color:#fff;background:var(--azul)}
    .contexto{font-weight:650;font-size:.85rem;color:var(--tenue)}
    main{padding-bottom:3rem}
    h1,h2,p{margin:0}
    h1,h2{font-family:var(--titular);font-weight:750;letter-spacing:-.055em;line-height:1.05;text-wrap:balance}
    h1{font-size:clamp(2.5rem,6vw,5.15rem)}
    h2{font-size:clamp(1.65rem,3.75vw,2.65rem)}
    p{overflow-wrap:break-word}
    .encabezado{margin-bottom:clamp(1.2rem,3vw,2.25rem)}
    .encabezado>p,.hero p{margin-top:.85rem;max-width:34ch;color:var(--tenue)}
    .hero,.tarjeta{min-width:0;border-radius:var(--radio)}
    .tarjeta{background:var(--superficie);border:1px solid var(--borde);padding:clamp(1.05rem,3vw,2rem);box-shadow:var(--sombra)}
    .tarjeta>p+p{margin-top:.65rem}
    .hero,.metrica{position:relative;isolation:isolate;overflow:hidden;color:var(--claro);
      background:radial-gradient(ellipse at 92% 100%,#334fe0,transparent 78%),var(--azul-profundo)}
    .hero{padding:clamp(1.4rem,4vw,3.25rem);min-height:30rem}
    .hero p{color:var(--claro);max-width:28ch}
    .hero h1{max-width:11ch}
    .ilustracion{position:absolute;z-index:-1;pointer-events:none;bottom:-.6rem;right:-.5rem;
      width:min(100%,32rem);height:auto;aspect-ratio:1.58}
    .ilustracion i{display:block;position:absolute}
    .arcos{inset:4% -5% -19% 22%;border:1px solid #c7d9ff95;border-radius:49% 51% 38% 62%;transform:rotate(-23deg);
      box-shadow:0 0 0 .85rem #c4d8ff33,0 0 0 1.7rem #c4d8ff25,0 0 0 2.55rem #c4d8ff1c,0 0 0 3.4rem #c4d8ff14}
    .hoja{background:linear-gradient(134deg,#92d8ca,#58a8ac);border-radius:92% 4% 87% 14%}
    .hoja-grande{width:47%;height:56%;bottom:2%;right:-2%;transform:rotate(-11deg)}
    .hoja-chica{width:40%;height:36%;bottom:-1%;left:2%;transform:rotate(19deg);background:#7796f6}
    .fraccion{aspect-ratio:1;border-radius:50%;box-shadow:0 14px 24px #0f1f5160}
    .fraccion-grande{width:42%;right:14%;bottom:17%;transform:rotate(-26deg);
      background:conic-gradient(var(--menta) 0 31.8%,#243c8c 32% 33%,#91b3ff 33.2% 65%,#243c8c 65.2% 66.2%,#dce8ff 66.4% 99%,#243c8c 99.2%)}
    .fraccion-chica{width:25%;right:50%;bottom:16%;transform:rotate(21deg);
      background:conic-gradient(#edaa53 0 48.5%,#243c8c 49% 50%,var(--dorado) 50.5% 98.5%,#243c8c 99%)}
    .punto{width:1.1rem;aspect-ratio:1;right:12%;top:9%;border:1px solid var(--dorado);border-radius:50%}
    .practica{display:grid;align-items:start;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(1rem,2vw,1.65rem)}
    .practica .hero{align-self:stretch}
    .practica .encabezado{margin-bottom:0}
    .practica .tarjeta{min-height:30rem;display:grid;align-content:start;gap:1.25rem;padding:clamp(1.15rem,4vw,3rem)}
    .codigo-clase{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.65rem;
      padding-bottom:1.15rem;border-bottom:1px solid var(--borde);font-size:.89em;font-weight:650;color:var(--tenue)}
    .code{display:inline-block;background:var(--cielo);color:var(--texto);border-radius:.5rem;
      padding:.32em .52em;font:750 1.04em/1.1 ui-monospace,Consolas,monospace;letter-spacing:.12em}
    #login{display:grid;gap:1.35rem;margin-top:.25rem}
    #login button,#attempts>button{width:100%}
    label{display:grid;gap:.45rem;font-weight:650}
    button,input,select,textarea{font:inherit;max-width:100%;min-width:0;min-height:48px}
    input,select,textarea{width:100%;padding:.63em .78em;color:var(--texto);background:var(--superficie);
      border:1px solid var(--tenue);border-radius:.72rem}
    button{display:inline-flex;justify-content:center;align-items:center;gap:.5rem;text-align:center;
      padding:.65em 1em;border:1px solid transparent;border-radius:.72rem;background:var(--azul);color:var(--claro);
      font-weight:700;cursor:pointer;text-decoration:none;transition:background-color .18s,border-color .18s}
    button:hover{background:var(--azul-fuerte)}
    button[type=button]{background:var(--cielo);color:var(--texto)}
    button[type=button]:hover{border-color:var(--tenue)}
    :is(a,button,input,select,textarea):focus-visible{outline:3px solid var(--foco);outline-offset:3px}
    a{color:inherit;overflow-wrap:anywhere;text-underline-offset:.23em}
    a:hover{text-decoration-thickness:.13em}
    .error{color:var(--peligro);font-weight:650}
    #question:empty{display:none}
    [aria-live]:empty{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);
      padding:0;margin:0;border:0}
    .progreso{display:inline-block;padding:.35em .75em;border-radius:100vw;background:var(--cielo);
      color:var(--texto);font-size:.82em;font-weight:700;margin-bottom:.85rem}
    #item{font-size:clamp(1.9rem,4.2vw,3.25rem);overflow-wrap:anywhere}
    #question{margin-top:.7rem;font-weight:700}
    #reading p{margin-top:.75rem;max-width:65ch}
    #attempts{display:grid;gap:.95rem;margin-top:1.2rem}
    #help{display:flex;gap:.6rem;flex-wrap:wrap}
    #change{margin-top:1rem;background:transparent;text-decoration:underline;text-underline-offset:.2em}
    .pista,#solution{margin-top:.85rem;padding:.75em .9em;border-inline-start:.25rem solid var(--dorado);
      border-radius:.35rem .72rem .72rem .35rem;background:var(--aviso)}
    .parrafo-resaltado{background:var(--aviso);padding:.25em .45em;border-radius:.28rem}
    .panel-reticula{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:clamp(1rem,2vw,1.6rem)}
    .panel-lateral{display:grid;gap:1rem}
    .metrica{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:1rem;min-height:22rem}
    .metrica .ilustracion{width:min(58%,25rem);opacity:.59}
    .metrica strong{display:block;margin-top:.45rem;color:var(--menta);font:750 clamp(3.65rem,9vw,7rem)/1 var(--titular);
      font-variant-numeric:lining-nums tabular-nums;letter-spacing:-.065em}
    #ce:not(:empty){max-width:100%;padding:.3em .65em;border:1px solid #f3f6ff98;color:var(--claro);background:var(--azul-profundo);
      font-weight:650;font-size:.9em;border-radius:.5rem}
    .insignia{display:inline-flex;align-items:center;gap:.45em;padding:.3em .69em;border-radius:100vw;background:var(--cielo);
      color:var(--texto);font-size:.8em;font-weight:700;overflow-wrap:anywhere}
    .insignia.verde{background:#dfebcc;color:#2c4a21}
    .insignia.ambar{background:#f9e9c4;color:#734314}
    .insignia.rojo{background:#ffdfd5;color:#8c3029}
    #health-badge:has(#health:empty){display:none}
    #health-badge::before{content:"";width:.48rem;height:.48rem;border-radius:50%;background:currentColor;flex:none}
    .servicios{display:flex;flex-wrap:wrap;gap:.7em;align-items:center;justify-content:space-between}
    .servicios h2{font:700 1em/1.25 "Segoe UI",system-ui,sans-serif;letter-spacing:0}
    .recursos h2{margin-bottom:.55rem}
    .recursos a{display:flex;justify-content:space-between;align-items:center;gap:.75rem;min-height:46px;padding:.5em 0;
      border-top:1px solid var(--borde);font-weight:650;text-decoration:none}
    .recursos a:hover{text-decoration:underline}
    .recursos a::after{content:"";border-top:1.5px solid;border-right:1.5px solid;width:.45em;height:.45em;
      transform:rotate(45deg);margin-inline-end:.3em;flex:none}
    .problema{margin-top:1rem}
    .lectura,.revision,.hoja-impresa{max-width:54rem}
    .revision .cabecera-refuerzo{margin-bottom:1rem}
    .etiquetas{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.85rem}
    .revision h2+p,.revision .detalles{margin-top:.7rem}
    .fuente,.detalles{color:var(--tenue);font-size:.9em}
    .secuencia{padding-inline-start:1.65em;margin:1.3rem 0}
    .secuencia li{padding:.55em .75em;border-top:1px solid var(--borde)}
    .secuencia li::marker{font-weight:750;color:var(--tenue)}
    .pregunta-cierre{padding:.9em 1em;border-radius:.75rem;background:var(--cielo);font-weight:650}
    .proyeccion{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:clamp(1rem,2vw,1.6rem)}
    .proyeccion .hero{min-height:26rem;display:grid;align-content:start;gap:1rem}
    .proyeccion h1{font-size:clamp(2.35rem,5vw,4.35rem)}
    .proyeccion .code{font-size:clamp(2.25rem,7vw,5.4rem);padding:0;background:transparent;color:var(--menta)}
    .proyeccion .hero p{margin:0}
    .proyeccion .tarjeta{display:grid;justify-items:center;align-content:center;gap:1rem;text-align:center}
    .qr{display:block;width:min(15rem,100%);height:auto;background:#fff;border:1px solid var(--borde);border-radius:.85rem}
    .hoja-impresa section+section{margin-top:1.5rem;padding-top:1.25rem;border-top:1px solid var(--borde)}
    .hoja-impresa .tarjeta>button{margin-bottom:1.25rem}
    .hoja-impresa li+li{margin-top:.75rem}
    .hoja-impresa li p{margin-top:.35rem;color:var(--tenue)}
    [data-alto-contraste]{--fondo:#000;--superficie:#111;--texto:#fff;--tenue:#e8e8e8;--borde:#919191;
      --azul-profundo:#141414;--azul:#252525;--azul-fuerte:#444;--claro:#fff;--menta:#f4ff73;--cielo:#333;--aviso:#392a00;
      --peligro:#ffb4aa;--foco:#f4ff73;--dorado:#f4ff73}
    [data-alto-contraste] :is(body,.hero,.metrica){background:var(--fondo)}
    [data-alto-contraste] .ilustracion{display:none}
    [data-alto-contraste] .marca-enlace strong span{color:var(--menta)}
    [data-alto-contraste] button{border-color:var(--borde)}
    [data-alto-contraste] #attempts>button{background:var(--menta);color:#161616}
    [data-letra-grande] body{font-size:24px}
    @media (max-width:46rem){
      .marca-barra,main{width:calc(100% - 2rem)}
      .marca-barra{min-height:4rem}
      .practica,.panel-reticula,.proyeccion{grid-template-columns:minmax(0,1fr)}
      .practica .hero{min-height:15rem}
      .practica .hero h1{max-width:none}
      .practica .hero p{max-width:22ch}
      .practica .ilustracion{width:min(53%,14rem);bottom:0;right:-1.1rem;opacity:.72}
      .practica .tarjeta{min-height:0;gap:1rem}
      .practica:has(#exercise:not([hidden])) .hero{min-height:0;padding:1rem 1.15rem}
      .practica:has(#exercise:not([hidden])) .hero :is(p,.ilustracion){display:none}
      .practica:has(#exercise:not([hidden])) .hero h1{font-size:2rem}
      .metrica{min-height:16rem}
      .proyeccion .hero{min-height:16rem}
      .proyeccion .ilustracion{width:57%;opacity:.6}
    }
    @media (max-width:23rem){
      .practica .ilustracion{opacity:.45}
      .marca-enlace strong{font-size:1.1rem}
    }
    @media (prefers-reduced-motion:reduce){*{transition:none!important}}
    @media print{
      .marca-barra,.no-print{display:none}
      body{background:#fff;color:#000;font-size:11pt}
      main{width:100%;padding:0}
      .encabezado{margin-bottom:1rem}
      .hoja-impresa h1{font-size:24pt}
      .hoja-impresa h2{font-size:16pt}
      .hoja-impresa .tarjeta{padding:0;border:0;box-shadow:none;background:#fff}
      .hoja-impresa section{break-inside:avoid}
    }
  `;
}

function plantilla(titulo, marcado, config, script, contexto) {
  return '<!doctype html>\n<html lang="es">\n<head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<meta name="referrer" content="no-referrer">\n' +
    '<meta name="theme-color" content="#f2f5ff">\n' +
    '<title>' + escaparHtml(titulo) + ' | Close Learn</title><style>' + estilosVista() + '</style></head>\n<body>' +
    '<header class="marca-barra"><a href="/" class="marca-enlace">' +
    marca() + '<strong>Close <span>Learn</span></strong></a><span class="contexto">' + contexto + '</span></header>\n' +
    marcado +
    (script ? '<script type="application/json" id="config">' + jsonParaHtml(config) + '</script>\n' +
      '<script>(' + script.toString() + ')();</script>' : '') +
    '</body></html>';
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
      var semaforo = (panel.salud && panel.salud.semaforo) || '';
      porId('health').textContent = semaforo;
      var insignia = porId('health-badge');
      insignia.className = 'insignia' + (semaforo === 'verde' ? ' verde' : semaforo === 'amarillo' ? ' ambar' : semaforo === 'rojo' ? ' rojo' : '');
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
    var tituloPractica = modelo.modo === 'cierre' ? 'Cierre' : 'Práctica';
    return plantilla(tituloPractica, '' +
      '<main class="practica"><section class="hero encabezado">' +
      '<h1>' + tituloPractica + ' de clase</h1><p>Abre tu actividad con tu número de lista.</p>' + ilustracion() + '</section>' +
      '<div class="tarjeta"><p class="codigo-clase">Código de la clase <span class="code">' + html(modelo.codigo) + '</span></p>' +
      '<p id="messages" aria-live="polite" class="error"></p>' +
      '<form id="login"><h2>Entra a tu actividad</h2>' +
      '<label>Número de lista <input name="numero_lista" id="numero_lista" type="number" min="1" required></label>' +
      '<button>Ingresar</button></form>' +
      '<section id="exercise" hidden>' +
      '<p id="progress" class="progreso"></p><h2 id="item"></h2><div id="reading" class="lectura"></div><p id="question"></p>' +
      '<p id="hint" class="pista" aria-live="polite"></p><p id="solution" aria-live="polite"></p>' +
      '<form id="attempts">' +
      '<label>Respuesta <input id="respuesta" maxlength="120" required autocomplete="off"></label>' +
      '<label>Razón <select id="razon" required></select></label>' +
      '<button>Enviar respuesta</button>' +
      '<div id="help"><button type="button" id="otra_pista">Otra pista</button>' +
      '<button type="button" id="ver_solucion">Ver solución</button>' +
      '<button type="button" id="finalizar_sin_resolver">Terminar sin resolver</button></div>' +
      '</form><button type="button" id="change">Cambiar número de lista</button></section></div></main>',
      { base: baseURL, codigo: modelo.codigo }, clientePractica, 'Estudiantes');
  }

  if (vista === 'panel') {
    var sufijo = '?token=' + encodeURIComponent(modelo.token);
    var rutaClase = '/' + encodeURIComponent(modelo.clase_id);
    var explicacion = modelo.datos_insuficientes ? 'Datos insuficientes.' :
      [modelo.ce_id, modelo.paso_frecuente ? ('Paso ' + modelo.paso_frecuente) : null].filter(Boolean).join(' · ');
    var semaforoInicial = modelo.salud && modelo.salud.semaforo;
    var claseSalud = semaforoInicial === 'amarillo' ? ' ambar' :
      (semaforoInicial === 'verde' || semaforoInicial === 'rojo' ? ' ' + semaforoInicial : '');
    return plantilla('Panel docente', '' +
      '<main><div class="encabezado"><h1>Panel docente</h1>' +
      (modelo.datos_ficticios ? '<p><span class="insignia">Datos ficticios</span></p>' : '') + '</div>' +
      '<div class="panel-reticula"><section class="tarjeta metrica"><div><h2>Estudiantes con patrón</h2>' +
      '<strong id="pattern">' + html(modelo.con_patron) + '/' + html(modelo.practicaron) + '</strong></div>' +
      '<p id="ce">' + html(explicacion) + '</p>' + ilustracion() + '</section>' +
      '<div class="panel-lateral"><section class="tarjeta servicios"><h2>Estado de los servicios</h2>' +
      '<span class="insignia' + html(claseSalud) + '" id="health-badge"><strong id="health">' +
      html(semaforoInicial) + '</strong></span></section>' +
      '<section class="tarjeta recursos"><h2>Material de clase</h2>' +
      enlace(baseURL + '/papel' + rutaClase + sufijo + '&forma=A', 'Ver hoja A') +
      enlace(baseURL + '/papel' + rutaClase + sufijo + '&forma=B', 'Ver hoja B') +
      (modelo.actividad ? enlace(baseURL + '/revision/' + encodeURIComponent(modelo.actividad.actividad_id) + sufijo, 'Ver refuerzo') : '') +
      '</section></div></div><p id="panel-message" aria-live="polite" class="error problema"></p></main>',
      { url: baseURL + '/panel' + rutaClase, token: modelo.token }, clientePanel, 'Docentes');
  }

  if (vista === 'papel') {
    var items = modelo.items.map(function (item) {
      return '<section><h2>' + html(item.enunciado) + '</h2><ol>' +
        item.pasos.map(function (paso) {
          return '<li>' + html(paso.enunciado) + '<p>Respuesta y razón ____________________</p></li>';
        }).join('') + '</ol></section>';
    }).join('');
    return plantilla('Hoja de práctica ' + modelo.forma, '' +
      '<main class="hoja-impresa"><div class="encabezado"><h1>Hoja de práctica ' + html(modelo.forma) + '</h1></div>' +
      '<div class="tarjeta">' +
      '<button class="no-print" onclick="print()">Imprimir</button>' +
      (modelo.texto ? '<h2>' + html(modelo.texto.titulo) + '</h2>' +
        modelo.texto.parrafos.map(function (p) { return '<p>' + html(p) + '</p>'; }).join('') : '') +
      items + '</div></main>', null, null, 'Docentes');
  }

  if (vista === 'revision') {
    var insigniaOrigen = modelo.origen === 'ia' ? 'insignia' : 'insignia ambar';
    return plantilla('Revisión del refuerzo', '' +
      '<main class="revision"><div class="encabezado"><h1>Revisión del refuerzo</h1></div><article class="tarjeta">' +
      '<header class="cabecera-refuerzo"><p class="etiquetas"><span class="insignia">' + html(modelo.estado) + '</span> ' +
      '<span class="' + insigniaOrigen + '">' + html(modelo.origen) + '</span></p>' +
      '<h2>' + html(modelo.contenido.titulo) + '</h2><p>' + html(modelo.contenido.objetivo) + '</p>' +
      '<p class="detalles">' + html(modelo.contenido.minutos) + ' minutos · ' + html(modelo.contenido.materiales.join(', ')) + '</p>' +
      '<p class="fuente">Fuente: ' + html(modelo.fuente) + '</p></header>' +
      '<ol class="secuencia">' + modelo.contenido.pasos.map(function (p) { return '<li>' + html(p) + '</li>'; }).join('') + '</ol>' +
      '<p class="pregunta-cierre">' + html(modelo.contenido.pregunta_cierre) + '</p></article></main>', null, null, 'Docentes');
  }

  if (vista === 'proyeccion') {
    return plantilla('Cierre de la práctica', '' +
      '<main class="proyeccion"><section class="hero"><h1>Cierre de la práctica</h1>' +
      '<p><span class="code">' + html(modelo.codigo) + '</span></p>' +
      '<p>Cierra a las <time datetime="' + html(modelo.cierra_en) + '">' + html(modelo.cierra_en) + '</time>.</p>' +
      ilustracion() + '</section><section class="tarjeta"><h2>Abre la actividad</h2>' +
      qr(modelo.practica_url) + enlace(modelo.practica_url, modelo.practica_url) + '</section></main>',
      null, null, 'Estudiantes');
  }

  throw new Error('Vista desconocida: ' + vista);
}
