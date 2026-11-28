import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargarP1 } from '../ia/cargar.mjs';
import { cargarBanco } from '../banco/cargar.mjs';

const { construirP1, validarE1 } = cargarP1();
const banco = cargarBanco();
const base = banco.catalogo('CAT-TIRAS');
const destreza = banco.destrezas()[0];
const ceFr01 = banco.conceptos().find((c) => c.ce_id === 'CE-FR-01');

function contexto(extra = {}) {
  return {
    area: 'Matemática', destreza_codigo: destreza.codigo, texto_destreza: destreza.texto,
    ce_id: 'CE-FR-01', descripcion_ce: ceFr01.descripcion, ejemplo_error: '2/5',
    n_patron: 10, n_total: 20, paso: 1, minutos: base.minutos, materiales: [...base.materiales],
    ...extra,
  };
}

// E1 literal de CONTRACTS.md §6 (decodificado de message.content del ejemplo de Ollama).
const e1Contractual = {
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

test('construirP1 produce system/user/schema con el esquema exacto de CONTRACTS.md §6', () => {
  const { system, user, schema } = construirP1(contexto(), base);
  assert.equal(typeof system, 'string');
  assert.match(system, /JSON del esquema/);
  assert.match(user, /Base: Tiras y recta, Guía IES de fracciones/);
  assert.match(user, /8 minutos/);
  assert.match(user, /Termina con una pregunta/);
  // construirP1 corre en un vm aislado (realm distinto); se clona a estructuras del realm
  // principal antes de deepEqual, que verifica también el prototipo.
  assert.deepEqual([...schema.required], ['titulo', 'objetivo', 'materiales', 'pasos', 'minutos', 'pregunta_cierre']);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual({ ...schema.properties.pasos, items: { ...schema.properties.pasos.items } },
    { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', minLength: 1, maxLength: 160 } });
  assert.deepEqual({ ...schema.properties.minutos }, { type: 'integer', minimum: 5, maximum: 20 });
});

test('validarE1 acepta el E1 literal de CONTRACTS.md §6 contra la base y el contexto de la demo', () => {
  const resultado = validarE1(e1Contractual, contexto(), base);
  assert.deepEqual([...resultado.errores], []);
  assert.equal(resultado.ok, true);
});

test('validarE1 rechaza minutos que no coincidan exactamente con el contexto', () => {
  const resultado = validarE1({ ...e1Contractual, minutos: 10 }, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores.some((e) => e.startsWith('MINUTOS_EXACTOS')));
});

test('validarE1 rechaza materiales no autorizados', () => {
  const resultado = validarE1({ ...e1Contractual, materiales: ['papel', 'tijeras'] }, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores.some((e) => e.startsWith('MATERIAL_NO_AUTORIZADO')));
});

test('validarE1 rechaza un número de pasos fuera de [3,5] o que difiera en más de 1 de la base', () => {
  assert.equal(validarE1({ ...e1Contractual, pasos: ['uno', 'dos'] }, contexto(), base).ok, false);
  const seisPasos = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'];
  assert.equal(validarE1({ ...e1Contractual, pasos: seisPasos }, contexto(), base).ok, false);
  const basePasos2 = { ...base, pasos: ['a', 'b'] };
  // la base tiene 2 pasos; 4 pasos del E1 difieren en 2, más de la tolerancia ±1.
  const resultado = validarE1(e1Contractual, contexto(), basePasos2);
  assert.ok(resultado.errores.some((e) => e.startsWith('NUMERO_DE_PASOS')));
});

test('validarE1 rechaza "todas las anteriores"', () => {
  const resultado = validarE1({ ...e1Contractual, pregunta_cierre: '¿Todas las anteriores?' }, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores.some((e) => e.startsWith('LENGUAJE')));
});

test('validarE1 exige que pregunta_cierre termine en pregunta', () => {
  const resultado = validarE1({ ...e1Contractual, pregunta_cierre: 'Esto no es una pregunta.' }, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores.some((e) => e.startsWith('FORMATO: pregunta_cierre')));
});

test('validarE1 detecta coherencia matemática rota: vocabulario totalmente ajeno a la base', () => {
  const ajeno = {
    titulo: 'Multiplicación de enteros',
    objetivo: 'Calcular productos de números naturales grandes.',
    materiales: ['papel'],
    pasos: ['Escriban factores grandes.', 'Multipliquen con el algoritmo estándar.', 'Verifiquen el resultado final.'],
    minutos: 8,
    pregunta_cierre: '¿Cuánto es 123 por 45?',
  };
  const resultado = validarE1(ajeno, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores.some((e) => e.startsWith('COHERENCIA_MATEMATICA')));
});

test('validarE1 marca un posible nombre propio para revisión humana, sin reventar en falsos negativos obvios', () => {
  const conNombre = { ...e1Contractual, objetivo: 'Ayudar a Juan Pérez a reconocer partes del mismo tamaño.' };
  const resultado = validarE1(conNombre, contexto(), base);
  assert.ok(resultado.errores.some((e) => e.startsWith('POSIBLE_NOMBRE')));
});

test('validarE1 rechaza JSON inválido (null) sin lanzar', () => {
  const resultado = validarE1(null, contexto(), base);
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errores[0].startsWith('JSON_INVALIDO'));
});

test('validarE1 rechaza campos faltantes y campos inesperados', () => {
  const incompleto = validarE1({ titulo: 'x' }, contexto(), base);
  assert.equal(incompleto.ok, false);
  assert.ok(incompleto.errores.some((e) => e.startsWith('CAMPO_FALTANTE')));
  const extra = validarE1({ ...e1Contractual, extra_inesperado: 'x' }, contexto(), base);
  assert.equal(extra.ok, false);
  assert.ok(extra.errores.some((e) => e.startsWith('CAMPO_INESPERADO')));
});
