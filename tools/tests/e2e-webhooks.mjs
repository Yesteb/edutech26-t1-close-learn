// E2E de caja negra por los webhooks de PRODUCCIÓN de n8n (CONTRACTS §4, §8; SDD §8.3).
// Solo usa HTTP y los vectores públicos del contrato: no lee la BD ni las claves privadas del banco.
// Uso: node tools/tests/e2e-webhooks.mjs --base http://HOST:5678/webhook --usuario U --clave C [--caso todo|cierre18|pistas|ia]
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const opciones = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (i % 2 ? acc : [...acc, [v.replace(/^--/, ''), a[i + 1]]]), []));
const BASE = opciones.base ?? 'http://127.0.0.1:5678/webhook';
const BASIC = 'Basic ' + Buffer.from((opciones.usuario ?? 'demo') + ':' + (opciones.clave ?? 'demo')).toString('base64');
const CASO = opciones.caso ?? 'todo';

// Vectores canónicos de CONTRACTS §3 (respuesta correcta por paso y razón válida).
const RAZON = ['R-MULT', 'R-ESCALA', 'R-PARTES'];
const CORRECTA = {
  A1: ['6', '3/6,2/6', '5/6'], A2: ['4', '1/4,2/4', '3/4'], A3: ['6', '4/6,1/6', '5/6'],
  B1: ['6', '2/6,1/6', '1/2'], B2: ['10', '4/10,1/10', '1/2'], B3: ['10', '5/10,2/10', '7/10'],
  'A1-G': ['12', '4/12,3/12', '7/12'], 'A2-G': ['10', '2/10,3/10', '1/2'], 'A3-G': ['8', '6/8,1/8', '7/8'],
};

let fallos = 0;
let total = 0;
function verificar(nombre, obtenido, esperado) {
  total += 1;
  const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  const ok = canon(obtenido) === canon(esperado);
  if (!ok) fallos += 1;
  console.log((ok ? 'OK    ' : 'FALLA ') + nombre + (ok ? '' : ' · obtenido ' + JSON.stringify(obtenido) + ' · esperado ' + JSON.stringify(esperado)));
  return ok;
}

async function http(metodo, ruta, { cuerpo, token, basic, clave, accept = 'application/json', timeout = 15000 } = {}) {
  const headers = { accept };
  if (cuerpo !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = 'Bearer ' + token;
  if (basic) headers.authorization = BASIC;
  if (metodo === 'POST') headers['idempotency-key'] = clave ?? randomUUID();
  const inicio = performance.now();
  const r = await fetch(BASE + ruta, { method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), signal: AbortSignal.timeout(timeout) });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { /* HTML */ }
  return { status: r.status, json, texto, headers: r.headers, ms: performance.now() - inicio };
}

async function nuevaClase(extra = {}) {
  const r = await http('POST', '/clases', { basic: true, cuerpo: { grado: '8vo EGB', paralelo: 'B', area: 'Matemática',
    destreza_codigo: 'M.3.1.39', minutos_refuerzo: 8, materiales: ['papel'], n_estudiantes: 20, docente_codigo: 'DOC-02', ...extra } });
  if (r.status !== 201) throw new Error('POST /clases ' + r.status + ' ' + r.texto);
  return { ...r.json, token: new URL(r.json.panel_url).searchParams.get('token') };
}

class Alumno {
  static async entrar(codigo, lista) {
    const r = await http('POST', '/sesion', { cuerpo: { codigo, numero_lista: lista, origen: 'clase' } });
    if (r.status !== 200) throw new Error('POST /sesion ' + r.status + ' ' + r.texto);
    return Object.assign(new Alumno(), { sesion: r.json.sesion, estado: r.json.estado });
  }
  get paso() { return this.estado.actual?.paso; }
  get item() { return this.estado.actual?.item_id; }
  async accion(accion, respuesta, razon, clave) {
    const cuerpo = { paso_id: this.paso.paso_id, revision: this.estado.revision, accion };
    if (accion === 'responder') Object.assign(cuerpo, { respuesta, razon });
    const r = await http('POST', '/intento', { token: this.sesion, cuerpo, clave });
    if (r.status === 200) this.estado = r.json.estado;
    return r;
  }
  async bien() { const o = this.paso.orden - 1; return this.accion('responder', CORRECTA[this.item][o], RAZON[o]); }
  async item3(error, razon) { if (error) await this.accion('responder', error, razon); await this.bien(); await this.bien(); await this.bien(); }
}

