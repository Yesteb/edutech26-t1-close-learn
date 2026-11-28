import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargarMotor } from '../motor/cargar.mjs';

// calificar() corre en un ámbito vm aislado (realm distinto): su valor de retorno
// tiene el Object.prototype de ESE realm, así que lo clonamos a un literal propio
// antes de comparar con deepEqual (que sí verifica el prototipo).
const plano = (valor) => ({ ...valor });
import { cargarBanco, validarBanco } from '../banco/cargar.mjs';

const { calificar } = cargarMotor();
const banco = cargarBanco();

function paso(itemId, orden) {
  const encontrado = banco.pasosDe(itemId)[orden - 1];
  assert.ok(encontrado, `paso ${itemId}-P${orden} debe existir en el banco`);
  return encontrado;
}

test('calificar() es pura: no lanza, no muta su entrada, cero I/O', () => {
  const p = paso('A1', 1);
  const copia = JSON.stringify(p);
  calificar(p, '6', 'R-MULT');
  assert.equal(JSON.stringify(p), copia);
  assert.doesNotThrow(() => calificar(p, '', 'R-MULT'));
  assert.doesNotThrow(() => calificar(p, '3/0', 'R-MULT'));
  assert.doesNotThrow(() => calificar(null, '6', 'R-MULT'));
  assert.doesNotThrow(() => calificar(p, 42, 'R-MULT'));
});

test('tolerancia tipo entero: acepta entero y fracción equivalente directa en el primer paso', () => {
  const p = paso('A1', 1);
  assert.deepEqual(plano(calificar(p, '6', 'R-MULT')), { correcta: true, ce_id: null });
  assert.deepEqual(plano(calificar(p, '12/2', 'R-MULT')), { correcta: true, ce_id: null }, 'contraejemplo: fracción equivalente al entero esperado');
  assert.deepEqual(plano(calificar(p, '7', 'R-MULT')), { correcta: false, ce_id: null }, 'respuesta válida desconocida: false,null');
  assert.equal(calificar(p, '', 'R-MULT').correcta, false, 'entrada vacía nunca es correcta');
  assert.equal(calificar(p, '3/0', 'R-MULT').correcta, false, 'denominador cero no debe lanzar ni calificar correcto');
  assert.equal(calificar(p, '2.5', 'R-MULT').correcta, false, 'decimal no coincide con ningún patrón de tipo entero');
});

test('tolerancia tipo par_ordenado: exige la conversión literal, no solo el valor', () => {
  const p = paso('A1', 2);
  assert.deepEqual(plano(calificar(p, '3/6,2/6', 'R-ESCALA')), { correcta: true, ce_id: null });
  assert.equal(calificar(p, '6/12,4/12', 'R-ESCALA').correcta, false,
    'contraejemplo: par equivalente en valor pero no es la conversión exacta pedida');
});

test('tolerancia tipo fraccion_equivalente: acepta cualquier representación equivalente', () => {
  const p = paso('A1', 3);
  assert.deepEqual(plano(calificar(p, '5/6', 'R-PARTES')), { correcta: true, ce_id: null });
  assert.deepEqual(plano(calificar(p, '10/12', 'R-PARTES')), { correcta: true, ce_id: null }, 'contraejemplo de tolerancia: equivalente no reducida');
  assert.equal(calificar(p, '6/5', 'R-PARTES').correcta, false, 'numerador y denominador invertidos no son equivalentes');
});

test('paso intermedio sin discriminación de razones: toda opción mostrada es válida (CONTRACTS.md §4)', () => {
  const p = paso('A1', 2);
  assert.equal(calificar(p, '3/6,2/6', 'R-SUMA').correcta, true,
    'en un paso sin discriminación de razones, la respuesta correcta vale con cualquier razón mostrada');
});

test('colisión de CE: el mismo paso clasifica distractores distintos en CE distintos', () => {
  const p = paso('A1', 1);
  assert.equal(calificar(p, '2/5', 'R-SUMA').ce_id, 'CE-FR-01');
  assert.equal(calificar(p, '2/3', 'R-SUMA').ce_id, 'CE-FR-02');
  assert.equal(calificar(p, '2/6', 'R-SUMA').ce_id, 'CE-FR-03');
});

