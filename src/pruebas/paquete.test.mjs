import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { test } from 'node:test';
import { archivosPaquete, build, verifyPackage } from '../tools/build.mjs';

const dir = fileURLToPath(new URL('../dist/v1/', import.meta.url));

function sha256(contenido) {
  return createHash('sha256').update(contenido, 'utf8').digest('hex');
}

function copiaTemporal() {
  const destino = mkdtempSync(join(tmpdir(), 'paquete-v1-'));
  cpSync(dir, destino, { recursive: true });
  return destino + '\\';
}

test('build() genera el paquete con los cuatro hashes SHA-256 reales, sin reserializar', () => {
  const { manifest } = build({ dir });
  assert.equal(manifest.version, 1);
  for (const nombre of archivosPaquete) {
    const emitido = readFileSync(dir + nombre, 'utf8');
    assert.equal(manifest.sha256[nombre], sha256(emitido), `${nombre}: el hash del manifiesto debe ser el del archivo emitido`);
    assert.match(manifest.sha256[nombre], /^[0-9a-f]{64}$/, `${nombre}: debe ser 64 hexadecimales`);
  }
  assert.equal(verifyPackage(dir).ok, true);
});

test('build() es reproducible: dos ejecuciones con las mismas fuentes producen los mismos cuatro hashes', () => {
  const primera = build({ dir });
  const segunda = build({ dir });
  assert.deepEqual({ ...primera.manifest.sha256 }, { ...segunda.manifest.sha256 });
});

test('caso obligatorio de merge — compatibilidad del paquete: un byte alterado en motor.js es rechazado', () => {
  build({ dir });
  const copia = copiaTemporal();
  const original = readFileSync(copia + 'motor.js', 'utf8');
  const alterado = original.slice(0, -1) + (original.at(-1) === '\n' ? ' ' : '\n');
  writeFileSync(copia + 'motor.js', alterado, 'utf8');
  const resultado = verifyPackage(copia);
  assert.equal(resultado.ok, false);
  assert.equal(resultado.error, 'HASH_NO_COINCIDE: motor.js');
  rmSync(copia, { recursive: true, force: true });
});

test('caso obligatorio de merge — compatibilidad del paquete: una versión de manifiesto distinta es rechazada', () => {
  build({ dir });
  const copia = copiaTemporal();
  const manifest = JSON.parse(readFileSync(copia + 'manifest.json', 'utf8'));
  writeFileSync(copia + 'manifest.json', JSON.stringify({ ...manifest, version: 2 }), 'utf8');
  const resultado = verifyPackage(copia);
  assert.equal(resultado.ok, false);
  assert.equal(resultado.error, 'VERSION_INVALIDA');
  rmSync(copia, { recursive: true, force: true });
});

test('el paquete original (sin alterar) sigue validando tras los dos intentos de manipulación', () => {
  assert.equal(verifyPackage(dir).ok, true);
});

function cargarAislado(ruta) {
  const codigo = readFileSync(ruta, 'utf8');
  const contexto = vm.createContext({});
  vm.runInContext(codigo, contexto, { filename: ruta });
  return contexto;
}

test('el paquete empaquetado expone las funciones exactas del ABI cargado en un ámbito aislado', () => {
  build({ dir });
  const motor = cargarAislado(dir + 'motor.js');
  assert.equal(typeof motor.calificar, 'function');
  assert.equal(motor.calificar.length, 3);

  const p1 = cargarAislado(dir + 'p1.js');
  assert.equal(typeof p1.construirP1, 'function');
  assert.equal(p1.construirP1.length, 2);
  assert.equal(typeof p1.validarE1, 'function');
  assert.equal(p1.validarE1.length, 3);

  const vistas = cargarAislado(dir + 'vistas.js');
  assert.equal(typeof vistas.render, 'function');
  assert.equal(vistas.render.length, 3);

  const bancoCrudo = JSON.parse(readFileSync(dir + 'banco.json', 'utf8'));
  for (const clave of ['destrezas', 'conceptos', 'textos', 'items', 'pasos', 'pistas', 'catalogo']) {
    assert.ok(Array.isArray(bancoCrudo[clave]), `banco.json debe tener el vector "${clave}"`);
  }
});

test('un fixture que solo pasa un import ESM no cumple esta ABI (guarda de cordura del propio empaquetador)', () => {
  const temporal = mkdtempSync(join(tmpdir(), 'abi-esm-'));
  const ruta = join(temporal, 'motor-esm.mjs');
  writeFileSync(ruta, "export function calificar(p,r,z){return {correcta:false,ce_id:null}}\n", 'utf8');
  // `export` es un error de sintaxis en un script clásico (no módulo): el mismo modo de
  // carga que usará B rechaza de plano un archivo que solo cumple la forma de un módulo ESM.
  assert.throws(() => cargarAislado(ruta), /SyntaxError|Unexpected token/);
  rmSync(temporal, { recursive: true, force: true });
});

test('render() del paquete produce las cinco vistas con los modelos públicos del contrato', () => {
  build({ dir });
  const vistas = cargarAislado(dir + 'vistas.js');
  const casos = [
    ['practica', { codigo: 'K7M3A', area: 'Matemática', modo: 'practica', abierta: true }],
    ['panel', { clase_id: randomUUID(), con_patron: 10, practicaron: 20, porcentaje: 50,
      ce_id: 'CE-FR-01', paso_frecuente: 1, datos_ficticios: true, datos_insuficientes: false,
      ayuda: { sin_ayuda: 8, con_pistas: 12, con_solucion: 0, sin_resolver: 0, por_nivel: [32, 0, 0] },
      adaptaciones_activas: 0,
      comparacion: { pares: 18, solo_a: 2, solo_b: 0, parciales: 0, antes: 22, despues: 39, total_a: 54, total_b: 54, delta_pp: 31.5 },
      actividad: null, salud: { n8n: 'ok', postgres: 'ok', ollama: 'ok', semaforo: 'verde' }, token: randomUUID() }],
    ['revision', { estado: 'aprobada', origen: 'ia', fuente: 'Guía IES de fracciones', editada: false, version: 2,
      contenido: { titulo: 'Dos tiras del mismo largo', objetivo: 'Reconocer partes del mismo tamaño.',
        materiales: ['papel'], minutos: 8, pasos: ['uno', 'dos', 'tres'], pregunta_cierre: '¿Cómo?' } }],
    ['proyeccion', { codigo: 'K7M3B', practica_url: 'http://127.0.0.1:15678/webhook/p/K7M3B', cierra_en: new Date().toISOString() }],
    ['papel', { forma: 'A', texto: { titulo: 'El huerto escolar', parrafos: ['Uno.', 'Dos.', 'Tres.'] },
      items: [{ item_id: 'LEC1', enunciado: 'El huerto escolar', pasos: [{ paso_id: 'LEC1-P1', orden: 1, enunciado: '¿?', razones: [], opciones: [] }] }] }],
  ];
  for (const [vista, modelo] of casos) {
    const html = vistas.render(vista, modelo, 'http://127.0.0.1:15678/webhook');
    assert.match(html, /^<!doctype html>/i, vista);
    assert.match(html, /<\/html>/i, vista);
  }
});
