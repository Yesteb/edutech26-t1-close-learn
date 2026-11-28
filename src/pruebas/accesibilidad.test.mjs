import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { cargarBanco } from '../banco/cargar.mjs';

const banco = cargarBanco();
const vistasFuente = readFileSync(fileURLToPath(new URL('../vistas/vistas.js', import.meta.url)), 'utf8');

function contarPalabras(texto) {
  return texto.trim().split(/\s+/).filter(Boolean).length;
}

test('RNF-06/T-11: todos los enunciados de paso tienen 15 palabras o menos', () => {
  const largos = banco.banco.pasos.filter((paso) => contarPalabras(paso.enunciado) > 15);
  assert.deepEqual(largos.map((p) => p.paso_id), [], 'pasos con enunciado de más de 15 palabras');
});

test('RNF-06: el tamaño de letra base es de al menos 18px', () => {
  const match = /body\{font:(\d+)px/.exec(vistasFuente);
  assert.ok(match, 'debe declararse un tamaño de letra base en px');
  assert.ok(Number(match[1]) >= 18, `tamaño de letra base ${match[1]}px debe ser >= 18px`);
});

test('RNF-06: el viewport no desactiva el zoom (zoom normal)', () => {
  assert.doesNotMatch(vistasFuente, /user-scalable=no/);
  assert.doesNotMatch(vistasFuente, /maximum-scale=1(?!\d)/);
});

test('RNF-06/T-12: el cliente de práctica declara alto contraste, letra grande y síntesis de voz condicionadas por adaptaciones', () => {
  assert.match(vistasFuente, /data-alto-contraste/);
  assert.match(vistasFuente, /data-letra-grande/);
  assert.match(vistasFuente, /sintesisActiva\s*=\s*Boolean\(estado\.adaptaciones\.voz\)/);
  assert.match(vistasFuente, /speechSynthesis/);
  // La síntesis debe poder fallar silenciosamente (p. ej. sin voz local instalada o sin red)
  // sin romper la interfaz: debe estar envuelta en try/catch.
  assert.match(vistasFuente, /function hablar[\s\S]{0,400}catch/);
});

test('T-12: en las tres preguntas de cada ítem de lectura, la segunda y tercera pista resaltan un párrafo', () => {
  // Solo los ítems ORIGINALES de forma A reciben pista (CONTRACTS.md §5.1/§5.2): la forma B
  // nunca da ayuda y los gemelos "carecen de peso diagnóstico" (sin pistas tampoco).
  const idsOriginalesA = new Set(banco.banco.items
    .filter((i) => i.item_id.startsWith('LEC') && i.forma === 'A' && i.gemelo_de === null)
    .map((i) => i.item_id));
  const pasosLectura = banco.banco.pasos.filter((p) => idsOriginalesA.has(p.item_id));
  assert.ok(pasosLectura.length > 0, 'debe existir al menos un paso de lectura original de forma A');
  for (const paso of pasosLectura) {
    const pistas = banco.pistasDe(paso.paso_id);
    assert.equal(pistas.length, 3, `${paso.paso_id} debe tener 3 niveles de pista`);
    assert.equal(pistas[0].parrafo_ref, null, `${paso.paso_id}: la pista de nivel 1 no referencia párrafo`);
    assert.ok(Number.isInteger(pistas[1].parrafo_ref), `${paso.paso_id}: la pista de nivel 2 debe resaltar un párrafo`);
    assert.ok(Number.isInteger(pistas[2].parrafo_ref), `${paso.paso_id}: la pista de nivel 3 debe referenciar el mismo párrafo`);
    assert.match(pistas[2].texto, /palabra/i, `${paso.paso_id}: la pista de nivel 3 debe preguntar por una palabra`);
  }
});

test('las opciones curadas de lectura no repiten ID dentro del mismo paso y la esperada está entre las opciones', () => {
  for (const paso of banco.banco.pasos.filter((p) => p.tolerancia.tipo === 'opcion')) {
    const ids = paso.opciones.map((o) => o.id);
    assert.equal(new Set(ids).size, ids.length, `${paso.paso_id}: IDs de opciones duplicados`);
    assert.ok(ids.includes(paso.respuesta_esperada), `${paso.paso_id}: la respuesta esperada no está en sus opciones`);
  }
});
