// Genera las fuentes n8n/w1…w6 y n8n/sw-llm.json (n8n 2.25.7). Las fuentes llevan marcadores que
// `tools/track-b.mjs prepare|bootstrap` sustituye al ensamblar: código del paquete ABI v1, URL base de webhooks,
// origen de Ollama y modelo. Uso: node tools/generar-workflows.mjs
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export const ids = {
  w1: 'TrackBW1Asignar01', w2: 'TrackBW2Practica1', w3: 'TrackBW3Panel0001', w4: 'TrackBW4Refuerzo1',
  w5: 'TrackBW5Cierre001', w6: 'TrackBSaludW6001', sw: 'TrackBSwLlm00001',
};
const credPostgres = { postgres: { id: 'TrackBPostgres01', name: 'Track B · PostgreSQL' } };
const credBasic = { httpBasicAuth: { id: 'TrackBBasicAuth1', name: 'Track B · Instalación docente' } };
const uuid = (texto) => {
  const h = createHash('sha256').update('track-b:' + texto).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// Código común de los nodos Code. Los marcadores /*__PAQUETE_*__*/ y __WEBHOOK_BASE__ se ensamblan.
const COMUN = String.raw`
const BASE = __WEBHOOK_BASE__;
const INTERNO = __N8N_INTERNO__;
const JSON_T = 'application/json; charset=utf-8';
const HTML_T = 'text/html; charset=utf-8';
function json(status, cuerpo) { return { status, tipo: JSON_T, cuerpo: JSON.stringify(cuerpo) }; }
function fallo(status, codigo, mensaje, reintentable = false) { return json(status, { error: { codigo, mensaje, reintentable } }); }
function desdeApi(r, exito) {
  if (!r || typeof r !== 'object' || typeof r.status !== 'number') return fallo(503, 'PG_ERROR', 'Respuesta inválida de la base.', true);
  if (!r.ok) return json(r.status, r.cuerpo);
  return exito ? exito(r.cuerpo, r.status) : json(r.status, r.cuerpo);
}
// El sandbox del task runner de n8n no expone URL ni crypto: utilidades propias.
function uuidLocal() {
  const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  h[12] = '4'; h[16] = '89ab'[Math.floor(Math.random() * 4)];
  return h.slice(0, 8).join('') + '-' + h.slice(8, 12).join('') + '-' + h.slice(12, 16).join('') + '-' + h.slice(16, 20).join('') + '-' + h.slice(20).join('');
}
function aInterno(url) { return String(url).replace(/^https?:\/\/[^/]+/i, INTERNO); }
function nw(x) {
  if (!x || !x.params) return x;
  const params = {};
  for (const [k, v] of Object.entries(x.params)) params[k.replace(/__.*$/, '')] = v;
  return { ...x, params };
}
function cabecera(w, nombre) { return (w && w.headers && w.headers[nombre]) || null; }
function bearer(w) { const m = /^Bearer\s+(\S+)$/i.exec(cabecera(w, 'authorization') || ''); return m ? m[1] : null; }
function tokenDocente(w) { return bearer(w) || (w && w.query && typeof w.query.token === 'string' ? w.query.token : null); }
function quiereHtml(w) { return !/application\/json/i.test(cabecera(w, 'accept') || ''); }
function cuerpo(w) { return w && w.body !== undefined ? w.body : {}; }
function clave(w) { return cabecera(w, 'idempotency-key'); }
function api(op, rol, credencial, p) { return { api: { op, rol, credencial: credencial || null, p: p || {} } }; }
function errorHtml(r) {
  const e = (r && r.cuerpo && r.cuerpo.error) || { mensaje: 'Error.' };
  const t = String(e.mensaje).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return { status: r.status, tipo: HTML_T, cuerpo: '<!doctype html><html lang="es"><meta charset="utf-8"><p>' + t + '</p></html>' };
}
`;
const MOTOR = '/*__PAQUETE_MOTOR__*/';
const VISTAS = '/*__PAQUETE_VISTAS__*/';
const P1 = '/*__PAQUETE_P1__*/';

const API_SQL = 'SELECT app.api_web($1::jsonb) AS resultado';
// Fragmentos de expresión n8n para construir {op, rol, credencial, p} sin un nodo Code.
const X = {
  token: "((($json.headers.authorization || '').match(/^Bearer\\s+(\\S+)$/i) || [])[1] || ($json.query && $json.query.token) || null)",
  param: 'Object.values($json.params || {})[0]',
  clave: "($json.headers['idempotency-key'] || null)",
  cuerpo: '($json.body ?? {})',
};
const expr = (op, rol, credencial, p) => `={{ JSON.stringify({ op: '${op}', rol: '${rol}', credencial: ${credencial}, p: ${p} }) }}`;

class Flujo {
  constructor(id, name, { errorWorkflow = ids.w6 } = {}) {
    this.wf = { id, name, nodes: [], connections: {}, settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none',
      saveDataErrorExecution: 'none', saveManualExecutions: false, saveExecutionProgress: false, callerPolicy: 'workflowsFromSameOwner' } };
    if (errorWorkflow) this.wf.settings.errorWorkflow = errorWorkflow;
    this.y = 0;
  }
  nodo(name, type, typeVersion, parameters, extra = {}) {
    const col = extra.col ?? 0;
    delete extra.col;
    this.wf.nodes.push({ id: uuid(this.wf.id + '/' + name), name, type, typeVersion, position: [col * 260, this.y], parameters, ...extra });
    return name;
  }
  fila() { this.y += 200; }
  unir(desde, hacia, salida = 0) {
    const c = (this.wf.connections[desde] ??= { main: [] });
    while (c.main.length <= salida) c.main.push([]);
    c.main[salida].push({ node: hacia, type: 'main', index: 0 });
  }
  cadena(...nombres) { for (let i = 0; i < nombres.length - 1; i += 1) this.unir(nombres[i], nombres[i + 1]); }

  webhook(name, method, ruta, { auth = false, col = 0 } = {}) {
    // n8n 2.x resuelve las rutas dinámicas como /webhook/<webhookId>/<:param>: el primer segmento literal
    // de la ruta del contrato es el webhookId, así la URL pública queda idéntica a CONTRACTS §4.
    const dinamica = ruta.includes('/:');
    const [primero, ...resto] = ruta.split('/');
    const extra = { webhookId: dinamica ? primero : uuid('webhook/' + method + '/' + ruta), col };
    if (auth) extra.credentials = credBasic;
    return this.nodo(name, 'n8n-nodes-base.webhook', 2.1, {
      // n8n exige ruta única por método: el parámetro se sufija con el primer segmento (nw() lo normaliza).
      httpMethod: method, path: dinamica ? resto.map((x) => (x.startsWith(':') ? x + '__' + primero : x)).join('/') : ruta,
      responseMode: 'responseNode',
      ...(auth ? { authentication: 'basicAuth' } : {}), options: {},
    }, extra);
  }
  code(name, js, col) { return this.nodo(name, 'n8n-nodes-base.code', 2, { jsCode: js.trim() + '\n' }, { col }); }
  pg(name, col, { onError = 'continueErrorOutput', entrada = '={{ JSON.stringify($json.api) }}' } = {}) {
    return this.nodo(name, 'n8n-nodes-base.postgres', 2.6, {
      operation: 'executeQuery', query: API_SQL,
      options: { queryReplacement: entrada, connectionTimeout: 3 },
    }, { col, credentials: credPostgres, onError });
  }
  // Responde directamente el sobre {ok,status,cuerpo} de app.api_web, sin nodo Code.
  responderApi(name, col) {
    return this.nodo(name, 'n8n-nodes-base.respondToWebhook', 1.5, {
      respondWith: 'text', responseBody: '={{ JSON.stringify($json.resultado.cuerpo) }}',
      options: { responseCode: '={{ $json.resultado.status }}', responseHeaders: { entries: [
        { name: 'Content-Type', value: 'application/json; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' },
        { name: 'Referrer-Policy', value: 'no-referrer' }, { name: 'X-Content-Type-Options', value: 'nosniff' }] } },
    }, { col });
  }
  responder(name, col) {
    return this.nodo(name, 'n8n-nodes-base.respondToWebhook', 1.5, {
      respondWith: 'text', responseBody: '={{ $json.cuerpo }}',
      options: { responseCode: '={{ $json.status }}', responseHeaders: { entries: [
        { name: 'Content-Type', value: '={{ $json.tipo }}' }, { name: 'Cache-Control', value: 'no-store' },
        { name: 'Referrer-Policy', value: 'no-referrer' }, { name: 'X-Content-Type-Options', value: 'nosniff' }] } },
    }, { col });
  }
  si(name, expresion, col) {
    return this.nodo(name, 'n8n-nodes-base.if', 2.2, {
      conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{ id: uuid(name), leftValue: expresion, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and' }, options: {},
    }, { col });
  }
  // Ruta estándar: Webhook -> Postgres app.api_web (entrada por expresión) -> [Code salida] -> Respond; PG caído -> 503.
  ruta({ name, method, ruta, api, salida, auth = false, responder, responderApi, caido, extra = '' }) {
    const w = this.webhook(name, method, ruta, { auth });
    const q = this.pg(name + ' · SQL', 1, { entrada: api });
    this.unir(w, q);
    if (salida) {
      const s = this.code(name + ' · salida', COMUN + extra + `
const w = nw($('${name}').first().json);
const r = $json.resultado;
${salida}`, 2);
      this.cadena(q, s, responder);
    } else {
      this.unir(q, responderApi);
    }
    this.unir(q, caido, 1);
    this.fila();
    return { w, q };
  }
  caido(name = 'PG caído', col = 3) {
    return this.code(name, COMUN + `
return [{ json: fallo(503, 'PG_ERROR', 'La base de datos no está disponible.', true) }];`, col);
  }
  guardar(dir) { fs.writeFileSync(path.join(dir, this.file), JSON.stringify(this.wf, null, 2) + '\n'); }
}

// W1 · Registrar la clase y asignar la práctica -------------------------------------------------------
function w1() {
  const f = new Flujo(ids.w1, 'W1 · Asignar práctica');
  f.file = 'w1-asignar.json';
  const resp = f.responder('Responder', 4);
  const respApi = f.responderApi('Responder API', 4);
  const caido = f.caido();
  f.unir(caido, resp);  // 503 PG_ERROR con el mismo formato de error del contrato
  f.fila();
  f.ruta({ name: 'POST /clases', method: 'POST', ruta: 'clases', auth: true, responder: resp, caido,
    api: expr('crear_clase', 'instalacion', 'null', `{ ...${X.cuerpo}, clave: ${X.clave} }`),
    salida: `return [{ json: desdeApi(r, (c, status) => json(status, {
  clase_id: c.clase_id, practica_id: c.practica_id, codigo: c.codigo,
  panel_url: BASE + '/panel/' + c.clase_id + '?token=' + c.token, practica_url: BASE + '/p/' + c.codigo })) }];` });
  f.ruta({ name: 'POST /adaptaciones', method: 'POST', ruta: 'adaptaciones/:clase_id', responderApi: respApi, caido,
    api: expr('adaptar', 'docente', X.token, `{ ...${X.cuerpo}, clase_id: ${X.param}, clave: ${X.clave} }`) });

  // Formulario nativo (Form Trigger con Basic Auth de instalación) -> misma creación que POST /clases.
  const t = f.nodo('Formulario asignar práctica', 'n8n-nodes-base.formTrigger', 2.3, {
    authentication: 'basicAuth', formTitle: 'Asignar práctica',
    formDescription: 'Datos ficticios de demostración. No escribas nombres de estudiantes.',
    formFields: { values: [
      { fieldLabel: 'Grado', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['8vo EGB', '9no EGB', '10mo EGB'].map((option) => ({ option })) } },
      { fieldLabel: 'Paralelo', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['A', 'B'].map((option) => ({ option })) } },
      { fieldLabel: 'Área', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['Matemática', 'Lengua'].map((option) => ({ option })) } },
      { fieldLabel: 'Destreza', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['M.3.1.39', 'LL.3.3.2', 'LL.3.3.3'].map((option) => ({ option })) } },
      { fieldLabel: 'Minutos de refuerzo', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: ['8', '10', '15'].map((option) => ({ option })) } },
      { fieldLabel: 'Materiales (separados por coma)', fieldType: 'text', placeholder: 'papel' },
      { fieldLabel: 'Número de estudiantes', fieldType: 'number', requiredField: true },
      { fieldLabel: 'Docente', fieldType: 'text', requiredField: true, placeholder: 'DOC-02' },
    ] },
    responseMode: 'lastNode', options: { path: 'asignar-practica' },  // Form Trigger 2.x lee la ruta de options.path
  }, { webhookId: uuid('form/asignar-practica'), credentials: credBasic });
  const n = f.code('Formulario · normalizar', COMUN + `
const v = $json;
const lista = String(v['Materiales (separados por coma)'] || '').split(',').map((m) => m.trim()).filter(Boolean);
return [{ json: api('crear_clase', 'instalacion', null, {
  clave: uuidLocal(), grado: v['Grado'], paralelo: v['Paralelo'], area: v['Área'], destreza_codigo: v['Destreza'],
  minutos_refuerzo: Number(v['Minutos de refuerzo']), materiales: lista, n_estudiantes: Number(v['Número de estudiantes']),
  docente_codigo: String(v['Docente'] || '').trim(),
}) }];`, 1);
  const q = f.pg('Formulario · SQL', 2, { onError: 'continueRegularOutput' });
  const s = f.code('Formulario · enlaces', COMUN + `
const r = $json.resultado;
const e = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
if (!r || !r.ok) {
  const m = r && r.cuerpo && r.cuerpo.error ? r.cuerpo.error.mensaje : 'La base de datos no está disponible.';
  return [{ json: { html: '<p>No se pudo crear la clase: ' + e(m) + '</p>' } }];
}
const c = r.cuerpo;
const panel = BASE + '/panel/' + c.clase_id + '?token=' + c.token;
const practica = BASE + '/p/' + c.codigo;
return [{ json: { html: '<h2>Clase creada</h2><p>Código para estudiantes: <strong>' + e(c.codigo) + '</strong></p>'
  + '<p>Práctica: <a href="' + e(practica) + '">' + e(practica) + '</a></p>'
  + '<p>Panel docente (no lo compartas): <a href="' + e(panel) + '">abrir panel</a></p>' } }];`, 3);
  const fin = f.nodo('Formulario · fin', 'n8n-nodes-base.form', 2.5, {
    operation: 'completion', respondWith: 'showText', responseText: '={{ $json.html }}', options: {},
  }, { col: 4, webhookId: uuid('form/asignar-practica/fin') });
  f.cadena(t, n, q, s, fin);
  return f;
}

