import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createMock } from '../mock/server.mjs';

const classId = '11111111-1111-4111-8111-111111111111';
const practiceId = '22222222-2222-4222-8222-222222222222';
const teacher = 'Bearer demo-docente';
const installation = 'Basic ZGVtbzpkZW1v';
const pupil = 'Bearer demo-alumno-04';
const panelPath = `/panel/${classId}`;
const clockStart = Date.parse('2026-11-28T14:00:00Z');
const responseA1 = {
  paso_id: 'A1-P1', revision: 0, accion: 'responder', respuesta: '2/5', razon: 'R-SUMA',
};
const firstStep = {
  item_id: 'A1',
  enunciado: '½ + ⅓',
  paso: {
    paso_id: 'A1-P1',
    orden: 1,
    enunciado: '¿En cuántas partes iguales conviene partir ambas fracciones?',
    razones: [
      { id: 'R-SUMA', texto: 'Sumé las partes de arriba y de abajo.' },
      { id: 'R-MULT', texto: 'Busqué un múltiplo común.' },
    ],
    opciones: [],
  },
  texto: null,
};
const defaults = {
  menos_items: false, mas_tiempo: false, voz: false, letra_grande: false, alto_contraste: false,
};
const firstHint = { nivel: 1, texto: 'Para sumar, ¿cómo deben ser las partes?', parrafo_ref: null };
const literalAttempt = {
  correcta: false,
  ce_id: 'CE-FR-01',
  pista: firstHint,
  solucion: null,
  estado: {
    revision: 1,
    modo: 'practica',
    actual: firstStep,
    fase: 'paso',
    items_asignados: 3,
    items_terminados: 0,
    sin_ayuda: 0,
    pista: firstHint,
    solucion_disponible_desde: null,
    vence_en: null,
    adaptaciones: defaults,
    insignias: [],
  },
};

async function harness(t, profile = 'base19') {
  let instant = clockStart;
  const { server, reset, timeoutNextWrite } = createMock({ profile, now: () => instant });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { auth, body, rawBody, key = randomUUID(), html = false, method } = {}) {
    const headers = { Accept: html ? 'text/html' : 'application/json' };
    if (auth) headers.Authorization = auth;
    const content = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
    if (content !== undefined) {
      headers['Content-Type'] = 'application/json';
      if (key) headers['Idempotency-Key'] = key;
    }
    const prefix = path.startsWith('/form/') ? '' : '/webhook';
    const response = await fetch(`${origin}${prefix}${path}`, {
      method: method ?? (content === undefined ? 'GET' : 'POST'),
      headers,
      body: content,
      signal: AbortSignal.timeout(5_000),
    });
    const isJson = response.headers.get('content-type')?.includes('application/json');
    return { response, body: isJson ? await response.json() : await response.text() };
  }

  return { request, origin, reset, timeoutNextWrite, advance(ms) { instant += ms; } };
}

function status(result, expected) {
  assert.equal(result.response.status, expected, JSON.stringify(result.body));
  return result.body;
}

function error(result, httpCode, code, retryable = false) {
  const problem = status(result, httpCode).error;
  assert.equal(problem.codigo, code);
  assert.equal(problem.reintentable, retryable);
  assert.equal(typeof problem.mensaje, 'string');
}

function enter(request, codigo = 'K7M3A', numero_lista = 4) {
  return request('/sesion', { body: { codigo, numero_lista, origen: 'clase' } });
}

function action(request, state, accion, rest = {}, auth = pupil) {
  return request('/intento', {
    auth,
    body: { paso_id: state.actual.paso.paso_id, revision: state.revision, accion, ...rest },
  });
}

