// Los vectores canónicos y la distribución de intentos siguen CONTRACTS.md §§3 y 8.
const vectors = {
  A1: { enunciado: '½ + ⅓', respuestas: ['6', '3/6,2/6', '5/6'], errores: { '2/5': 'CE-FR-01', '2/3': 'CE-FR-02', '2/6': 'CE-FR-03' } },
  A2: { enunciado: '¼ + ½', respuestas: ['4', '1/4,2/4', '3/4'], errores: { '2/6': 'CE-FR-01' } },
  A3: { enunciado: '⅔ + ⅙', respuestas: ['6', '4/6,1/6', '5/6'], errores: { '3/9': 'CE-FR-01' } },
  B1: { enunciado: '⅓ + ⅙', respuestas: ['6', '2/6,1/6', '1/2'], errores: { '2/9': 'CE-FR-01' } },
  B2: { enunciado: '⅖ + 1/10', respuestas: ['10', '4/10,1/10', '1/2'], errores: { '3/15': 'CE-FR-01' } },
  B3: { enunciado: '½ + ⅕', respuestas: ['10', '5/10,2/10', '7/10'], errores: { '2/7': 'CE-FR-01' } },
};

const wrongReason = { id: 'R-SUMA', texto: 'Sumé las partes de arriba y de abajo.' };
const steps = [
  {
    enunciado: '¿En cuántas partes iguales conviene partir ambas fracciones?',
    reason: { id: 'R-MULT', texto: 'Busqué un múltiplo común.' },
    pistas: [
      'Para sumar, ¿cómo deben ser las partes?',
      'Busca un número en ambas tablas de multiplicar. ¿Cuál se repite primero?',
      'Con cuartos y tercios puedes usar doce partes. ¿Qué número sirve en este ejercicio?',
    ],
    explain: (respuesta) => `El menor múltiplo común de los denominadores es ${respuesta}.`,
  },
  {
    enunciado: 'Escribe las dos fracciones equivalentes con el mismo denominador, separadas por una coma.',
    reason: { id: 'R-ESCALA', texto: 'Multipliqué arriba y abajo por el mismo número.' },
    pistas: [
      'Para conservar el valor, ¿qué haces arriba si multiplicas abajo?',
      'En cada fracción divide el denominador común por el original. ¿Qué factor obtienes?',
      'Un cuarto son tres doceavos. ¿Cómo hallarías los doceavos de un tercio?',
    ],
    explain: (respuesta) => `Las fracciones equivalentes, en orden, son ${respuesta.replace(',', ' y ')}.`,
  },
  {
    enunciado: '¿Cuál es la suma de las dos fracciones?',
    reason: { id: 'R-PARTES', texto: 'Sumé partes del mismo tamaño.' },
    pistas: [
      'Si las partes son del mismo tamaño, ¿qué números cuentas para sumar?',
      'Cada denominador indica el tamaño de la parte. ¿Qué número indica cuántas hay?',
      'Un cuarto más dos cuartos son tres cuartos. ¿Cuántas partes juntas en tu suma?',
    ],
    explain: (respuesta) => `Suma los numeradores y conserva el denominador común. El resultado es ${respuesta}.`,
  },
];

function fixtureItem(itemId, vector, gemelo = false) {
  return {
    item_id: itemId,
    enunciado: vector.enunciado,
    pasos: steps.map((step, index) => ({
      paso_id: `${itemId}-P${index + 1}`,
      orden: index + 1,
      enunciado: step.enunciado,
      razones: [wrongReason, step.reason],
      opciones: [],
      esperada: vector.respuestas[index],
      razon: step.reason.id,
      ce: index === 1 || gemelo ? {} : vector.errores,
      pistas: gemelo ? [] : step.pistas,
      solucion: step.explain(vector.respuestas[index]),
    })),
  };
}

export const items = Object.fromEntries(Object.entries(vectors).map(([id, vector]) => [id, fixtureItem(id, vector)]));

// Cada gemelo del doble reutiliza un vector literal de denominador y resultado distintos.
for (const [original, related] of Object.entries({ A1: 'B2', A2: 'B3', A3: 'B2', B1: 'A2', B2: 'A1', B3: 'A2' })) {
  const id = `G-${original}`;
  items[id] = fixtureItem(id, vectors[related], true);
}

export const activityContent = {
  titulo: 'Dos tiras del mismo largo',
  objetivo: 'Reconocer partes del mismo tamaño.',
  materiales: ['papel'],
  pasos: [
    'Doblen tiras iguales en medios y tercios.',
    'Pinten una mitad y un tercio.',
    'Comparen dos quintos con una mitad en la recta.',
    'Marquen sextos y cuenten las partes pintadas.',
  ],
  minutos: 8,
  pregunta_cierre: '¿Cómo representarían un cuarto más una mitad?',
};

export const baseContent = { ...structuredClone(activityContent), titulo: 'Tiras y recta' };

export const profiles = ['base19', 'cierre18', 'adaptado', 'parciales', 'pocos', 'ia_ok', 'sin_ia', 'sin_bd'];

const classLists = Array.from({ length: 20 }, (_, index) => index + 1);

function firstStepErrors() {
  return [
    { item_id: 'A1', respuesta: '2/5', razon: 'R-SUMA' },
    { item_id: 'A2', respuesta: '2/6', razon: 'R-SUMA' },
  ];
}

function practiceSeed(numero) {
  const errors = numero !== 4 && numero <= 11 ? firstStepErrors() : [];
  if (numero !== 4 && numero <= 13) {
    errors.push({ item_id: 'A3', respuesta: '97', razon: 'R-MULT' });
  }
  return { numero, errors };
}

export function seedFor(profile) {
  if (!profiles.includes(profile)) throw new RangeError(`Fixture desconocido: ${profile}`);

  if (profile === 'cierre18') {
    const b = classLists.slice(0, 18).map((numero) => ({
      numero,
      errors: numero <= 15 ? [{ item_id: 'B3', orden: 3, respuesta: '2/7', razon: 'R-SUMA' }] : [],
    }));
    return { a: classLists.map(practiceSeed), b, opened: true };
  }

  const baseLists = classLists.filter((numero) => numero !== 4);
  if (profile === 'adaptado') {
    return {
      a: baseLists.map(practiceSeed),
      b: [],
      adaptations: [{
        numero: 4,
        menos_items: true,
        mas_tiempo: true,
        voz: true,
        letra_grande: true,
        alto_contraste: true,
      }],
    };
  }

  if (profile === 'parciales') {
    // Lista 1 forma el par, lista 2 abandona B y lista 3 abandona A.
    return {
      a: [practiceSeed(1), practiceSeed(2), { ...practiceSeed(3), complete: false }],
      b: [{ numero: 1, errors: [] }, { numero: 2, errors: [], complete: false }],
      opened: true,
    };
  }

  const lists = profile === 'pocos' ? baseLists.slice(0, 9) : baseLists;
  return { a: lists.map(practiceSeed), b: [] };
}
