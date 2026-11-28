function fraccion(valor) {
  const partes = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(valor.trim());
  if (!partes || BigInt(partes[2]) === 0n) return null;
  return [BigInt(partes[1]), BigInt(partes[2])];
}

function mismaFraccion(a, b, permiteReducir) {
  const izquierda = fraccion(a);
  const derecha = fraccion(b);
  if (!izquierda || !derecha) return false;
  const [n, d] = izquierda;
  const [p, q] = derecha;
  return permiteReducir ? n * q === p * d : n === p && d === q;
}

function respuestaAceptada(tipo, entrada, esperada) {
  switch (tipo) {
    case 'entero':
      return /^[+-]?\d+$/.test(entrada) && BigInt(entrada) === BigInt(esperada);
    case 'par_ordenado': {
      const [a, b] = [entrada.split(','), esperada.split(',')];
      return a.length === 2 && a.every((valor, indice) => mismaFraccion(valor, b[indice], false));
    }
    case 'fraccion_exacta':
      return mismaFraccion(entrada, esperada, false);
    case 'fraccion_equivalente':
      return mismaFraccion(entrada, esperada, true);
    case 'opcion':
      return entrada === esperada;
    default:
      return false;
  }
}

function calificar(paso, respuesta, razon) {
  const entrada = typeof respuesta === 'string' ? respuesta.trim() : '';
  if (!paso.razones.some(({ id }) => id === razon)) return { correcta: false, ce_id: null };
  const { tipo, razones_validas, reglas_ce } = paso.tolerancia;
  if (razones_validas.includes(razon) && respuestaAceptada(tipo, entrada, paso.respuesta_esperada)) {
    return { correcta: true, ce_id: null };
  }
  const representacion = entrada.replace(/\s/g, '');
  const reglas = reglas_ce.filter((regla) => regla.respuesta.replace(/\s/g, '') === representacion);
  const regla = reglas.find(({ razon_id }) => razon_id === razon) ?? reglas.find(({ razon_id }) => razon_id === null);
  return { correcta: false, ce_id: regla?.ce_id ?? null };
}
