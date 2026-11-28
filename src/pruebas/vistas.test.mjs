import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import vm from 'node:vm';
import { cargarVistas } from '../vistas/cargar.mjs';

const { render } = cargarVistas();
const codigoFuente = readFileSync(fileURLToPath(new URL('../vistas/vistas.js', import.meta.url)), 'utf8');

test('vistas.js no referencia módulos ni DOM en su ámbito de carga', () => {
  assert.doesNotMatch(codigoFuente, /\bimport\s/);
  assert.doesNotMatch(codigoFuente, /\bexport\s/);
  assert.doesNotMatch(codigoFuente, /\brequire\(/);
  // Las únicas apariciones de document/window/sessionStorage deben estar dentro de las
  // cadenas de cliente (clientePractica/clientePanel), nunca ejecutarse al cargar el archivo.
  const contexto = vm.createContext({});
  assert.doesNotThrow(() => vm.runInContext(codigoFuente, contexto, { filename: 'vistas.js' }),
    'cargar vistas.js en un ámbito sin document/window no debe lanzar');
  assert.equal(typeof contexto.render, 'function');
});

test('render() produce HTML autocontenido para las cinco vistas del ABI', () => {
  const casos = [
    ['practica', { codigo: 'K7M3A', area: 'Matemática', modo: 'practica', abierta: true }],
    ['panel', { clase_id: 'c1', con_patron: 1, practicaron: 2, datos_insuficientes: false,
      ce_id: null, paso_frecuente: null, datos_ficticios: true, salud: { semaforo: 'verde' }, actividad: null, token: 'tok' }],
    ['revision', { estado: 'borrador', origen: 'ia', fuente: 'Guía', contenido: {
      titulo: 'T', objetivo: 'O', minutos: 8, materiales: ['papel'], pasos: ['uno'], pregunta_cierre: '¿?' } }],
    ['proyeccion', { codigo: 'K7M3B', practica_url: 'http://x/p/K7M3B', cierra_en: '2026-01-01T00:00:00.000Z' }],
    ['papel', { forma: 'A', items: [{ item_id: 'A1', enunciado: '½+⅓', pasos: [{ paso_id: 'A1-P1', orden: 1, enunciado: '¿?', razones: [], opciones: [] }] }], texto: null }],
  ];
  for (const [vista, modelo] of casos) {
    const html = render(vista, modelo, 'http://127.0.0.1:15678/webhook');
    assert.match(html, /^<!doctype html>/i, `vista ${vista} debe devolver un documento autocontenido`);
    assert.match(html, /<\/html>/i);
  }
});

test('render() rechaza una vista desconocida', () => {
  assert.throws(() => render('inexistente', {}, 'http://x'), /Vista desconocida/);
});

test('el modelo de "panel" solo expone el token cuando se lo pasa explícitamente (vista autorizada)', () => {
  const sinToken = render('panel', { clase_id: 'c1', con_patron: 0, practicaron: 0, datos_insuficientes: true,
    ce_id: null, paso_frecuente: null, datos_ficticios: true, salud: { semaforo: 'verde' }, actividad: null }, 'http://x/webhook');
  assert.doesNotMatch(sinToken, /Bearer\s+undefined/);
});

test('el script de cliente embebido en "practica" y "panel" es JavaScript válido (análisis estático)', () => {
  for (const [vista, modelo] of [
    ['practica', { codigo: 'K7M3A', area: 'Matemática', modo: 'practica', abierta: true }],
    ['panel', { clase_id: 'c1', con_patron: 1, practicaron: 2, datos_insuficientes: false,
      ce_id: null, paso_frecuente: null, datos_ficticios: true, salud: { semaforo: 'verde' }, actividad: null, token: 'tok' }],
  ]) {
    const html = render(vista, modelo, 'http://127.0.0.1:15678/webhook');
    const match = /<script>\(([\s\S]+)\)\(\);<\/script>/.exec(html);
    assert.ok(match, `vista ${vista} debe embeber un script de cliente autoejecutable`);
    assert.doesNotThrow(() => new Function(match[1]), `el cuerpo del cliente de ${vista} debe ser JS sintácticamente válido`);
  }
});

test('T-12: el cliente de práctica resalta el párrafo referenciado por la pista (parrafo_ref 1-based)', () => {
  const html = render('practica', { codigo: 'K7M3A', area: 'Lengua', modo: 'practica', abierta: true },
    'http://127.0.0.1:15678/webhook');
  const match = /<script>\(([\s\S]+)\)\(\);<\/script>/.exec(html);
  const cuerpo = match[1];
  assert.match(cuerpo, /parrafo-resaltado/);
  assert.match(cuerpo, /resaltado === indice \+ 1/, 'parrafo_ref es 1-based: debe compararse contra índice+1, no el índice crudo');
  assert.doesNotMatch(cuerpo, /\.textContent = \(actual && actual\.texto\)/,
    'el texto ya no debe volcarse como un solo bloque de texto plano, debe permitir resaltar un párrafo');
});