test('A1 sirve las pantallas, limita los roles y conserva el estado entre solicitudes', async (t) => {
  const { request, origin } = await harness(t);
  error(await request('/form/asignar-practica'), 401, 'SIN_ACCESO');
  const form = await request('/form/asignar-practica', { auth: installation, html: true });
  assert.match(status(form, 200), /<form\b/i);
  assert.match(form.response.headers.get('content-type'), /text\/html/);
  const practice = await request('/p/K7M3A', { html: true });
  assert.match(status(practice, 200), /K7M3A/);
  const metadata = status(await request('/p/K7M3A'), 200);
  assert.deepEqual(metadata, { codigo: 'K7M3A', area: 'Matemática', modo: 'practica', abierta: true });
  error(await request('/p/ZZZZZ'), 404, 'NO_EXISTE');

  const panelPage = await request(`${panelPath}?token=demo-docente`, { html: true });
  assert.match(status(panelPage, 200), /<html\b/i);
  assert.equal(panelPage.response.headers.get('cache-control'), 'no-store');
  assert.equal(panelPage.response.headers.get('referrer-policy'), 'no-referrer');
  const preflight = await fetch(`${origin}/webhook/intento`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'null',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,idempotency-key',
    },
    signal: AbortSignal.timeout(5_000),
  });
  assert.ok(preflight.ok);
  assert.match(preflight.headers.get('access-control-allow-origin') ?? '', /^(null|\*)$/);
  const allowed = preflight.headers.get('access-control-allow-headers')?.toLowerCase() ?? '';
  for (const header of ['authorization', 'content-type', 'idempotency-key']) assert.ok(allowed.includes(header));
  const baseline = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual([baseline.con_patron, baseline.practicaron, baseline.porcentaje], [10, 19, 52.6]);
  assert.equal(baseline.datos_ficticios, true);
  const session = status(await enter(request), 200);
  assert.equal(session.sesion, 'demo-alumno-04');
  assert.equal(session.practica_id, practiceId);
  assert.equal(session.estado.revision, 0);
  assert.deepEqual(session.estado.actual, firstStep);
  error(await request(panelPath, { auth: pupil }), 403, 'FUERA_DE_ALCANCE');
  error(await request(`/cierre/${classId}`, { auth: pupil, body: {} }), 403, 'FUERA_DE_ALCANCE');

  const result = status(await request('/intento', { auth: pupil, body: responseA1 }), 200);
  assert.deepEqual(result, literalAttempt);
  const reloaded = status(await enter(request), 200);
  assert.deepEqual(reloaded.estado, result.estado);
  assert.deepEqual(status(await request('/estado', { auth: `Bearer ${reloaded.sesion}` }), 200), result.estado);
  assert.equal((await request('/estado', { auth: pupil })).response.headers.get('cache-control'), 'no-store');
  const panelReloaded = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual([panelReloaded.con_patron, panelReloaded.practicaron], [10, 20]);
  error(await request('/estado', { auth: teacher }), 403, 'FUERA_DE_ALCANCE');
});

test('reenvío confirmado precede a revisión obsoleta y evita doble registro', async (t) => {
  const { request, timeoutNextWrite } = await harness(t);
  await enter(request);
  const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const start = status(await request(`/intentos/${classId}`, { auth: teacher }), 200).intentos.length;
  timeoutNextWrite();
  error(await request('/intento', { auth: pupil, body: responseA1, key }), 504, 'PLAZO_AGOTADO', true);
  assert.equal(status(await request('/estado', { auth: pupil }), 200).revision, 0);
  const result = status(await request('/intento', { auth: pupil, body: responseA1, key }), 200);
  const reordered = { razon: 'R-SUMA', respuesta: '2/5', accion: 'responder', revision: 0, paso_id: 'A1-P1' };
  assert.deepEqual(status(await request('/intento', { auth: pupil, body: reordered, key }), 200), result);
  error(await request('/intento', { auth: pupil, body: { ...responseA1, respuesta: '2/6' }, key }),
    409, 'CLAVE_REUTILIZADA');
  error(await request('/intento', { auth: pupil, body: responseA1 }), 409, 'REVISION_OBSOLETA');
  const log = status(await request(`/intentos/${classId}`, { auth: teacher }), 200).intentos;
  assert.equal(log.length, start + 1);

  const current = status(await request('/estado', { auth: pupil }), 200);
  error(await action(request, current, 'responder', { respuesta: '6', razon: 'DESCONOCIDA' }),
    422, 'CAMPO_INVALIDO');
  error(await request('/intento', { auth: pupil, rawBody: '{' }), 400, 'JSON_INVALIDO');
  error(await request('/intento', { auth: pupil, body: responseA1, key: 'incorrecta' }), 422, 'CAMPO_INVALIDO');
  assert.deepEqual(status(await request('/estado', { auth: pupil }), 200), current);
});

