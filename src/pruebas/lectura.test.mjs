import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createMock } from '../mock/server.mjs';

const installation = 'Basic ZGVtbzpkZW1v';

async function harness(t, profile = 'base19') {
  let instant = Date.parse('2026-11-28T14:00:00Z');
  const { server } = createMock({ profile, now: () => instant });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { auth, body, key = randomUUID(), html = false } = {}) {
    const headers = { Accept: html ? 'text/html' : 'application/json' };
    if (auth) headers.Authorization = auth;
    const content = body === undefined ? undefined : JSON.stringify(body);
    if (content !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Idempotency-Key'] = key;
    }
    const prefix = path.startsWith('/form/') ? '' : '/webhook';
    const response = await fetch(`${origin}${prefix}${path}`, {
      method: content === undefined ? 'GET' : 'POST',
      headers, body: content, signal: AbortSignal.timeout(5_000),
    });
    const isJson = response.headers.get('content-type')?.includes('application/json');
    return { response, body: isJson ? await response.json() : await response.text() };
  }
  return { request, origin, advance(ms) { instant += ms; } };
}

function status(result, expected) {
  assert.equal(result.response.status, expected, JSON.stringify(result.body));
  return result.body;
}

async function crearClaseLengua(request, overrides = {}) {
  const creacion = {
    grado: '8vo EGB', paralelo: 'B', area: 'Lengua', destreza_codigo: 'LL.3.3.2',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 5, docente_codigo: 'DOC-DEMO',
    ...overrides,
  };
  return status(await request('/clases', { auth: installation, body: creacion }), 201);
}

function action(request, auth, state, accion, rest = {}) {
  return request('/intento', { auth, body: { paso_id: state.actual.paso.paso_id, revision: state.revision, accion, ...rest } });
}

test('una clase de Lengua asigna los dos ítems de lectura, no los de Matemática', async (t) => {
  const { request } = await harness(t);
  const clase = await crearClaseLengua(request);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  assert.equal(sesion.estado.items_asignados, 2);
  assert.equal(sesion.estado.actual.item_id, 'LEC1');
  assert.ok(sesion.estado.actual.texto, 'el paso de lectura debe incluir el texto público');
  assert.equal(sesion.estado.actual.texto.titulo, 'El huerto escolar');
  assert.equal(sesion.estado.actual.texto.parrafos.length, 3);
});

test('createAssignment rechaza una destreza de otra área (Matemática con destreza de Lengua)', async (t) => {
  const { request } = await harness(t);
  const creacion = {
    grado: '8vo EGB', paralelo: 'B', area: 'Matemática', destreza_codigo: 'LL.3.3.2',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 5, docente_codigo: 'DOC-DEMO',
  };
  const resultado = await request('/clases', { auth: installation, body: creacion });
  assert.equal(resultado.response.status, 422);
});

test('la clase de Matemática del demo sigue asignando solo A1/A2/A3, nunca lectura', async (t) => {
  const { request } = await harness(t);
  const sesion = status(await request('/sesion', { body: { codigo: 'K7M3A', numero_lista: 4, origen: 'clase' } }), 200);
  assert.equal(sesion.estado.actual.item_id, 'A1');
  assert.equal(sesion.estado.items_asignados, 3);
});

test('distractor de lectura clasifica CE-LEC-02 (conocimiento sin evidencia del texto)', async (t) => {
  const { request } = await harness(t);
  const clase = await crearClaseLengua(request);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const auth = `Bearer ${sesion.sesion}`;
  // Paso 1 (literal): responder correcto para avanzar al paso 2 (inferencial).
  let estado = status(await action(request, auth, sesion.estado, 'responder',
    { respuesta: 'OP-L1P1-A', razon: 'R-EVIDENCIA' }), 200).estado;
  assert.equal(estado.actual.paso.paso_id, 'LEC1-P2');
  const intento = status(await action(request, auth, estado, 'responder',
    { respuesta: 'OP-L1P2-B', razon: 'R-SABER' }), 200);
  assert.equal(intento.correcta, false);
  assert.equal(intento.ce_id, 'CE-LEC-02');
  assert.ok(intento.pista, 'un error en A debe mostrar pista');
});

test('la segunda pista de lectura resalta el párrafo pertinente y la tercera pregunta por una palabra de ese párrafo', async (t) => {
  const { request, advance } = await harness(t);
  const clase = await crearClaseLengua(request);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const auth = `Bearer ${sesion.sesion}`;
  let estado = status(await action(request, auth, sesion.estado, 'responder',
    { respuesta: 'OP-L1P1-B', razon: 'R-SABER' }), 200).estado;
  assert.equal(estado.pista.nivel, 1);
  assert.equal(estado.pista.parrafo_ref, null);
  advance(8_000);
  const segunda = status(await action(request, auth, estado, 'otra_pista'), 200).estado;
  assert.equal(segunda.pista.nivel, 2);
  // parrafo_ref es 1-based (CONTRACTS/BD de Esteban: CHECK parrafo_ref > 0); 1 = primer párrafo.
  assert.equal(segunda.pista.parrafo_ref, 1);
  assert.match(segunda.pista.texto, /párrafo/);
  advance(8_000);
  const tercera = status(await action(request, auth, segunda, 'otra_pista'), 200).estado;
  assert.equal(tercera.pista.nivel, 3);
  assert.equal(tercera.pista.parrafo_ref, 1);
  assert.match(tercera.pista.texto, /palabra/);
});

