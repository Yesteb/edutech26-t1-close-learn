import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { arch, platform } from 'node:os';
import { test } from 'node:test';
import { createMock } from '../mock/server.mjs';

const installation = 'Basic ZGVtbzpkZW1v';
const docsJulio = fileURLToPath(new URL('../../docs/julio/', import.meta.url));

function commitActual() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'desconocido';
  }
}

function percentil(valores, p) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const indice = Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1);
  return ordenados[indice];
}

// T-13 (CONTRACTS.md §8, PLAN_JULIO A7): 30 intentos simultáneos contra el DOBLE de Julio.
// La medición contra Postgres real queda reservada para la integración (B); esta prueba
// mide el doble en memoria como línea base reproducible y guarda de regresión de latencia.
test('T-13: 30 intentos concurrentes, p95 < 1 s, sin duplicados en /intentos', async (t) => {
  const { server } = createMock({ profile: 'base19' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function json(path, { auth, body } = {}) {
    const headers = { Accept: 'application/json' };
    if (auth) headers.Authorization = auth;
    const content = body === undefined ? undefined : JSON.stringify(body);
    if (content !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = randomUUID(); }
    const res = await fetch(`${origin}/webhook${path}`, {
      method: content === undefined ? 'GET' : 'POST', headers, body: content, signal: AbortSignal.timeout(5_000),
    });
    return { status: res.status, body: await res.json() };
  }

  const n = 30;
  const clase = (await json('/clases', { auth: installation, body: {
    grado: '8vo EGB', paralelo: 'C', area: 'Matemática', destreza_codigo: 'M.3.1.39',
    minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: n, docente_codigo: 'DOC-CARGA',
  } })).body;

  const sesiones = await Promise.all(Array.from({ length: n }, (_, indice) =>
    json('/sesion', { body: { codigo: clase.codigo, numero_lista: indice + 1, origen: 'clase' } })));
  assert.ok(sesiones.every((s) => s.status === 200), 'todas las sesiones deben abrirse antes de medir /intento');

  const latencias = [];
  await Promise.all(sesiones.map(async (sesionResp) => {
    const estado = sesionResp.body.estado;
    const inicio = performance.now();
    const resultado = await json('/intento', {
      auth: `Bearer ${sesionResp.body.sesion}`,
      body: { paso_id: estado.actual.paso.paso_id, revision: estado.revision, accion: 'responder', respuesta: '6', razon: 'R-MULT' },
    });
    latencias.push(performance.now() - inicio);
    assert.equal(resultado.status, 200, JSON.stringify(resultado.body));
  }));

  const p95 = percentil(latencias, 95);
  const token = new URL(clase.panel_url).searchParams.get('token');
  const intentos = (await json(`/intentos/${clase.clase_id}`, { auth: `Bearer ${token}` })).body.intentos;
  // /intentos omite deliberadamente todo identificador de alumno (CONTRACTS.md §4), así que
  // "sin duplicados" se verifica por conteo exacto: 30 solicitudes -> 30 filas, ni más ni menos
  // (una colisión de idempotencia o un reenvío fantasma darían menos de 30).
  assert.equal(intentos.length, n, 'cada intento debe registrarse una sola vez, sin duplicados');

  mkdirSync(docsJulio, { recursive: true });
  appendFileSync(docsJulio + 'T-13.log.jsonl', JSON.stringify({
    ts: new Date().toISOString(), commit: commitActual(), reloj: 'real (sin inyectar)',
    dispositivo: `${platform()}/${arch()}/node-${process.version}`,
    n, p95_ms: Math.round(p95 * 100) / 100, max_ms: Math.round(Math.max(...latencias) * 100) / 100,
    perfil: 'mock de Julio en memoria (createMock, base19), sin Postgres — ensayo local, no E2E',
  }) + '\n', 'utf8');

  assert.ok(p95 < 1000, `p95 observado: ${p95.toFixed(1)} ms (objetivo < 1000 ms contra el doble)`);
});