test('las tres pistas dependen del reloj del servidor y el gemelo no recibe ayuda', async (t) => {
  const { request, advance } = await harness(t);
  await enter(request);
  const first = status(await request('/intento', { auth: pupil, body: responseA1 }), 200).estado;
  advance(7_999);
  error(await action(request, first, 'otra_pista'), 409, 'PISTA_TEMPRANA');
  assert.deepEqual(status(await enter(request), 200).estado, first);
  advance(1);
  const second = status(await action(request, first, 'otra_pista'), 200).estado;
  assert.equal(second.pista.nivel, 2);
  error(await action(request, second, 'otra_pista'), 409, 'PISTA_TEMPRANA');
  advance(8_000);
  const third = status(await action(request, second, 'otra_pista'), 200).estado;
  assert.equal(third.pista.nivel, 3);
  assert.equal(Date.parse(third.solucion_disponible_desde), clockStart + 24_000);
  error(await action(request, third, 'ver_solucion'), 409, 'PISTA_TEMPRANA');
  advance(8_000);
  error(await action(request, third, 'otra_pista'), 409, 'ACCION_NO_PERMITIDA');
  const answer = status(await action(request, third, 'ver_solucion'), 200);
  assert.ok(answer.solucion);
  assert.equal(answer.estado.fase, 'gemelo');
  assert.equal(answer.estado.pista, null);
  error(await action(request, answer.estado, 'otra_pista'), 409, 'ACCION_NO_PERMITIDA');
});

test('restaurar base19 separa los recorridos 10/20 y 11/20', async (t) => {
  const { request, reset } = await harness(t);
  let current = status(await enter(request), 200).estado;
  current = status(await action(request, current, 'responder', { respuesta: '6', razon: 'R-MULT' }), 200).estado;
  let panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual([panel.con_patron, panel.practicaron], [10, 20]);
  assert.equal(current.actual.paso.paso_id, 'A1-P2');

  reset('base19');
  current = status(await enter(request), 200).estado;
  assert.equal(current.revision, 0);
  current = status(await action(request, current, 'responder', { respuesta: '2/5', razon: 'R-SUMA' }), 200).estado;
  current = status(await action(request, current, 'responder', { respuesta: '2/5', razon: 'R-SUMA' }), 200).estado;
  panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual([panel.con_patron, panel.practicaron], [10, 20]);
  current = status(await action(request, current, 'finalizar_sin_resolver'), 200).estado;
  assert.equal(current.actual.paso.paso_id, 'A2-P1');
  const response = status(await action(request, current, 'responder', { respuesta: '2/6', razon: 'R-SUMA' }), 200);
  assert.equal(response.ce_id, 'CE-FR-01');
  panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual([panel.con_patron, panel.practicaron], [11, 20]);
});

test('cierre18 conserva el resultado contractual y el plazo original', async (t) => {
  const { request, advance } = await harness(t, 'cierre18');
  const panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.deepEqual(panel.comparacion, {
    pares: 18, solo_a: 2, solo_b: 0, parciales: 0,
    antes: 22, despues: 39, total_a: 54, total_b: 54, delta_pp: 31.5,
  });
  assert.deepEqual(panel.ayuda, {
    sin_ayuda: 8, con_pistas: 12, con_solucion: 0, sin_resolver: 0, por_nivel: [32, 0, 0],
  });
  assert.equal(panel.actividad.estado, 'aprobada');
  const first = status(await request(`/cierre/${classId}`, { auth: teacher, body: {} }), 200);
  advance(1_000);
  assert.deepEqual(status(await request(`/cierre/${classId}`, { auth: teacher, body: {} }), 200), first);

  const practice = status(await enter(request, 'K7M3B', 19), 200);
  const auth = `Bearer ${practice.sesion}`;
  assert.equal(practice.estado.vence_en, first.cierra_en);
  error(await action(request, practice.estado, 'otra_pista', {}, auth), 409, 'ACCION_NO_PERMITIDA');
  const attempt = status(await action(request, practice.estado, 'responder', { respuesta: '2/9', razon: 'R-SUMA' }, auth), 200);
  assert.equal(attempt.correcta, false);
  assert.equal(attempt.pista, null);
  assert.equal(attempt.estado.actual.paso.paso_id, 'B1-P2');
  advance(Date.parse(first.cierra_en) - clockStart);
  error(await action(request, attempt.estado, 'responder', { respuesta: '2/6,1/6', razon: 'R-ESCALA' }, auth),
    410, 'PRACTICA_CERRADA');
});