test('la representación original del distractor prevalece: el mismo literal clasifica distinto según el ítem', () => {
  const a1 = paso('A1', 1);
  const a2 = paso('A2', 1);
  assert.equal(calificar(a1, '2/6', 'R-SUMA').ce_id, 'CE-FR-03');
  assert.equal(calificar(a2, '2/6', 'R-SUMA').ce_id, 'CE-FR-01');
});

test('razón desconocida fuera de razones_validas nunca califica correcta, aunque la respuesta coincida', () => {
  const p = paso('A1', 1);
  assert.deepEqual(plano(calificar(p, '6', 'R-DESCONOCIDA')), { correcta: false, ce_id: null });
});

test('regla CE con razón específica tiene prioridad sobre una genérica (vector sintético)', () => {
  const sintetico = {
    paso_id: 'SINT-P1',
    respuesta_esperada: '9',
    tolerancia: {
      tipo: 'entero',
      razones_validas: ['R-A', 'R-B'],
      reglas_ce: [
        { respuesta: '8', razon_id: null, ce_id: 'CE-GENERICO' },
        { respuesta: '8', razon_id: 'R-B', ce_id: 'CE-ESPECIFICO' },
      ],
    },
    razones: [{ id: 'R-A', texto: 'genérica' }, { id: 'R-B', texto: 'específica' }],
  };
  assert.equal(calificar(sintetico, '8', 'R-A').ce_id, 'CE-GENERICO', 'sin regla específica, aplica la genérica');
  assert.equal(calificar(sintetico, '8', 'R-B').ce_id, 'CE-ESPECIFICO', 'con regla específica para esa razón, prevalece sobre la genérica');
});

test('tolerancia tipo opcion (vector sintético para lectura): exige coincidencia exacta de ID', () => {
  const sintetico = {
    paso_id: 'SINT-OPC',
    respuesta_esperada: 'OP-2',
    opciones: [{ id: 'OP-1', texto: 'uno' }, { id: 'OP-2', texto: 'dos' }],
    tolerancia: { tipo: 'opcion', razones_validas: ['R-X'], reglas_ce: [{ respuesta: 'OP-1', razon_id: null, ce_id: 'CE-OPC' }] },
    razones: [{ id: 'R-X', texto: 'razón' }],
  };
  assert.deepEqual(plano(calificar(sintetico, 'OP-2', 'R-X')), { correcta: true, ce_id: null });
  assert.deepEqual(plano(calificar(sintetico, 'OP-1', 'R-X')), { correcta: false, ce_id: 'CE-OPC' });
});

test('el loader del banco rechaza, en una sola transacción, referencias rotas, orden no consecutivo y pistas sin aprobar', () => {
  function roto(mutar) {
    const copia = JSON.parse(JSON.stringify(banco.banco));
    mutar(copia);
    return copia;
  }
  assert.throws(() => validarBanco(roto(b => { b.pistas[0].aprobada = false; })), /no está aprobada/);
  assert.throws(() => validarBanco(roto(b => { delete b.pistas[0].aprobada_por; })), /no está aprobada/);
  assert.throws(() => validarBanco(roto(b => { b.pasos[0].item_id = 'ITEM-INEXISTENTE'; })), /item_id inexistente/);
  assert.throws(() => validarBanco(roto(b => { b.pasos.find(p => p.paso_id === 'A1-P2').orden = 5; })), /orden no consecutivo/);
  assert.throws(() => validarBanco(roto(b => {
    b.pasos.find(p => p.paso_id === 'A1-P1').tolerancia.reglas_ce.push({ respuesta: 'x', razon_id: null, ce_id: 'CE-NO-EXISTE' });
  })), /CE inexistente/);
  assert.throws(() => validarBanco(roto(b => { b.items.find(i => i.item_id === 'G-A1').gemelo_de = 'A9'; })), /gemelo_de inexistente/);
  assert.doesNotThrow(() => validarBanco(banco.banco), 'el banco real embarcado debe seguir siendo válido');
});
