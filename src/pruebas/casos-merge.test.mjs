import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createMock } from '../mock/server.mjs';

const installation = 'Basic ZGVtbzpkZW1v';

// Caso obligatorio de merge "Ayuda y par completo" (PLAN_JULIO A7). El caso "Confirmación
// de intento perdida" ya está cubierto en src/pruebas/mock.test.mjs ("reenvío confirmado
// precede a revisión obsoleta y evita doble registro"); el de "Compatibilidad del paquete"
// está en src/pruebas/paquete.test.mjs. Aquí se verifican, una por una, las cláusulas de
// CONTRACTS.md §5.4 que ningún otro archivo ejercita todavía de forma aislada.
async function harness(t, profile = 'base19') {
  let instant = Date.parse('2026-11-28T14:00:00Z');
  const { server } = createMock({ profile, now: () => instant });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { auth, body } = {}) {
    const headers = { Accept: 'application/json' };
    if (auth) headers.Authorization = auth;
    const content = body === undefined ? undefined : JSON.stringify(body);
    if (content !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = randomUUID(); }
    const response = await fetch(`${origin}/webhook${path}`, {
      method: content === undefined ? 'GET' : 'POST', headers, body: content, signal: AbortSignal.timeout(5_000),
    });
    return { status: response.status, body: await response.json() };
  }
  return { request, advance(ms) { instant += ms; } };
}

function status(result, expected) {
  assert.equal(result.status, expected, JSON.stringify(result.body));
  return result.body;
}

function panelToken(clase) { return new URL(clase.panel_url).searchParams.get('token'); }

async function abrirCierre(request, auth, claseId) {
  const panel = status(await request(`/panel/${claseId}`, { auth }), 200);
  if (panel.actividad?.estado !== 'aprobada') {
    const draft = status(await request(`/refuerzo/${claseId}`, { auth, body: { accion: 'usar_base' } }), 201);
    const review = status(await request(`/revision/${draft.actividad_id}`, { auth }), 200);
    status(await request(`/aprobar/${draft.actividad_id}`, { auth, body: { version: review.version, contenido: review.contenido } }), 200);
  }
  return status(await request(`/cierre/${claseId}`, { auth, body: {} }), 201);
}