async function base19(codigo) {
  for (let l = 1; l <= 20; l += 1) {
    if (l === 4) continue;
    const a = await Alumno.entrar(codigo, l);
    if (l <= 11) { await a.item3('2/5', 'R-SUMA'); await a.item3('2/6', 'R-SUMA'); } else { await a.item3(); await a.item3(); }
    await a.item3(l <= 13 ? '97' : null, 'R-MULT');
  }
}

const panel = async (c) => (await http('GET', '/panel/' + c.clase_id, { token: c.token })).json;
const E1 = { titulo: 'Dos tiras del mismo largo', objetivo: 'Reconocer partes del mismo tamaño.', materiales: ['papel'],
  pasos: ['Doblen tiras iguales en medios y tercios.', 'Pinten una mitad y un tercio.', 'Comparen dos quintos con una mitad en la recta.', 'Marquen sextos y cuenten las partes pintadas.'],
  minutos: 8, pregunta_cierre: '¿Cómo representarían un cuarto más una mitad?' };

async function casoCierre18() {
  console.log('\n== cierre18 por webhooks (§8.3)');
  const c = await nuevaClase();
  const sinToken = await http('GET', '/panel/' + c.clase_id);
  verificar('panel sin token -> 401 SIN_ACCESO', [sinToken.status, sinToken.json?.error?.codigo], [401, 'SIN_ACCESO']);
  const otra = await nuevaClase();
  const ajena = await http('GET', '/panel/' + otra.clase_id, { token: c.token });
  verificar('token de otra clase -> 403 FUERA_DE_ALCANCE', [ajena.status, ajena.json?.error?.codigo], [403, 'FUERA_DE_ALCANCE']);
  const cerrado = await http('POST', '/cierre/' + c.clase_id, { token: c.token, cuerpo: {} });
  verificar('W5 antes de aprobar -> 409 REQUIERE_APROBACION', [cerrado.status, cerrado.json?.error?.codigo], [409, 'REQUIERE_APROBACION']);

  await base19(c.codigo);
  let p = await panel(c);
  verificar('base19: 10/19 = 52,6 %', [p.practicaron, p.con_patron, p.porcentaje, p.ce_id, p.paso_frecuente], [19, 10, 52.6, 'CE-FR-01', 1]);
  const l4 = await Alumno.entrar(c.codigo, 4);
  await l4.item3(); await l4.item3(); await l4.item3();
  p = await panel(c);
  verificar('vigésima A sin patrón: 10/20 = 50,0 %', [p.practicaron, p.con_patron, p.porcentaje], [20, 10, 50]);
  verificar('ayuda por alumno y por nivel', p.ayuda, { sin_ayuda: 8, con_pistas: 12, con_solucion: 0, sin_resolver: 0, por_nivel: [32, 0, 0] });

  const k = randomUUID();
  const t0 = performance.now();
  const ref = await http('POST', '/refuerzo/' + c.clase_id, { token: c.token, cuerpo: { accion: 'proponer' }, clave: k, timeout: 65000 });
  verificar('W4 propone con IA (201, origen ia, borrador)', [ref.status, ref.json?.origen, ref.json?.estado], [201, 'ia', 'borrador']);
  verificar('W4 responde en < 60 s', performance.now() - t0 < 60000, true);
  const ref2 = await http('POST', '/refuerzo/' + c.clase_id, { token: c.token, cuerpo: { accion: 'proponer' }, clave: k, timeout: 65000 });
  verificar('reenvío de la misma petición devuelve el mismo borrador', ref2.json?.actividad_id, ref.json?.actividad_id);
  const rev = await http('GET', '/revision/' + ref.json.actividad_id, { token: c.token });
  verificar('revisión: actividad con fuente del catálogo y versión', [rev.status, rev.json?.fuente, rev.json?.version, rev.json?.contenido?.minutos], [200, 'Guía IES de fracciones', 1, 8]);
  const ap = await http('POST', '/aprobar/' + ref.json.actividad_id, { token: c.token, cuerpo: { version: 1, contenido: rev.json.contenido } });
  verificar('aprobación humana: 200, aprobada, sin editar', [ap.status, ap.json?.estado, ap.json?.editada, ap.json?.version], [200, 'aprobada', false, 2]);
  const ap2 = await http('POST', '/aprobar/' + ref.json.actividad_id, { token: c.token, cuerpo: { version: 1, contenido: rev.json.contenido } });
  verificar('doble clic de aprobación -> 409 REVISION_OBSOLETA', [ap2.status, ap2.json?.error?.codigo], [409, 'REVISION_OBSOLETA']);

  const kc = randomUUID();
  const ci = await http('POST', '/cierre/' + c.clase_id, { token: c.token, cuerpo: {}, clave: kc });
  const ci2 = await http('POST', '/cierre/' + c.clase_id, { token: c.token, cuerpo: {} });
  verificar('W5 abre B (201) y otra clave recupera (200, mismo vencimiento)',
    [ci.status, ci2.status, ci2.json?.cierra_en === ci.json?.cierra_en, ci.json?.codigo === ci2.json?.codigo], [201, 200, true, true]);
  const pr = await http('GET', '/proyeccion/' + c.clase_id, { token: c.token });
  verificar('proyección con código y enlace de práctica', [pr.status, pr.json?.codigo, pr.json?.practica_url], [200, ci.json.codigo, BASE + '/p/' + ci.json.codigo]);
  const codigoB = await http('GET', '/p/' + ci.json.codigo);
  verificar('GET /p de B: modo cierre abierto', codigoB.json, { codigo: ci.json.codigo, area: 'Matemática', modo: 'cierre', abierta: true });

  for (let l = 1; l <= 18; l += 1) {
    const a = await Alumno.entrar(ci.json.codigo, l);
    for (let i = 0; i < 8; i += 1) await a.bien();
    if (l <= 15) await a.accion('responder', '2/7', 'R-SUMA'); else await a.bien();
  }
  p = await panel(c);
  verificar('cierre18: 18 pares, 2 solo A, 22/54 -> 39/54, +31,5 pp', p.comparacion,
    { pares: 18, solo_a: 2, solo_b: 0, parciales: 0, antes: 22, despues: 39, total_a: 54, total_b: 54, delta_pp: 31.5 });
  verificar('panel con actividad aprobada y salud', [p.actividad?.estado, p.salud?.semaforo], ['aprobada', 'verde']);
  const b19 = await Alumno.entrar(ci.json.codigo, 19);
  const ayuda = await b19.accion('otra_pista');
  verificar('B rechaza ayudas -> 409 ACCION_NO_PERMITIDA', [ayuda.status, ayuda.json?.error?.codigo], [409, 'ACCION_NO_PERMITIDA']);
  const html = await http('GET', '/panel/' + c.clase_id + '?token=' + c.token, { accept: 'text/html' });
  verificar('panel HTML con CSP sandbox, no-store y no-referrer',
    [html.status, /text\/html/.test(html.headers.get('content-type')), /sandbox/.test(html.headers.get('content-security-policy') ?? ''),
      html.headers.get('cache-control'), html.headers.get('referrer-policy')], [200, true, true, 'no-store', 'no-referrer']);
  return c;
}