// W2 · Práctica paso a paso, sesión, papel y captura --------------------------------------------------
function w2() {
  const f = new Flujo(ids.w2, 'W2 · Práctica');
  f.file = 'w2-practica.json';
  const resp = f.responder('Responder', 5);
  const respApi = f.responderApi('Responder API', 5);
  const caido = f.caido('PG caído', 4);
  f.unir(caido, resp);  // 503 PG_ERROR con el mismo formato de error del contrato
  f.fila();
  f.ruta({ name: 'GET /p', method: 'GET', ruta: 'p/:codigo', responder: resp, caido, extra: VISTAS,
    api: expr('leer_codigo', 'publico', 'null', `{ codigo: ${X.param} }`),
    salida: `if (!r || !r.ok) return [{ json: quiereHtml(w) && r ? errorHtml(r) : desdeApi(r) }];
return [{ json: quiereHtml(w) ? { status: 200, tipo: HTML_T, cuerpo: render('practica', r.cuerpo, BASE) } : json(200, r.cuerpo) }];` });
  f.ruta({ name: 'POST /sesion', method: 'POST', ruta: 'sesion', responderApi: respApi, caido,
    api: expr('abrir_sesion', 'publico', 'null', `{ ...${X.cuerpo}, clave: ${X.clave} }`) });
  f.ruta({ name: 'GET /estado', method: 'GET', ruta: 'estado', responderApi: respApi, caido,
    api: expr('leer_estado', 'alumno', X.token, '{}') });
  f.ruta({ name: 'GET /papel', method: 'GET', ruta: 'papel/:clase_id', responder: resp, caido, extra: VISTAS,
    api: expr('leer_papel', 'docente', X.token, `Object.assign({ clase_id: ${X.param}, forma: ($json.query.forma || 'A') }, $json.query.numero_lista !== undefined ? { numero_lista: Number($json.query.numero_lista) } : {})`),
    salida: `if (!r || !r.ok) return [{ json: quiereHtml(w) && r ? errorHtml(r) : desdeApi(r) }];
return [{ json: quiereHtml(w) ? { status: 200, tipo: HTML_T, cuerpo: render('papel', { ...r.cuerpo, token: tokenDocente(w) }, BASE) } : json(200, r.cuerpo) }];` });

  // POST /intento: leer paso privado -> calificar con motor.js -> registrar en una transacción.
  const wi = f.webhook('POST /intento', 'POST', 'intento');
  // El cuerpo viaja también a leer_paso para que un replay con otro cuerpo dé 409 antes de calificar.
  const lp = f.pg('Leer paso', 1, { entrada: expr('leer_paso', 'alumno', X.token,
    `{ paso_id: ${X.cuerpo}.paso_id, clave: ${X.clave}, revision: ${X.cuerpo}.revision, accion: ${X.cuerpo}.accion, respuesta: ${X.cuerpo}.respuesta, razon: ${X.cuerpo}.razon }`) });
  const cal = f.code('Calificar paso', COMUN + MOTOR + `
const w = $('POST /intento').first().json;
const r = $json.resultado;
const b = cuerpo(w);
if (!r || !r.ok) return [{ json: { registrar: false, ...desdeApi(r) } }];
if (r.cuerpo.replay) return [{ json: { registrar: false, ...json(200, r.cuerpo.respuesta) } }];
if (!b || typeof b !== 'object' || Array.isArray(b)) return [{ json: { registrar: false, ...fallo(400, 'JSON_INVALIDO', 'El cuerpo debe ser un objeto JSON.') } }];
const p = { clave: clave(w), paso_id: b.paso_id, revision: b.revision, accion: b.accion };
if (b.accion === 'responder') {
  if (typeof b.respuesta !== 'string' || typeof b.razon !== 'string') {
    return [{ json: { registrar: false, ...fallo(422, 'CAMPO_INVALIDO', 'Respuesta y razón son obligatorias.') } }];
  }
  let v;
  try { v = calificar(r.cuerpo.paso, b.respuesta, b.razon); } catch (e) { return [{ json: { registrar: false, ...fallo(422, 'CAMPO_INVALIDO', 'Respuesta no calificable.') } }]; }
  Object.assign(p, { respuesta: b.respuesta, razon: b.razon, correcta: v.correcta === true, ce_id: v.ce_id ?? null });
}
return [{ json: { registrar: true, ...api('registrar_intento', 'alumno', bearer(w), p) } }];`, 3);
  const si = f.si('¿Registrar?', '={{ $json.registrar }}', 4);
  f.fila();
  const ri = f.pg('Registrar intento', 4);
  f.cadena(wi, lp, cal, si);
  f.unir(lp, caido, 1);
  f.unir(si, ri, 0);
  f.unir(si, resp, 1);
  f.unir(ri, respApi);
  f.unir(ri, caido, 1);
  f.fila();

  // POST /captura: pasos privados de la hoja -> recalificar cada fila con el mismo motor -> guardar todo o nada.
  const wc = f.webhook('POST /captura', 'POST', 'captura');
  const lh = f.pg('Leer hoja', 1, { entrada: expr('leer_pasos_hoja', 'docente', X.token,
    `{ clase_id: ${X.cuerpo}.clase_id, codigo: ${X.cuerpo}.codigo, numero_lista: ${X.cuerpo}.numero_lista }`) });
  const ch = f.code('Calificar hoja', COMUN + MOTOR + `
const w = $('POST /captura').first().json;
const r = $json.resultado;
const b = cuerpo(w) || {};
if (!r || !r.ok) return [{ json: { registrar: false, ...desdeApi(r) } }];
if (!Array.isArray(b.respuestas)) return [{ json: { registrar: false, ...fallo(422, 'CAMPO_INVALIDO', 'respuestas debe ser una lista.') } }];
const pasos = new Map(r.cuerpo.pasos.map((p) => [p.paso_id, p]));
const filas = b.respuestas.map((f) => {
  const paso = pasos.get(f && f.paso_id);
  let v = { correcta: false, ce_id: null };
  if (paso && typeof f.respuesta === 'string' && typeof f.razon === 'string') { try { v = calificar(paso, f.respuesta, f.razon); } catch (e) { /* la BD rechaza la hoja */ } }
  return { paso_id: f && f.paso_id, respuesta: f && f.respuesta, razon: f && f.razon, correcta: v.correcta === true, ce_id: v.ce_id ?? null };
});
return [{ json: { registrar: true, ...api('capturar_hoja', 'docente', tokenDocente(w), {
  clave: clave(w), clase_id: b.clase_id, codigo: b.codigo, numero_lista: b.numero_lista, origen: 'papel', filas }) } }];`, 3);
  const sc = f.si('¿Guardar hoja?', '={{ $json.registrar }}', 4);
  f.fila();
  const gh = f.pg('Guardar hoja', 4);
  f.cadena(wc, lh, ch, sc);
  f.unir(lh, caido, 1);
  f.unir(sc, gh, 0);
  f.unir(sc, resp, 1);
  f.unir(gh, respApi);
  f.unir(gh, caido, 1);
  return f;
}