test('el cierre usa el acierto final de cada ítem aunque falle un paso anterior', async (t) => {
  const { request } = await harness(t, 'cierre18');
  const entry = status(await enter(request, 'K7M3B', 19), 200);
  const auth = `Bearer ${entry.sesion}`;
  let current = entry.estado;
  for (const [respuesta, razon] of [
    ['2/9', 'R-SUMA'], ['2/6,1/6', 'R-ESCALA'], ['1/2', 'R-PARTES'],
    ['10', 'R-MULT'], ['4/10,1/10', 'R-ESCALA'], ['1/2', 'R-PARTES'],
    ['10', 'R-MULT'], ['5/10,2/10', 'R-ESCALA'], ['7/10', 'R-PARTES'],
  ]) {
    current = status(await action(request, current, 'responder', { respuesta, razon }, auth), 200).estado;
  }
  assert.equal(current.fase, 'fin');
  const panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.equal(panel.comparacion.pares, 19);
  assert.equal(panel.comparacion.despues, 42);
});

test('la plantilla requiere aprobación y recupera un cierre sin extender su reloj', async (t) => {
  const { request, origin } = await harness(t, 'sin_ia');
  assert.deepEqual(status(await request('/salud'), 200), {
    n8n: 'ok', postgres: 'ok', ollama: 'caido', semaforo: 'amarillo',
  });
  error(await request(`/cierre/${classId}`, { auth: teacher, body: {} }), 409, 'REQUIERE_APROBACION');
  const draft = status(await request(`/refuerzo/${classId}`, { auth: teacher, body: { accion: 'proponer' } }), 201);
  assert.equal(draft.origen, 'plantilla');
  assert.equal(draft.estado, 'borrador');
  assert.equal(new URL(draft.revision_url).origin, origin);
  const review = status(await request(`/revision/${draft.actividad_id}`, { auth: teacher }), 200);
  assert.equal(review.fuente, 'Guía IES de fracciones');
  const approval = { version: review.version, contenido: { ...review.contenido, titulo: 'Dos tiras para sumar' } };
  const approved = status(await request(`/aprobar/${draft.actividad_id}`, { auth: teacher, body: approval }), 200);
  assert.equal(approved.estado, 'aprobada');
  assert.equal(approved.editada, true);
  assert.equal(approved.origen, 'plantilla');
  error(await request(`/aprobar/${draft.actividad_id}`, { auth: teacher, body: approval }), 409, 'REVISION_OBSOLETA');
  const close = status(await request(`/cierre/${classId}`, { auth: teacher, body: {} }), 201);
  assert.equal(Date.parse(close.cierra_en), clockStart + 600_000);
  const projection = status(await request(`/proyeccion/${classId}`, { auth: teacher }), 200);
  assert.deepEqual(projection, { codigo: 'K7M3B', practica_url: `${origin}/webhook/p/K7M3B`, cierra_en: close.cierra_en });
});

test('pocos y sin_bd reportan los fallos del perfil sin afirmar una escritura', async (t) => {
  const { request, reset } = await harness(t, 'pocos');
  const panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.equal(panel.practicaron, 9);
  assert.equal(panel.datos_insuficientes, true);
  error(await request(`/refuerzo/${classId}`, { auth: teacher, body: { accion: 'proponer' } }),
    409, 'DATOS_INSUFICIENTES');
  reset('sin_bd');
  const health = status(await request('/salud'), 503);
  assert.equal(health.postgres, 'caido');
  assert.equal(health.semaforo, 'rojo');
  error(await enter(request), 503, 'PG_ERROR', true);
});

