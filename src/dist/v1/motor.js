// ABI v1 — CONTRACTS.md §3. Función pura de primer nivel, sin import/export/require,
// sin DOM ni dependencias externas. B inserta este texto tal cual en su nodo Code.
function calificar(paso, respuesta, razon) {
  var tolerancia = (paso && paso.tolerancia) || {};
  var razonesValidas = tolerancia.razones_validas || [];
  if (typeof respuesta !== 'string' || typeof razon !== 'string') {
    return { correcta: false, ce_id: null };
  }
  var entrada = respuesta.trim();
  var fraccion = /^\d+\/[1-9]\d*$/;
  var entero = /^\d+$/;
  var coincide = false;
  var tipo = tolerancia.tipo;
  if (tipo === 'entero') {
    if (entero.test(entrada)) {
      coincide = BigInt(entrada) === BigInt(paso.respuesta_esperada);
    } else if (fraccion.test(entrada)) {
      var partesEntero = entrada.split('/');
      coincide = BigInt(partesEntero[0]) === BigInt(paso.respuesta_esperada) * BigInt(partesEntero[1]);
    }
  } else if (tipo === 'par_ordenado') {
    var partesPar = entrada.split(',').map(function (parte) { return parte.trim(); });
    if (partesPar.length === 2 && partesPar.every(function (parte) { return fraccion.test(parte); })) {
      coincide = partesPar.join(',') === paso.respuesta_esperada;
    }
  } else if (tipo === 'fraccion_exacta') {
    coincide = fraccion.test(entrada) && entrada === paso.respuesta_esperada;
  } else if (tipo === 'fraccion_equivalente') {
    if (fraccion.test(entrada) && fraccion.test(paso.respuesta_esperada)) {
      var partesEntrada = entrada.split('/');
      var partesEsperada = paso.respuesta_esperada.split('/');
      coincide = BigInt(partesEntrada[0]) * BigInt(partesEsperada[1]) === BigInt(partesEntrada[1]) * BigInt(partesEsperada[0]);
    }
  } else if (tipo === 'opcion') {
    coincide = entrada === paso.respuesta_esperada;
  }
  // CONTRACTS.md §4: el acierto exige respuesta aceptada para su tipo y una razón en razones_validas.
  // En un paso sin discriminación de razones, razones_validas ya incluye todas las opciones mostradas.
  var correcta = Boolean(coincide) && razonesValidas.indexOf(razon) !== -1;
  var ceId = null;
  if (!correcta) {
    var reglas = tolerancia.reglas_ce || [];
    var especifica = null;
    var generica = null;
    for (var i = 0; i < reglas.length; i++) {
      var regla = reglas[i];
      if (regla.respuesta !== entrada) continue;
      if (regla.razon_id === razon) especifica = regla;
      else if (regla.razon_id === null && !generica) generica = regla;
    }
    // Una regla con razón específica tiene prioridad sobre una genérica (CONTRACTS.md §3).
    var aplicable = especifica || generica;
    if (aplicable) ceId = aplicable.ce_id;
  }
  return { correcta: correcta, ce_id: ceId };
}