// W3 · Panel de la docente ------------------------------------------------------------------------------
function w3() {
  const f = new Flujo(ids.w3, 'W3 · Panel');
  f.file = 'w3-panel.json';
  const resp = f.responder('Responder', 4);
  const caido = f.code('PG caído', COMUN + `
const w = $('GET /panel').isExecuted ? $('GET /panel').first().json : null;
const e = fallo(503, 'PG_ERROR', 'La base de datos no está disponible.', true);
// El panel HTML conserva sus últimos datos como «sin actualizar» y muestra el semáforo rojo.
if (w && quiereHtml(w)) return [{ json: { status: 503, tipo: HTML_T, cuerpo: '<!doctype html><html lang="es"><meta charset="utf-8"><p>Base de datos caída · semáforo rojo. El último panel queda sin actualizar.</p></html>' } }];
return [{ json: e }];`, 3);
  f.unir(caido, resp);
  f.fila();
  f.ruta({ name: 'GET /panel', method: 'GET', ruta: 'panel/:clase_id', responder: resp, caido, extra: VISTAS,
    api: expr('leer_panel', 'docente', X.token, `{ clase_id: ${X.param} }`),
    salida: `if (!r || !r.ok) return [{ json: quiereHtml(w) && r ? errorHtml(r) : desdeApi(r) }];
return [{ json: quiereHtml(w) ? { status: 200, tipo: HTML_T, cuerpo: render('panel', { ...r.cuerpo, token: tokenDocente(w) }, BASE) } : json(200, r.cuerpo) }];` });
  f.ruta({ name: 'GET /intentos', method: 'GET', ruta: 'intentos/:clase_id', responderApi: f.responderApi('Responder API', 4), caido,
    api: expr('leer_intentos', 'docente', X.token, `{ clase_id: ${X.param} }`) });
  return f;
}

