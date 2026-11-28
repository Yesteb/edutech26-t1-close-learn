import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { verifyModel } from '../tools/verify-model.mjs';

const modelo = 'qwen3:4b-instruct-2507-q4_K_M';

async function falsoOllama(t, manejador) {
  const server = createServer(async (req, res) => {
    let cuerpo = '';
    for await (const trozo of req) cuerpo += trozo;
    manejador(req, res, cuerpo ? JSON.parse(cuerpo) : null);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('verify-model mide una llamada fría y caliente exitosas contra un Ollama sano', async (t) => {
  let llamadas = 0;
  const baseUrl = await falsoOllama(t, (req, res, cuerpo) => {
    if (req.url === '/api/tags') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ models: [{ name: modelo }] }));
      return;
    }
    llamadas++;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      model: modelo,
      message: { role: 'assistant', content: JSON.stringify({
        titulo: 'Dos tiras del mismo largo', objetivo: 'Reconocer partes del mismo tamaño.',
        materiales: ['papel'],
        pasos: ['Doblen tiras iguales en medios y tercios.', 'Pinten una mitad y un tercio.',
          'Comparen dos quintos con una mitad en la recta.', 'Marquen sextos y cuenten las partes pintadas.'],
        minutos: 8, pregunta_cierre: '¿Cómo representarían un cuarto más una mitad?',
      }) },
      done: true, eval_count: 120, eval_duration: 2_000_000_000,
    }));
  });
  const mensajes = [];
  const resultado = await verifyModel({ env: { OLLAMA_BASE_URL: baseUrl, OLLAMA_MODEL: modelo }, log: (m) => mensajes.push(m) });
  assert.equal(resultado.salud.ok, true);
  assert.equal(resultado.fria.ok, true);
  assert.equal(resultado.fria.validacion.ok, true);
  assert.equal(resultado.fria.tokensPorSegundo, 60);
  assert.equal(resultado.caliente.ok, true);
  assert.equal(llamadas, 2);
});

test('verify-model reporta JSON_INVALIDO cuando el contenido no se puede decodificar', async (t) => {
  const baseUrl = await falsoOllama(t, (req, res) => {
    if (req.url === '/api/tags') {
      res.end(JSON.stringify({ models: [{ name: modelo }] }));
      return;
    }
    res.end(JSON.stringify({ model: modelo, message: { role: 'assistant', content: '{' }, done: true }));
  });
  const resultado = await verifyModel({ env: { OLLAMA_BASE_URL: baseUrl, OLLAMA_MODEL: modelo }, log: () => {} });
  assert.equal(resultado.fria.ok, false);
  assert.equal(resultado.fria.error, 'JSON_INVALIDO');
});

test('verify-model reporta el modelo caído cuando /api/tags no lo lista', async (t) => {
  const baseUrl = await falsoOllama(t, (req, res) => {
    res.end(JSON.stringify({ models: [{ name: 'otro-modelo' }] }));
  });
  const resultado = await verifyModel({ env: { OLLAMA_BASE_URL: baseUrl, OLLAMA_MODEL: modelo }, log: () => {} });
  assert.equal(resultado.salud.ok, false);
  assert.equal(resultado.salud.motivo, 'MODELO_NO_LISTADO');
  assert.equal(resultado.fria, null, 'sin salud sana, no se llama a /api/chat');
});

test('verify-model reporta PC2_SIN_RED cuando la conexión se rechaza', async (t) => {
  const resultado = await verifyModel({ env: { OLLAMA_BASE_URL: 'http://127.0.0.1:1', OLLAMA_MODEL: modelo }, log: () => {} });
  assert.equal(resultado.salud.ok, false);
  assert.equal(resultado.salud.motivo, 'PC2_SIN_RED');
});

test('verify-model marca el validador como fallido cuando el modelo incumple el esquema sin romper la medición', async (t) => {
  const baseUrl = await falsoOllama(t, (req, res) => {
    if (req.url === '/api/tags') {
      res.end(JSON.stringify({ models: [{ name: modelo }] }));
      return;
    }
    res.end(JSON.stringify({
      model: modelo,
      message: { role: 'assistant', content: JSON.stringify({
        titulo: 'x', objetivo: 'y', materiales: ['tijeras'], pasos: ['a', 'b', 'c'], minutos: 99, pregunta_cierre: 'sin signo',
      }) },
      done: true, eval_count: 10, eval_duration: 1_000_000_000,
    }));
  });
  const resultado = await verifyModel({ env: { OLLAMA_BASE_URL: baseUrl, OLLAMA_MODEL: modelo }, log: () => {} });
  assert.equal(resultado.fria.ok, true, 'la llamada de red sí fue exitosa');
  assert.equal(resultado.fria.validacion.ok, false);
  assert.ok(resultado.fria.validacion.errores.length > 0);
});