async function casoPistas() {
  console.log('\n== pistas, solución, gemelo e idempotencia');
  const c = await nuevaClase();
  const a = await Alumno.entrar(c.codigo, 1);
  const r1 = await a.accion('responder', '2/5', 'R-SUMA');
  verificar('contrato §8: 2/5 R-SUMA -> CE-FR-01 y pista 1', [r1.status, r1.json.correcta, r1.json.ce_id, r1.json.pista?.nivel, r1.json.estado.revision],
    [200, false, 'CE-FR-01', 1, 1]);
  const temprana = await a.accion('otra_pista');
  verificar('pista antes de 8 s -> 409 PISTA_TEMPRANA', [temprana.status, temprana.json?.error?.codigo], [409, 'PISTA_TEMPRANA']);
  await sleep(8100);
  verificar('a los 8 s, pista 2', (await a.accion('otra_pista')).json?.pista?.nivel, 2);
  await sleep(8100);
  verificar('a los 8 s, pista 3', (await a.accion('otra_pista')).json?.pista?.nivel, 3);
  await sleep(8100);
  const sol = await a.accion('ver_solucion');
  verificar('solución bajo petición y luego gemelo', [sol.status, typeof sol.json?.solucion, sol.json?.estado?.fase, sol.json?.estado?.actual?.item_id], [200, 'string', 'gemelo', 'A1-G']);
  await a.bien();
  verificar('el gemelo retoma el paso siguiente', a.paso?.paso_id, 'A1-P2');

  const k = randomUUID();
  const antes = a.estado;
  const x1 = await a.accion('responder', '3/6,2/6', 'R-ESCALA', k);
  a.estado = antes;
  const x2 = await a.accion('responder', '3/6,2/6', 'R-ESCALA', k);
  verificar('reenvío tras pérdida de respuesta: mismo JSON', x2.texto, x1.texto);
  a.estado = antes;
  const x3 = await a.accion('responder', '1/2,1/3', 'R-ESCALA', k);
  verificar('misma clave con otro cuerpo -> 409 CLAVE_REUTILIZADA', [x3.status, x3.json?.error?.codigo], [409, 'CLAVE_REUTILIZADA']);
  a.estado = antes;
  const x4 = await a.accion('responder', '3/6,2/6', 'R-ESCALA');
  verificar('otra pestaña con revisión vieja -> 409 REVISION_OBSOLETA', [x4.status, x4.json?.error?.codigo], [409, 'REVISION_OBSOLETA']);
  const est = await http('GET', '/estado', { token: a.sesion });
  verificar('GET /estado recupera el paso al recargar', est.json?.actual?.paso?.paso_id, 'A1-P3');
  const sinSesion = await http('GET', '/estado', { token: '0'.repeat(64) });
  verificar('sesión inválida -> 401', sinSesion.status, 401);
  const alumnoDocente = await http('GET', '/panel/' + c.clase_id, { token: a.sesion });
  verificar('la sesión del alumno no abre el panel -> 401', alumnoDocente.status, 401);

  const pre = await fetch(BASE + '/intento', { method: 'OPTIONS', headers: { origin: 'null', 'access-control-request-method': 'POST',
    'access-control-request-headers': 'authorization,content-type,idempotency-key' } });
  verificar('preflight desde el iframe con origen opaco', [pre.status < 300, pre.headers.get('access-control-allow-origin'),
    /idempotency-key/i.test(pre.headers.get('access-control-allow-headers') ?? '')], [true, 'null', true]);

  const hoja = { clase_id: c.clase_id, codigo: c.codigo, numero_lista: 20, respuestas: ['A1', 'A2', 'A3'].flatMap((i) =>
    CORRECTA[i].map((respuesta, o) => ({ paso_id: i + '-P' + (o + 1), respuesta, razon: RAZON[o] }))) };
  const malo = await http('POST', '/captura', { token: c.token, cuerpo: { ...hoja, respuestas: hoja.respuestas.slice(1) } });
  verificar('hoja incompleta -> 422 sin guardar nada', [malo.status, malo.json?.error?.codigo], [422, 'CAMPO_INVALIDO']);
  const cap = await http('POST', '/captura', { token: c.token, cuerpo: hoja });
  verificar('captura de papel recalificada en servidor', [cap.status, cap.json], [200, { guardados: 9, origen: 'papel' }]);
  const papel = await http('GET', '/papel/' + c.clase_id + '?forma=A', { token: c.token });
  verificar('hoja imprimible sin claves', [papel.status, papel.json?.items?.length, /respuesta_esperada|tolerancia|solucion/.test(papel.texto)], [200, 3, false]);

  // T-13: 30 intentos simultáneos de 30 sesiones distintas.
  const c30 = await nuevaClase({ n_estudiantes: 30 });
  const alumnos = await Promise.all(Array.from({ length: 30 }, (_, i) => Alumno.entrar(c30.codigo, i + 1)));
  const tiempos = (await Promise.all(alumnos.map((x) => x.bien()))).map((r) => r.ms).sort((x, y) => x - y);
  const p95 = tiempos[Math.ceil(0.95 * tiempos.length) - 1];
  console.log('      30 intentos simultáneos: p50 ' + tiempos[14].toFixed(0) + ' ms · p95 ' + p95.toFixed(0) + ' ms');
  verificar('T-13: 30 intentos simultáneos, p95 < 1 s', p95 < 1000, true);
}

async function casoIa(escenario, esperado) {
  const c = await nuevaClase();
  await base19(c.codigo);
  const t0 = performance.now();
  const r = await http('POST', '/refuerzo/' + c.clase_id, { token: c.token, cuerpo: { accion: 'proponer' }, timeout: 65000 });
  const ms = performance.now() - t0;
  console.log('      ' + escenario + ': ' + (ms / 1000).toFixed(1) + ' s');
  verificar('W4 con Ollama «' + escenario + '» -> 201 ' + esperado + ' en < 60 s', [r.status, r.json?.origen, ms < 60000], [201, esperado, true]);
  return r;
}

try {
  const salud = await http('GET', '/salud');
  console.log('salud: ' + salud.status + ' ' + salud.texto);
  if (CASO === 'todo' || CASO === 'cierre18') await casoCierre18();
  if (CASO === 'todo' || CASO === 'pistas') await casoPistas();
  if (CASO.startsWith('ia:')) await casoIa(CASO.slice(3).split('=')[0], CASO.split('=')[1]);
} catch (error) {
  fallos += 1;
  console.error('ERROR ' + error.message);
}
console.log(`\n${total - fallos} de ${total} verificaciones correctas`);
process.exitCode = fallos ? 1 : 0;