// W4 · Refuerzo desde el catálogo, revisión y aprobación con Wait ----------------------------------------
function w4() {
  const f = new Flujo(ids.w4, 'W4 · Refuerzo');
  f.file = 'w4-refuerzo.json';
  const resp = f.responder('Responder', 6);
  const caido = f.caido('PG caído', 5);
  f.unir(caido, resp);  // 503 PG_ERROR con el mismo formato de error del contrato
  f.fila();

  const wr = f.webhook('POST /refuerzo', 'POST', 'refuerzo/:clase_id');
  const ctx = f.pg('Contexto agregado', 2, { entrada: expr('contexto_refuerzo', 'docente', X.token,
    `{ clase_id: ${X.param}, accion: ${X.cuerpo}.accion }`) });
  const prep = f.code('Elegir del catálogo y preparar P1', COMUN + P1 + `
const w = nw($('POST /refuerzo').first().json);
const b = cuerpo(w) || {};
const r = $json.resultado;
if (!r || !r.ok) return [{ json: { modo: 'error', ...desdeApi(r) } }];
if (!['proponer', 'regenerar', 'usar_base'].includes(b.accion)) return [{ json: { modo: 'error', ...fallo(422, 'CAMPO_INVALIDO', 'accion: proponer, regenerar o usar_base.') } }];
const { contexto, base } = r.cuerpo;
if (b.accion === 'usar_base') return [{ json: { modo: 'plantilla', contexto, base } }];
const p1 = construirP1(contexto, base);
return [{ json: { modo: 'ia', contexto, base, system: p1.system, user: p1.user, schema: p1.schema, t0: Date.now() } }];`, 3);
  const siErr = f.si('¿Error de contexto?', "={{ $json.modo === 'error' }}", 4);
  f.fila();
  const siIa = f.si('¿Usar IA?', "={{ $json.modo === 'ia' }}", 4);
  const sub = f.nodo('SW-LLM', 'n8n-nodes-base.executeWorkflow', 1.2, {
    source: 'database', workflowId: { __rl: true, value: ids.sw, mode: 'id' }, mode: 'once',
    workflowInputs: { mappingMode: 'defineBelow', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: true },
    options: { waitForSubWorkflow: true },
  }, { col: 5, onError: 'continueRegularOutput' });
  f.fila();
  const elegir = f.code('Elegir contenido', COMUN + `
const w = nw($('POST /refuerzo').first().json);
const prep = $('Elegir del catálogo y preparar P1').first().json;
const llm = prep.modo === 'ia' ? $json : null;
const { contexto, base } = prep;
let contenido; let origen; let motivo;
if (llm && llm.ok === true && llm.data) { contenido = llm.data; origen = 'ia'; motivo = null; }
else {
  // Plantilla de respaldo: la actividad del catálogo sin adaptar, con sus minutos y materiales.
  contenido = { titulo: String(base.nombre).slice(0, 60), objetivo: base.objetivo, materiales: base.materiales,
    pasos: base.pasos, minutos: base.minutos, pregunta_cierre: base.pregunta_cierre };
  origen = 'plantilla'; motivo = llm ? (llm.codigo || 'SW_LLM_FALLO') : 'usar_base';
}
return [{ json: api('guardar_borrador', 'docente', tokenDocente(w), { clave: clave(w), clase_id: w.params.clase_id,
  cat_id: base.cat_id, ce_id: contexto.ce_id, origen, contenido, motivo }) }];`, 5);
  const gb = f.pg('Guardar borrador', 5);
  const sb = f.code('Borrador · salida', COMUN + `
return [{ json: desdeApi($json.resultado, (a, status) => json(status, { actividad_id: a.actividad_id,
  revision_url: BASE + '/revision/' + a.actividad_id + '?token=' + tokenDocente(nw($('POST /refuerzo').first().json)),
  origen: a.origen, estado: a.estado })) }];`, 6);
  const rb = f.responder('Responder borrador', 6);
  f.fila();
  const esp = f.code('Preparar espera', COMUN + `
const r = $('Guardar borrador').first().json.resultado;
if (!r || !r.ok || r.cuerpo.estado !== 'borrador') return [];
return [{ json: api('registrar_espera', 'docente', tokenDocente(nw($('POST /refuerzo').first().json)),
  { actividad_id: r.cuerpo.actividad_id, resume_url: $execution.resumeUrl }) }];`, 6);
  const re = f.pg('Registrar espera', 7, { onError: 'continueRegularOutput' });
  const wait = f.nodo('Esperar aprobación', 'n8n-nodes-base.wait', 1.1, {
    resume: 'webhook', httpMethod: 'POST', incomingAuthentication: 'basicAuth', responseMode: 'onReceived',
    limitWaitTime: true, limitType: 'afterTimeInterval', resumeAmount: 24, resumeUnit: 'hours', options: {},
  }, { col: 8, credentials: credBasic, webhookId: uuid('wait/aprobacion') });
  const tras = f.code('Tras aprobar', COMUN + `
const r = $('Guardar borrador').first().json.resultado;
return [{ json: api('marcar_reanudada', 'sistema', null, { actividad_id: r.cuerpo.actividad_id }) }];`, 9);
  const mr = f.pg('Marcar reanudada', 10, { onError: 'continueRegularOutput' });
  f.cadena(wr, ctx, prep, siErr);
  f.unir(ctx, caido, 1);
  f.unir(siErr, resp, 0);
  f.unir(siErr, siIa, 1);
  f.unir(siIa, sub, 0);
  f.unir(siIa, elegir, 1);
  f.cadena(sub, elegir, gb, sb, rb, esp, re, wait, tras, mr);
  f.unir(gb, caido, 1);
  f.fila();

  f.ruta({ name: 'GET /revision', method: 'GET', ruta: 'revision/:actividad_id', responder: resp, caido, extra: VISTAS,
    api: expr('leer_actividad', 'docente', X.token, `{ actividad_id: ${X.param} }`),
    salida: `if (!r || !r.ok) return [{ json: quiereHtml(w) && r ? errorHtml(r) : desdeApi(r) }];
return [{ json: quiereHtml(w) ? { status: 200, tipo: HTML_T, cuerpo: render('revision', { ...r.cuerpo, token: tokenDocente(w) }, BASE) } : json(200, r.cuerpo) }];` });

  // POST /aprobar: persiste la aprobación (transacción) y responde; luego reanuda el Wait por el puente autenticado.
  f.ruta({ name: 'POST /aprobar', method: 'POST', ruta: 'aprobar/:actividad_id', responderApi: 'Responder aprobación', caido,
    api: expr('aprobar', 'docente', X.token, `{ actividad_id: ${X.param}, version: ${X.cuerpo}.version, contenido: ${X.cuerpo}.contenido, clave: ${X.clave} }`) });
  f.y -= 200;
  f.responderApi('Responder aprobación', 4);
  f.fila();
  const pend = f.code('¿Hay espera?', COMUN + `
const r = $('POST /aprobar · SQL').first().json.resultado;
if (!r || !r.ok) return [];
return [{ json: api('pendientes_reanudar', 'sistema', null, {}) }];`, 5);
  const lpend = f.pg('Leer espera', 6, { onError: 'continueRegularOutput' });
  const url = f.code('URL interna de reanudación', COMUN + `
const id = nw($('POST /aprobar').first().json).params.actividad_id;
const r = $json.resultado;
const e = r && r.ok ? r.cuerpo.pendientes.find((x) => x.actividad_id === id) : null;
if (!e || !e.resume_url) return [];
return [{ json: { url: aInterno(e.resume_url), actividad_id: id } }];`, 7);
  const http = f.nodo('Reanudar Wait', 'n8n-nodes-base.httpRequest', 4.2, {
    method: 'POST', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpBasicAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '{"aprobada":true}',
    options: { timeout: 5000, response: { response: { fullResponse: true, neverError: true } } },
  }, { col: 8, credentials: credBasic, onError: 'continueRegularOutput' });
  const perdida = f.code('¿Ejecución perdida?', COMUN + `
// Si la ejecución en espera ya no existe, se marca para que W6 no reintente sin fin.
if (![404, 409, 410].includes($json.statusCode)) return [];
return [{ json: api('marcar_reanudada', 'sistema', null, { actividad_id: $('URL interna de reanudación').first().json.actividad_id }) }];`, 9);
  const mp = f.pg('Marcar perdida', 10, { onError: 'continueRegularOutput' });
  f.cadena('Responder aprobación', pend, lpend, url, http, perdida, mp);
  return f;
}

