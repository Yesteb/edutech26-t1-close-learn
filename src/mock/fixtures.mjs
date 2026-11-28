import { cargarBanco } from '../banco/cargar.mjs';

const banco = cargarBanco();
const base = banco.catalogo('CAT-TIRAS');

// contenido base del catálogo, usado como actividad de refuerzo cuando el perfil no tiene IA sana.
export const baseContent = {
  titulo: 'Tiras y recta',
  objetivo: base.objetivo,
  materiales: [...base.materiales],
  pasos: [...base.pasos],
  minutos: base.minutos,
  pregunta_cierre: base.pregunta_cierre,
};

// E1 de ejemplo que CONTRACTS.md §6 atribuye a una inferencia de Ollama ya validada.
export const activityContent = {
  titulo: 'Dos tiras del mismo largo',
  objetivo: base.objetivo,
  materiales: [...base.materiales],
  pasos: [...base.pasos],
  minutos: base.minutos,
  pregunta_cierre: base.pregunta_cierre,
};

export const profiles = ['base19', 'cierre18', 'adaptado', 'parciales', 'pocos', 'ia_ok', 'sin_ia', 'sin_bd'];

const classLists = Array.from({ length: 20 }, (_, index) => index + 1);

// Vectores sintéticos de reenvío literal de CONTRACTS.md §§3 y 8 (no de producción).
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