test('insignia por destreza: se otorga solo si TODOS los ítems de lectura se resuelven sin ayuda', async (t) => {
  const { request } = await harness(t);
  const clase = await crearClaseLengua(request);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const auth = `Bearer ${sesion.sesion}`;
  let estado = sesion.estado;
  const respuestasCorrectas = [
    ['OP-L1P1-A', 'R-EVIDENCIA'], ['OP-L1P2-A', 'R-EVIDENCIA'], ['OP-L1P3-A', 'R-EVIDENCIA'],
    ['OP-L2P1-A', 'R-EVIDENCIA'], ['OP-L2P2-A', 'R-EVIDENCIA'], ['OP-L2P3-A', 'R-EVIDENCIA'],
  ];
  for (const [respuesta, razon] of respuestasCorrectas) {
    estado = status(await action(request, auth, estado, 'responder', { respuesta, razon }), 200).estado;
  }
  assert.equal(estado.fase, 'fin');
  assert.ok(estado.insignias.includes('INSIGNIA-LL.3.3.2'), JSON.stringify(estado.insignias));
});

test('patrón 2 de 2 en lectura: el mismo CE en LEC1 y LEC2 activa con_patron en el panel', async (t) => {
  const { request } = await harness(t);
  const clase = await crearClaseLengua(request, { n_estudiantes: 10 });
  for (let numero = 1; numero <= 10; numero++) {
    const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: numero, origen: 'clase' } }), 200);
    const auth = `Bearer ${sesion.sesion}`;
    let estado = sesion.estado;
    const conPatron = numero <= 2;
    // Un error de "sin evidencia" (CE-LEC-02) no avanza el paso en A: hay que fallar primero
    // y luego responder bien para pasar al siguiente, igual que las semillas de Matemática.
    const pasos = [
      { id: 'LEC1-P1', correcta: ['OP-L1P1-A', 'R-EVIDENCIA'] },
      { id: 'LEC1-P2', correcta: ['OP-L1P2-A', 'R-EVIDENCIA'], error: conPatron ? ['OP-L1P2-B', 'R-SABER'] : null },
      { id: 'LEC1-P3', correcta: ['OP-L1P3-A', 'R-EVIDENCIA'] },
      { id: 'LEC2-P1', correcta: ['OP-L2P1-A', 'R-EVIDENCIA'] },
      { id: 'LEC2-P2', correcta: ['OP-L2P2-A', 'R-EVIDENCIA'], error: conPatron ? ['OP-L2P2-B', 'R-SABER'] : null },
      { id: 'LEC2-P3', correcta: ['OP-L2P3-A', 'R-EVIDENCIA'] },
    ];
    for (const paso of pasos) {
      if (paso.error) {
        const [respuesta, razon] = paso.error;
        estado = status(await action(request, auth, estado, 'responder', { respuesta, razon }), 200).estado;
      }
      const [respuesta, razon] = paso.correcta;
      estado = status(await action(request, auth, estado, 'responder', { respuesta, razon }), 200).estado;
    }
  }
  const token = new URL(clase.panel_url).searchParams.get('token');
  const panel = status(await request(`/panel/${clase.clase_id}`, { auth: `Bearer ${token}` }), 200);
  assert.equal(panel.datos_insuficientes, false);
  assert.equal(panel.con_patron, 2);
  assert.equal(panel.ce_id, 'CE-LEC-02');
});

test('sin ayuda nunca otorga insignia si algún paso usó pista', async (t) => {
  const { request } = await harness(t);
  const clase = await crearClaseLengua(request);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const auth = `Bearer ${sesion.sesion}`;
  // Falla el primer paso (pista), luego responde bien el resto.
  let estado = status(await action(request, auth, sesion.estado, 'responder',
    { respuesta: 'OP-L1P1-B', razon: 'R-SABER' }), 200).estado;
  estado = status(await action(request, auth, estado, 'responder', { respuesta: 'OP-L1P1-A', razon: 'R-EVIDENCIA' }), 200).estado;
  const respuestasCorrectas = [
    ['OP-L1P2-A', 'R-EVIDENCIA'], ['OP-L1P3-A', 'R-EVIDENCIA'],
    ['OP-L2P1-A', 'R-EVIDENCIA'], ['OP-L2P2-A', 'R-EVIDENCIA'], ['OP-L2P3-A', 'R-EVIDENCIA'],
  ];
  for (const [respuesta, razon] of respuestasCorrectas) {
    estado = status(await action(request, auth, estado, 'responder', { respuesta, razon }), 200).estado;
  }
  assert.equal(estado.fase, 'fin');
  assert.ok(!estado.insignias.includes('INSIGNIA-LL.3.3.2'), JSON.stringify(estado.insignias));
});