// SW-LLM · Llamada robusta a Ollama (subflujo) -----------------------------------------------------------
function swllm() {
  const f = new Flujo(ids.sw, 'SW-LLM · Ollama');
  f.file = 'sw-llm.json';
  const t = f.nodo('Entrada', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, { inputSource: 'passthrough' });
  const ini = f.code('Inicio', `
const e = $json;
return [{ json: { system: e.system, user: e.user, schema: e.schema, contexto: e.contexto, base: e.base,
  t0: typeof e.t0 === 'number' ? e.t0 : Date.now(), intento: 1, correccion: null } }];`, 1);
  const prep = f.code('Preparar llamada', `
const PRESUPUESTO_MS = 55000;   // CONTRACTS §8: toda la inferencia
const MAX_HTTP_MS = 90000;      // SDD: timeout técnico de cada HTTP
const s = $json;
const restante = PRESUPUESTO_MS - (Date.now() - s.t0);
const user = s.correccion ? s.user + '\\n\\nTu respuesta anterior falló por: ' + s.correccion + ' Devuelve SOLO el JSON.' : s.user;
return [{ json: { ...s, timeout_ms: Math.max(1000, Math.min(MAX_HTTP_MS, restante)), agotado: restante < 1500,
  peticion: { model: __OLLAMA_MODEL__, messages: [{ role: 'system', content: s.system }, { role: 'user', content: user }],
    format: s.schema, stream: false, think: false, keep_alive: '30m',
    options: { temperature: 0.2, num_ctx: 4096, num_predict: 500, seed: 42 } } } }];`, 2);
  const http = f.nodo('Ollama /api/chat', 'n8n-nodes-base.httpRequest', 4.2, {
    method: 'POST', url: '__OLLAMA_ORIGIN__/api/chat', sendBody: true, specifyBody: 'json',
    jsonBody: '={{ JSON.stringify($json.peticion) }}',
    options: { timeout: '={{ $json.timeout_ms }}', response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
  }, { col: 3, onError: 'continueErrorOutput' });
  const val = f.code('Validar', P1 + `
const s = $('Preparar llamada').first().json;
const r = $json;
const fin = (ok, codigo, data, errores) => [{ json: { reintentar: false, ok, codigo, data, errores, intentos: s.intento, latencia_ms: Date.now() - s.t0, contexto: s.contexto, base: s.base } }];
if (r.statusCode === 404) return fin(false, 'MODELO_AUSENTE', null, ['Modelo no instalado en Ollama.']);
if (r.statusCode !== 200) return fin(false, 'PC2_SIN_RED', null, ['Ollama respondió ' + r.statusCode + '.']);
let data = null; let errores = [];
const b = typeof r.body === 'string' ? (() => { try { return JSON.parse(r.body); } catch (e) { return null; } })() : r.body;
if (!b || b.done !== true || !b.message || typeof b.message.content !== 'string') errores = ['Respuesta de Ollama incompleta.'];
else { try { data = JSON.parse(b.message.content); } catch (e) { errores = ['El contenido no es JSON válido.']; } }
const codigo = data ? 'E1_INVALIDO' : 'JSON_INVALIDO';
if (data) { const v = validarE1(data, s.contexto, s.base); if (v.ok) return fin(true, 'IA_OK', data, []); errores = v.errores; }
const restante = 55000 - (Date.now() - s.t0);
if (s.intento < 3 && restante > 3000) {
  return [{ json: { reintentar: true, system: s.system, user: s.user, schema: s.schema, contexto: s.contexto, base: s.base,
    t0: s.t0, intento: s.intento + 1, correccion: errores.join(' ') } }];
}
return fin(false, restante > 3000 ? codigo : 'PRESUPUESTO_AGOTADO', null, errores);`, 4);
  const red = f.code('Fallo de transporte', `
const s = $('Preparar llamada').first().json;
const m = JSON.stringify($json.error || $json).toLowerCase();
const codigo = /timeout|timed out|etimedout|econnaborted|aborted/.test(m) ? 'OLLAMA_TIMEOUT' : 'PC2_SIN_RED';
return [{ json: { reintentar: false, ok: false, codigo, data: null, errores: [codigo], intentos: s.intento, latencia_ms: Date.now() - s.t0 } }];`, 4);
  f.fila();
  const si = f.si('¿Reintentar?', '={{ $json.reintentar }}', 5);
  const log = f.code('Registro técnico', COMUN + `
const r = $json;
return [{ json: { resultado_llm: r, ...api('log_llm', 'sistema', null, { workflow: 'SW-LLM', tarea: 'refuerzo_p1', latencia_ms: r.latencia_ms, intentos: r.intentos, codigo: r.codigo }) } }];`, 6);
  const pg = f.pg('log_llm', 7, { onError: 'continueRegularOutput' });
  const out = f.code('Resultado', `
const v = $('Registro técnico').first().json.resultado_llm;
return [{ json: { ok: v.ok === true, data: v.ok ? v.data : null, errores: v.errores || [], codigo: v.codigo, intentos: v.intentos, latencia_ms: v.latencia_ms } }];`, 8);
  f.cadena(t, ini, prep, http, val, si);
  f.unir(http, red, 1);
  f.unir(red, si);
  f.unir(si, prep, 0);
  f.unir(si, log, 1);
  f.cadena(log, pg, out);
  return f;
}

// W5 · Cierre de 10 minutos ----------------------------------------------------------------------------
function w5() {
  const f = new Flujo(ids.w5, 'W5 · Cierre');
  f.file = 'w5-cierre.json';
  const resp = f.responder('Responder', 4);
  const caido = f.caido();
  f.unir(caido, resp);  // 503 PG_ERROR con el mismo formato de error del contrato
  f.fila();
  f.ruta({ name: 'POST /cierre', method: 'POST', ruta: 'cierre/:clase_id', responder: resp, caido,
    api: expr('abrir_cierre', 'docente', X.token, `{ clase_id: ${X.param}, clave: ${X.clave} }`),
    salida: `return [{ json: desdeApi(r, (c, status) => json(status, { practica_id: c.practica_id, codigo: c.codigo, cierra_en: c.cierra_en,
  proyeccion_url: BASE + '/proyeccion/' + w.params.clase_id + '?token=' + tokenDocente(w) })) }];` });
  f.ruta({ name: 'GET /proyeccion', method: 'GET', ruta: 'proyeccion/:clase_id', responder: resp, caido, extra: VISTAS,
    api: expr('leer_proyeccion', 'docente', X.token, `{ clase_id: ${X.param} }`),
    salida: `if (!r || !r.ok) return [{ json: quiereHtml(w) && r ? errorHtml(r) : desdeApi(r) }];
const m = { codigo: r.cuerpo.codigo, practica_url: BASE + '/p/' + r.cuerpo.codigo, cierra_en: r.cuerpo.cierra_en };
return [{ json: quiereHtml(w) ? { status: 200, tipo: HTML_T, cuerpo: render('proyeccion', { ...m, token: tokenDocente(w) }, BASE) } : json(200, m) }];` });
  const cron = f.nodo('Cada minuto', 'n8n-nodes-base.scheduleTrigger', 1.2, { rule: { interval: [{ field: 'minutes', minutesInterval: 1 }] } });
  const c = f.code('Barrido · entrada', COMUN + `return [{ json: api('barrer_cierres', 'sistema', null, {}) }];`, 1);
  const q = f.pg('Barrer vencidos', 2, { onError: 'continueRegularOutput' });
  f.cadena(cron, c, q);
  return f;
}

// W6 · Errores y salud -----------------------------------------------------------------------------------
function w6() {
  const f = new Flujo(ids.w6, 'W6 · Salud y errores', { errorWorkflow: null });  // sin Error Workflow: evita el bucle
  f.file = 'w6-salud.json';
  const wh = f.webhook('GET /salud', 'GET', 'salud');
  const cron = f.nodo('Cada 2 minutos', 'n8n-nodes-base.scheduleTrigger', 1.2, { rule: { interval: [{ field: 'minutes', minutesInterval: 2 }] } }, { col: 0 });
  f.wf.nodes.at(-1).position[1] += 120;
  const pg = f.nodo('Sonda PostgreSQL', 'n8n-nodes-base.postgres', 2.6, {
    operation: 'executeQuery', query: 'SELECT 1 AS ok', options: { connectionTimeout: 2 },
  }, { col: 1, credentials: credPostgres, onError: 'continueRegularOutput', alwaysOutputData: true });
  const ol = f.nodo('Sonda Ollama', 'n8n-nodes-base.httpRequest', 4.2, {
    url: '__OLLAMA_ORIGIN__/api/tags',
    options: { timeout: 2000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
  }, { col: 2, onError: 'continueRegularOutput', alwaysOutputData: true });
  const est = f.code('Estado', `
const pgOk = Number($('Sonda PostgreSQL').first().json.ok) === 1;
const t = $json;
let codigo = null;
if (t.error || t.statusCode === undefined) {
  const m = JSON.stringify(t.error || t).toLowerCase();
  codigo = /timeout|timed out|etimedout|econnaborted|aborted/.test(m) ? 'OLLAMA_TIMEOUT' : 'PC2_SIN_RED';
} else if (t.statusCode !== 200) codigo = 'PC2_SIN_RED';
else if (!(t.body && Array.isArray(t.body.models) && t.body.models.some((x) => x && x.name === __OLLAMA_MODEL__))) codigo = 'MODELO_AUSENTE';
const salud = { n8n: 'ok', postgres: pgOk ? 'ok' : 'caido', ollama: codigo ? 'caido' : 'ok',
  semaforo: !pgOk ? 'rojo' : codigo ? 'amarillo' : 'verde' };
return [{ json: { salud, pg_ok: pgOk, codigo_ollama: codigo } }];`, 3);
  const siWh = f.si('¿Pidió /salud?', "={{ $('GET /salud').isExecuted }}", 4);
  const sal = f.code('Salud · salida', COMUN + `
const s = $json.salud;
return [{ json: json(s.postgres === 'ok' ? 200 : 503, s) }];`, 5);
  const resp = f.responder('Responder', 6);
  f.fila();
  const plan = f.code('Registros de salud', COMUN + `
const { salud, pg_ok, codigo_ollama } = $('Estado').first().json;
const ts = new Date().toISOString();
const items = [];
if (pg_ok) items.push({ json: { ...api('registrar_salud', 'sistema', null, salud) } });
if (codigo_ollama) items.push({ json: { ...api('log_error', 'sistema', null, { clave: uuidLocal(), workflow: 'W6', tarea: 'sonda_ollama', codigo: codigo_ollama, ts }) } });
if (!pg_ok) items.push({ json: { ...api('log_error', 'sistema', null, { clave: uuidLocal(), workflow: 'W6', tarea: 'sonda_postgres', codigo: 'PG_ERROR', ts }) } });
return items;`, 4);
  f.fila();
  // Error Trigger de W1…W5 y SW-LLM: clasificar sin datos personales.
  const et = f.nodo('Error en un workflow', 'n8n-nodes-base.errorTrigger', 1, {}, { col: 0 });
  const cl = f.code('Clasificar error', COMUN + `
const e = $json;
const wf = { '${ids.w1}': 'W1', '${ids.w2}': 'W2', '${ids.w3}': 'W3', '${ids.w4}': 'W4', '${ids.w5}': 'W5', '${ids.sw}': 'SW-LLM' }[e.workflow && e.workflow.id] || 'W6';
const nodo = String((e.execution && e.execution.lastNodeExecuted) || (e.trigger && e.trigger.error && e.trigger.error.node && e.trigger.error.node.name) || 'desconocido');
const m = JSON.stringify((e.execution && e.execution.error) || (e.trigger && e.trigger.error) || {}).toLowerCase();
let codigo = 'OTRO';
if (/postgres|sql|pg_|econnrefused.*5432|database/.test(m) || /sql|postgres|leer|registrar|guardar|marcar/i.test(nodo)) codigo = 'PG_ERROR';
else if (/timeout|timed out|etimedout|econnaborted/.test(m)) codigo = 'OLLAMA_TIMEOUT';
else if (/econnrefused|enotfound|ehostunreach|socket hang up|network/.test(m)) codigo = 'PC2_SIN_RED';
else if (/json/.test(m)) codigo = 'JSON_INVALIDO';
return [{ json: api('log_error', 'sistema', null, { clave: uuidLocal(), workflow: wf, tarea: nodo.slice(0, 60), codigo, ts: new Date().toISOString() }) }];`, 1);
  const reg = f.pg('Registrar en PostgreSQL', 5);
  const arch = f.code('Pendiente fuera de PG', `
// PG caído: guardar el error técnico mínimo (sin payload) en el volumen de n8n para reconciliar después.
const origen = $('Clasificar error').isExecuted ? $('Clasificar error').all() : $('Registros de salud').all();
return origen.map((it) => it.json.api.p).filter((p) => p && p.clave && p.codigo).map((p) => ({
  json: { archivo: '/home/node/.n8n-files/pendiente-' + p.clave + '.json' },
  binary: { data: { data: Buffer.from(JSON.stringify(p)).toString('base64'), mimeType: 'application/json', fileName: p.clave + '.json' } } }));`, 6);
  const wfile = f.nodo('Escribir pendiente', 'n8n-nodes-base.readWriteFile', 1.1, {
    operation: 'write', fileName: '={{ $json.archivo }}', dataPropertyName: 'data', options: {},
  }, { col: 7, onError: 'continueRegularOutput' });
  f.fila();
  // Reconciliación al volver PG: reenvía los pendientes (clave única -> sin duplicados) y reanuda aprobaciones.
  const leer = f.nodo('Leer pendientes', 'n8n-nodes-base.readWriteFile', 1.1, {
    operation: 'read', fileSelector: '/home/node/.n8n-files/pendiente-*.json', options: {},
  }, { col: 1, onError: 'continueRegularOutput', alwaysOutputData: true });
  // n8n 2.x guarda binarios por referencia: Extract From File entrega el JSON ya decodificado.
  const ext = f.nodo('Decodificar pendientes', 'n8n-nodes-base.extractFromFile', 1.1, {
    operation: 'fromJson', binaryPropertyName: 'data', destinationKey: 'pendiente', options: {},
  }, { col: 2, onError: 'continueRegularOutput', alwaysOutputData: true });
  const rec = f.code('Reconciliar', COMUN + `
const out = [];
for (const it of $input.all()) {
  const p = it.json && it.json.pendiente;
  if (p && p.clave && p.codigo) out.push({ json: api('log_error', 'sistema', null, p) });
}
out.push({ json: api('pendientes_reanudar', 'sistema', null, {}) });
return out;`, 2);
  const rq = f.pg('Reenviar a PostgreSQL', 3, { onError: 'continueRegularOutput' });
  const ru = f.code('Aprobaciones sin reanudar', COMUN + `
const out = [];
for (const it of $input.all()) {
  const r = it.json.resultado;
  if (!r || !r.ok || !r.cuerpo.pendientes) continue;
  for (const e of r.cuerpo.pendientes) out.push({ json: { url: aInterno(e.resume_url), actividad_id: e.actividad_id } });
}
return out;`, 4);
  const http = f.nodo('Reanudar Wait', 'n8n-nodes-base.httpRequest', 4.2, {
    method: 'POST', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpBasicAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '{"aprobada":true}',
    options: { timeout: 5000, response: { response: { fullResponse: true, neverError: true } } },
  }, { col: 5, credentials: credBasic, onError: 'continueRegularOutput' });
  const perd = f.code('¿Ejecución perdida?', COMUN + `
const out = [];
$input.all().forEach((it, i) => { if ([404, 409, 410].includes(it.json.statusCode)) out.push({ json: api('marcar_reanudada', 'sistema', null, { actividad_id: $('Aprobaciones sin reanudar').all()[i].json.actividad_id }) }); });
return out;`, 6);
  const mp = f.pg('Marcar perdida', 7, { onError: 'continueRegularOutput' });

  f.cadena(wh, pg, ol, est);
  f.unir(cron, pg);
  f.unir(est, siWh);          // primero la respuesta (rama superior)...
  f.unir(est, plan);          // ...después los registros
  f.unir(siWh, sal, 0);
  f.unir(sal, resp);
  f.unir(plan, reg);
  f.unir(et, cl);
  f.unir(cl, reg);
  f.unir(reg, arch, 1);
  f.unir(arch, wfile);
  f.unir(cron, leer);
  f.cadena(leer, ext, rec, rq, ru, http, perd, mp);
  return f;
}

export function generar(dir = path.join(root, 'n8n')) {
  const flujos = [w1(), w2(), w3(), w4(), w5(), w6(), swllm()];
  for (const f of flujos) f.guardar(dir);
  return flujos.map((f) => f.file);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  console.log('Workflows generados: ' + generar().join(', '));
}