test('creación de clase, alcance de token, adaptación y captura transaccional', async (t) => {
  const { request, origin } = await harness(t);
  const key = randomUUID();
  const creation = {
    grado: '8vo EGB', paralelo: 'B', area: 'Matemática', destreza_codigo: 'M.3.1.39',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 20, docente_codigo: 'DOC-DEMO',
  };
  const created = status(await request('/clases', { auth: installation, body: creation, key }), 201);
  assert.deepEqual(status(await request('/clases', { auth: installation, body: creation, key }), 201), created);
  const panelUrl = new URL(created.panel_url);
  assert.equal(panelUrl.origin, origin);
  assert.equal(created.practica_url, `${origin}/webhook/p/${created.codigo}`);
  error(await request(`/panel/${created.clase_id}`, { auth: teacher }), 403, 'FUERA_DE_ALCANCE');
  const auth = `Bearer ${panelUrl.searchParams.get('token')}`;
  const adaptation = { ...defaults, numero_lista: 4, menos_items: true, mas_tiempo: true };
  const adaptationPath = `/adaptaciones/${created.clase_id}`;
  assert.deepEqual(status(await request(adaptationPath, { auth, body: adaptation }), 200), { guardado: true });
  const paper = status(await request(`/papel/${created.clase_id}?forma=A&numero_lista=4`, { auth }), 200);
  assert.equal(paper.items.length, 2);
  assert.deepEqual(paper.items[0].pasos[0], firstStep.paso);
  const answers = [
    ['A1-P1', '6', 'R-MULT'], ['A1-P2', '3/6,2/6', 'R-ESCALA'], ['A1-P3', '5/6', 'R-PARTES'],
    ['A2-P1', '4', 'R-MULT'], ['A2-P2', '1/4,2/4', 'R-ESCALA'], ['A2-P3', '3/4', 'R-PARTES'],
  ].map(([paso_id, respuesta, razon]) => ({ paso_id, respuesta, razon }));
  const sheet = { clase_id: created.clase_id, codigo: created.codigo, numero_lista: 4, respuestas: answers };
  const invalid = { ...sheet, respuestas: [...answers.slice(0, -1), { ...answers.at(-1), paso_id: 'A3-P3' }] };
  error(await request('/captura', { auth, body: invalid }), 422, 'CAMPO_INVALIDO');
  const attemptsPath = `/intentos/${created.clase_id}`;
  assert.deepEqual(status(await request(attemptsPath, { auth }), 200), { intentos: [] });
  const captureKey = randomUUID();
  const saved = status(await request('/captura', { auth, body: sheet, key: captureKey }), 200);
  assert.deepEqual(saved, { guardados: 6, origen: 'papel' });
  assert.deepEqual(status(await request('/captura', { auth, body: sheet, key: captureKey }), 200), saved);
  const attempts = status(await request(attemptsPath, { auth }), 200).intentos;
  assert.equal(attempts.length, 6);
  assert.ok(attempts.every((entry) => entry.correcta && entry.origen === 'papel'));
  const session = status(await enter(request, created.codigo), 200);
  assert.equal(session.estado.items_asignados, 2);
  assert.equal(session.estado.fase, 'fin');
  error(await request(adaptationPath, { auth, body: adaptation }), 409, 'ACCION_NO_PERMITIDA');
});

test('adaptado reduce los ítems asignados y expone las cinco adaptaciones en el estado', async (t) => {
  const { request } = await harness(t, 'adaptado');
  const session = status(await enter(request), 200);
  assert.equal(session.estado.items_asignados, 2);
  assert.equal(session.estado.actual.item_id, 'A1');
  assert.deepEqual(session.estado.adaptaciones, {
    menos_items: true, mas_tiempo: true, voz: true, letra_grande: true, alto_contraste: true,
  });
  const panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.equal(panel.adaptaciones_activas, 1);
});

test('parciales separa pares, solo_a y abandonos sin inflar el denominador', async (t) => {
  const { request } = await harness(t, 'parciales');
  const panel = status(await request(panelPath, { auth: teacher }), 200);
  assert.equal(panel.practicaron, 3);
  assert.deepEqual(panel.comparacion, {
    pares: 1, solo_a: 1, solo_b: 0, parciales: 2,
    antes: 0, despues: 3, total_a: 3, total_b: 3, delta_pp: 100,
  });
  assert.deepEqual(panel.ayuda, {
    sin_ayuda: 0, con_pistas: 2, con_solucion: 0, sin_resolver: 1, por_nivel: [7, 0, 0],
  });
});

test('ia_ok propone un borrador con origen ia cuando el modelo está sano', async (t) => {
  const { request } = await harness(t, 'ia_ok');
  assert.deepEqual(status(await request('/salud'), 200), {
    n8n: 'ok', postgres: 'ok', ollama: 'ok', semaforo: 'verde',
  });
  const draft = status(await request(`/refuerzo/${classId}`, { auth: teacher, body: { accion: 'proponer' } }), 201);
  assert.equal(draft.origen, 'ia');
  assert.equal(draft.estado, 'borrador');
  const review = status(await request(`/revision/${draft.actividad_id}`, { auth: teacher }), 200);
  assert.equal(review.origen, 'ia');
  assert.equal(review.contenido.titulo, 'Dos tiras del mismo largo');
});

test('la calificación provisional rechaza decimales, negativos, vacíos y denominador cero', async (t) => {
  const { request } = await harness(t);
  const current = status(await enter(request), 200).estado;
  for (const respuesta of ['', '2.5', '-1/2', '3/0']) {
    error(await action(request, current, 'responder', { respuesta, razon: 'R-SUMA' }), 422, 'CAMPO_INVALIDO');
  }
  assert.deepEqual(status(await request('/estado', { auth: pupil }), 200), current);
});
