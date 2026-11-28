// ABI v1 — CONTRACTS.md §6. Declaraciones de función de primer nivel, sin import/export/
// require, sin I/O (ninguna llamada de red: esa responsabilidad es de SW-LLM, de B).
// construirP1(contexto,base) -> {system,user,schema}
// validarE1(data,contexto,base) -> {ok,errores:string[]}
function construirP1(contexto, base) {
  var system = 'Adapta la actividad de la docente. Conserva su idea y orden. ' +
    'Usa frases cortas, sin nombres. Devuelve solo JSON del esquema.';
  var materiales = (contexto.materiales || []).join(' y ');
  var user = 'Base: ' + base.nombre + ', ' + base.fuente + '. ' + base.pasos.join(' ') + ' ' +
    contexto.area + ' ' + contexto.destreza_codigo + ', ' + contexto.texto_destreza + '. ' +
    'En ' + contexto.n_patron + ' de ' + contexto.n_total + ' aparece ' + contexto.descripcion_ce +
    ', ejemplo del banco ' + contexto.ejemplo_error + '. Fallan en paso ' + contexto.paso + '. ' +
    'Hay ' + contexto.minutos + ' minutos y ' + materiales + '. Termina con una pregunta.';
  var schema = {
    type: 'object',
    additionalProperties: false,
    required: ['titulo', 'objetivo', 'materiales', 'pasos', 'minutos', 'pregunta_cierre'],
    properties: {
      titulo: { type: 'string', minLength: 1, maxLength: 60 },
      objetivo: { type: 'string', minLength: 1, maxLength: 160 },
      materiales: { type: 'array', maxItems: 5, items: { type: 'string' } },
      pasos: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', minLength: 1, maxLength: 160 } },
      minutos: { type: 'integer', minimum: 5, maximum: 20 },
      pregunta_cierre: { type: 'string', minLength: 1, maxLength: 120 },
    },
  };
  return { system: system, user: user, schema: schema };
}

function validarE1(data, contexto, base) {
  var errores = [];
  function esTexto(valor, min, max) {
    return typeof valor === 'string' && valor.length >= min && valor.length <= max;
  }

  if (!data || typeof data !== 'object') {
    return { ok: false, errores: ['JSON_INVALIDO: la respuesta no es un objeto.'] };
  }
  var claves = ['titulo', 'objetivo', 'materiales', 'pasos', 'minutos', 'pregunta_cierre'];
  var extra = Object.keys(data).filter(function (clave) { return claves.indexOf(clave) === -1; });
  if (extra.length) errores.push('CAMPO_INESPERADO: ' + extra.join(', '));
  claves.forEach(function (clave) {
    if (!Object.prototype.hasOwnProperty.call(data, clave)) errores.push('CAMPO_FALTANTE: ' + clave);
  });

  if (!esTexto(data.titulo, 1, 60)) errores.push('LONGITUD: titulo debe tener entre 1 y 60 caracteres.');
  if (!esTexto(data.objetivo, 1, 160)) errores.push('LONGITUD: objetivo debe tener entre 1 y 160 caracteres.');
  if (!esTexto(data.pregunta_cierre, 1, 120)) errores.push('LONGITUD: pregunta_cierre debe tener entre 1 y 120 caracteres.');
  if (esTexto(data.pregunta_cierre, 1, 120) && data.pregunta_cierre.indexOf('?') === -1) {
    errores.push('FORMATO: pregunta_cierre debe terminar con una pregunta.');
  }

  if (!Array.isArray(data.materiales) || data.materiales.length > 5 ||
      !data.materiales.every(function (m) { return typeof m === 'string'; })) {
    errores.push('FORMATO: materiales debe ser una lista de hasta 5 cadenas.');
  } else {
    var permitidos = contexto.materiales || [];
    var noPermitidos = data.materiales.filter(function (m) { return permitidos.indexOf(m) === -1; });
    if (noPermitidos.length) errores.push('MATERIAL_NO_AUTORIZADO: ' + noPermitidos.join(', '));
  }

  if (!Array.isArray(data.pasos) || !data.pasos.every(function (p) { return esTexto(p, 1, 160); })) {
    errores.push('FORMATO: pasos debe ser una lista de 1 a 5 cadenas de hasta 160 caracteres.');
  } else {
    if (data.pasos.length < 3 || data.pasos.length > 5) {
      errores.push('NUMERO_DE_PASOS: debe haber entre 3 y 5 pasos.');
    }
    var basePasos = (base && base.pasos) || [];
    if (Math.abs(data.pasos.length - basePasos.length) > 1) {
      errores.push('NUMERO_DE_PASOS: debe diferir en como máximo 1 paso respecto de la base (' + basePasos.length + ').');
    }
  }

  if (!Number.isInteger(data.minutos)) {
    errores.push('FORMATO: minutos debe ser un entero.');
  } else if (data.minutos < 5 || data.minutos > 20) {
    errores.push('RANGO: minutos debe estar entre 5 y 20.');
  } else if (contexto && typeof contexto.minutos === 'number' && data.minutos !== contexto.minutos) {
    errores.push('MINUTOS_EXACTOS: minutos debe ser exactamente ' + contexto.minutos + '.');
  }

  var textoCompleto = [data.titulo, data.objetivo, Array.isArray(data.pasos) ? data.pasos.join(' ') : '',
    data.pregunta_cierre].join(' ');
  if (/todas las anteriores/i.test(textoCompleto)) {
    errores.push('LENGUAJE: no se admite la opción genérica "todas las anteriores".');
  }
  // Heurística determinista y deliberadamente conservadora para nombres propios: dos palabras
  // capitalizadas consecutivas en cualquier posición (los textos del banco solo capitalizan la
  // primera palabra de cada frase, nunca dos seguidas). Falsos positivos quedan para revisión
  // humana (PLAN_JULIO.md: "Someter a revisión humana cualquier afirmación pedagógica").
  if (/[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+/.test(textoCompleto)) {
    errores.push('POSIBLE_NOMBRE: revisar manualmente dos palabras capitalizadas consecutivas.');
  }

  // Coherencia matemática: proxy verificable y determinista (no una prueba de corrección
  // matemática formal). Exige que la adaptación comparta vocabulario con la actividad base,
  // para detectar un cambio de tema o de operación que el esquema por sí solo no vería.
  function normalizar(texto) {
    return (texto || '')
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(function (palabra) { return palabra.length >= 4; });
  }
  var vocabularioBase = {};
  normalizar([(base && base.objetivo) || '', ((base && base.pasos) || []).join(' ')].join(' '))
    .forEach(function (palabra) { vocabularioBase[palabra] = true; });
  var vocabularioAdaptado = normalizar([data.objetivo || '', Array.isArray(data.pasos) ? data.pasos.join(' ') : ''].join(' '));
  var comparten = vocabularioAdaptado.some(function (palabra) { return vocabularioBase[palabra]; });
  if (Object.keys(vocabularioBase).length && !comparten) {
    errores.push('COHERENCIA_MATEMATICA: la adaptación no comparte vocabulario con la actividad base; revisar cambio de tema u operación.');
  }

  return { ok: errores.length === 0, errores: errores };
}