test('un ítem terminado "con pista" aporta cero a «antes», aunque P3 se acierte sin nueva pista', async (t) => {
  const { request, advance } = await harness(t);
  const clase = status(await request('/clases', { auth: installation, body: {
    grado: '8vo EGB', paralelo: 'D', area: 'Matemática', destreza_codigo: 'M.3.1.39',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 1, docente_codigo: 'DOC-MERGE',
  } }), 201);
  const auth = panelToken(clase) && `Bearer ${panelToken(clase)}`;
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const alumno = `Bearer ${sesion.sesion}`;
  async function responder(estado, respuesta, razon) {
    return status(await request('/intento', {
      auth: alumno, body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: 'responder', respuesta, razon },
    }), 200);
  }
  // A1-P1: falla primero (pista nivel 1), luego acierta. A1-P2/P3: acierta directo, sin pista nueva.
  let r = await responder(sesion.estado, '2/5', 'R-SUMA');
  assert.ok(r.pista, 'el primer error de A1 debe mostrar una pista');
  r = await responder(r.estado, '6', 'R-MULT');
  r = await responder(r.estado, '3/6,2/6', 'R-ESCALA');
  r = await responder(r.estado, '5/6', 'R-PARTES');
  assert.equal(r.estado.actual.item_id, 'A2', 'A1 debe quedar terminado (con pista) y avanzar a A2');
  // A2 y A3 limpios, sin ningún error.
  for (const [p1, p2, p3] of [[['4', 'R-MULT'], ['1/4,2/4', 'R-ESCALA'], ['3/4', 'R-PARTES']],
    [['6', 'R-MULT'], ['4/6,1/6', 'R-ESCALA'], ['5/6', 'R-PARTES']]]) {
    r = await responder(r.estado, ...p1);
    r = await responder(r.estado, ...p2);
    r = await responder(r.estado, ...p3);
  }
  assert.equal(r.estado.fase, 'fin');
  assert.equal(r.estado.sin_ayuda, 2, 'solo A2 y A3 cuentan como sin ayuda; A1 quedó con pista');

  const cierre = await abrirCierre(request, auth, clase.clase_id);
  const sesionB = status(await request('/sesion', { body: { codigo: cierre.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const alumnoB = `Bearer ${sesionB.sesion}`;
  async function responderB(estado, respuesta, razon) {
    return status(await request('/intento', {
      auth: alumnoB, body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: 'responder', respuesta, razon },
    }), 200);
  }
  let rb = sesionB.estado;
  for (const [p1, p2, p3] of [[['6', 'R-MULT'], ['2/6,1/6', 'R-ESCALA'], ['1/2', 'R-PARTES']],
    [['10', 'R-MULT'], ['4/10,1/10', 'R-ESCALA'], ['1/2', 'R-PARTES']],
    [['10', 'R-MULT'], ['5/10,2/10', 'R-ESCALA'], ['7/10', 'R-PARTES']]]) {
    rb = (await responderB(rb, ...p1)).estado;
    rb = (await responderB(rb, ...p2)).estado;
    rb = (await responderB(rb, ...p3)).estado;
  }
  assert.equal(rb.fase, 'fin');

  const panel = status(await request(`/panel/${clase.clase_id}`, { auth }), 200);
  assert.equal(panel.comparacion.pares, 1);
  assert.equal(panel.comparacion.total_a, 3);
  assert.equal(panel.comparacion.antes, 2, 'A1 (con pista) no debe sumar a "antes"; solo A2 y A3');
  assert.equal(panel.comparacion.despues, 3, 'en B los tres ítems finales correctos cuentan, sin importar ayuda (B no da ayuda)');
});

test('resolver el gemelo conserva "con_solucion" para el ítem original en el panel', async (t) => {
  const { request, advance } = await harness(t);
  const clase = status(await request('/clases', { auth: installation, body: {
    grado: '8vo EGB', paralelo: 'E', area: 'Matemática', destreza_codigo: 'M.3.1.39',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 1, docente_codigo: 'DOC-MERGE2',
  } }), 201);
  const auth = `Bearer ${panelToken(clase)}`;
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  const alumno = `Bearer ${sesion.sesion}`;
  async function accion(estado, accionNombre, extra = {}) {
    return status(await request('/intento', {
      auth: alumno, body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: accionNombre, ...extra },
    }), 200);
  }
  // Tres pistas seguidas en A1-P1 sin acertar nunca, luego ver_solucion y resolver el gemelo.
  let r = await accion(sesion.estado, 'responder', { respuesta: '2/5', razon: 'R-SUMA' });
  advance(8_000);
  r = await accion(r.estado, 'otra_pista');
  advance(8_000);
  r = await accion(r.estado, 'otra_pista');
  advance(8_000);
  r = await accion(r.estado, 'ver_solucion');
  assert.equal(r.estado.fase, 'gemelo');
  const gemeloId = r.estado.actual.item_id;
  assert.equal(gemeloId, 'A1-G', 'convención de ID de gemelo: "<original>-G" (confirmado contra tools/tests/db/escenarios.sql de Esteban)');
  assert.equal(r.estado.actual.paso.paso_id, 'A1-G-P1', 'el gemelo repite el paso exacto donde se agotaron las pistas, con otros números');
  // CONTRACTS.md §5.2: "Tras resolverlo se retoma el siguiente paso ORIGINAL" — el gemelo
  // reexamina solo ese paso, con su propio vector (A1-G-P1 pide '12'; CONTRACTS/fixture de
  // Esteban en tools/tests/e2e-webhooks.mjs), no reinicia el ítem completo.
  r = await accion(r.estado, 'responder', { respuesta: '12', razon: 'R-MULT' });
  assert.equal(r.correcta, true);
  assert.equal(r.estado.actual?.paso.paso_id, 'A1-P2', 'tras el gemelo se retoma A1-P2, el siguiente paso del ítem original');
  assert.equal(r.estado.fase, 'paso');
  // Completar A1 (P2/P3) sin ayuda para que el ítem quede cerrado "con solución".
  r = await accion(r.estado, 'responder', { respuesta: '3/6,2/6', razon: 'R-ESCALA' });
  r = await accion(r.estado, 'responder', { respuesta: '5/6', razon: 'R-PARTES' });
  assert.equal(r.estado.actual?.item_id, 'A2', 'A1 queda terminado y el ítem avanza a A2');
  const panelIntermedio = status(await request(`/panel/${clase.clase_id}`, { auth }), 200);
  assert.equal(panelIntermedio.ayuda.con_solucion, 1, 'el alumno ya debe figurar como con_solucion aunque no haya terminado toda la forma A');
});

test('con dos ítems asignados (menos_items) la contribución máxima al denominador del par es dos', async (t) => {
  const { request } = await harness(t);
  const clase = status(await request('/clases', { auth: installation, body: {
    grado: '8vo EGB', paralelo: 'F', area: 'Matemática', destreza_codigo: 'M.3.1.39',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 1, docente_codigo: 'DOC-MERGE3',
  } }), 201);
  const auth = `Bearer ${panelToken(clase)}`;
  status(await request(`/adaptaciones/${clase.clase_id}`, { auth, body: {
    numero_lista: 1, menos_items: true, mas_tiempo: false, voz: false, letra_grande: false, alto_contraste: false,
  } }), 200);
  const sesion = status(await request('/sesion', { body: { codigo: clase.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  assert.equal(sesion.estado.items_asignados, 2);
  const alumno = `Bearer ${sesion.sesion}`;
  async function responder(estado, respuesta, razon) {
    return status(await request('/intento', {
      auth: alumno, body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: 'responder', respuesta, razon },
    }), 200);
  }
  let r = sesion.estado;
  for (const [p1, p2, p3] of [[['6', 'R-MULT'], ['3/6,2/6', 'R-ESCALA'], ['5/6', 'R-PARTES']],
    [['4', 'R-MULT'], ['1/4,2/4', 'R-ESCALA'], ['3/4', 'R-PARTES']]]) {
    r = (await responder(r, ...p1)).estado;
    r = (await responder(r, ...p2)).estado;
    r = (await responder(r, ...p3)).estado;
  }
  assert.equal(r.fase, 'fin');

  const cierre = await abrirCierre(request, auth, clase.clase_id);
  const sesionB = status(await request('/sesion', { body: { codigo: cierre.codigo, numero_lista: 1, origen: 'clase' } }), 200);
  assert.equal(sesionB.estado.items_asignados, 2, 'la adaptación también limita B a dos ítems');
  const alumnoB = `Bearer ${sesionB.sesion}`;
  async function responderB(estado, respuesta, razon) {
    return status(await request('/intento', {
      auth: alumnoB, body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: 'responder', respuesta, razon },
    }), 200);
  }
  let rb = sesionB.estado;
  for (const [p1, p2, p3] of [[['6', 'R-MULT'], ['2/6,1/6', 'R-ESCALA'], ['1/2', 'R-PARTES']],
    [['10', 'R-MULT'], ['4/10,1/10', 'R-ESCALA'], ['1/2', 'R-PARTES']]]) {
    rb = (await responderB(rb, ...p1)).estado;
    rb = (await responderB(rb, ...p2)).estado;
    rb = (await responderB(rb, ...p3)).estado;
  }
  assert.equal(rb.fase, 'fin');

  const panel = status(await request(`/panel/${clase.clase_id}`, { auth }), 200);
  assert.equal(panel.comparacion.pares, 1);
  assert.equal(panel.comparacion.total_a, 2, 'el denominador de A para este par no debe superar sus dos ítems asignados');
  assert.equal(panel.comparacion.total_b, 2, 'el denominador de B para este par no debe superar sus dos ítems asignados');
});
