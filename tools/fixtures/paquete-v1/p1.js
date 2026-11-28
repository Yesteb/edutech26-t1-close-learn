function esquemaE1() {
  return {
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
}

function construirP1(contexto, base) {
  const system = 'Adapta la actividad de la docente. Conserva su idea y orden. Usa frases cortas, sin nombres. Devuelve solo JSON del esquema.';
  const pasos = base.pasos.join(', ');
  const materiales = contexto.materiales.join(', ');
  const fuente = base.fuente.charAt(0).toLowerCase() + base.fuente.slice(1);
  const user = `Base: ${base.nombre}, ${fuente}. ${pasos}. ${contexto.area} ${contexto.destreza_codigo}, ${contexto.texto_destreza}. En ${contexto.n_patron} de ${contexto.n_total} aparece ${contexto.descripcion_ce}, ejemplo del banco ${contexto.ejemplo_error}. Fallan en paso ${contexto.paso}. Hay ${contexto.minutos} minutos y ${materiales}. Termina con una pregunta.`;
  return { system, user, schema: esquemaE1() };
}

function validarE1(data, contexto, base) {
  const { required, properties } = esquemaE1();
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, errores: ['El contenido debe ser un objeto.'] };
  }

  const errores = [];
  for (const campo of Object.keys(data)) {
    if (!required.includes(campo)) errores.push(`Campo no permitido: ${campo}.`);
  }
  for (const campo of ['titulo', 'objetivo', 'pregunta_cierre']) {
    if (!textoE1Valido(data[campo], properties[campo].maxLength)) errores.push(`Texto inválido: ${campo}.`);
  }
  if (!Array.isArray(data.pasos) || data.pasos.length < 3 || data.pasos.length > 5 ||
      Math.abs(data.pasos.length - base.pasos.length) > 1 || data.pasos.some((paso) => !textoE1Valido(paso, 160))) {
    errores.push('Los pasos no coinciden con el esquema o la actividad base.');
  }
  if (!Array.isArray(data.materiales) || data.materiales.length > 5 ||
      data.materiales.some((material) => !contexto.materiales.includes(material))) {
    errores.push('Materiales no autorizados.');
  }
  if (!Number.isInteger(data.minutos) || data.minutos < 5 || data.minutos > 20 || data.minutos !== contexto.minutos) {
    errores.push('Los minutos deben coincidir con el tiempo autorizado.');
  }
  return { ok: errores.length === 0, errores };
}

function textoE1Valido(valor, maximo) {
  return typeof valor === 'string' && valor.trim().length > 0 && valor.length <= maximo &&
    !/todas las anteriores/iu.test(valor);
}
