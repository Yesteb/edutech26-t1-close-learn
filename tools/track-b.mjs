import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const model = 'qwen3:4b-instruct-2507-q4_K_M';
const packageFiles = ['banco.json', 'motor.js', 'vistas.js', 'p1.js'];
// Orden de publicación: W6 (Error Workflow) y SW-LLM antes que los flujos que los usan.
const workflowFiles = ['w6-salud.json', 'sw-llm.json', 'w1-asignar.json', 'w2-practica.json', 'w3-panel.json',
  'w4-refuerzo.json', 'w5-cierre.json'];
const postgresCredential = { id: 'TrackBPostgres01', name: 'Track B · PostgreSQL' };
const installationCredential = { id: 'TrackBBasicAuth1', name: 'Track B · Instalación docente' };
const postgresImage = 'postgres:16.14-bookworm';
const n8nVersion = '2.25.7';

const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sqlString = (value) => "'" + value.replaceAll("'", "''") + "'";

function configuration(profile) {
  const envFile = path.join(root, '.env');
  if (!fs.existsSync(envFile)) throw new Error('Prepara .env a partir de .env.example.');
  process.loadEnvFile(envFile);
  const required = (name) => {
    const value = process.env[name];
    if (!value || value.includes('REEMPLAZAR')) throw new Error('Configura ' + name + ' en .env.');
    return value;
  };
  function httpUrl(name) {
    const value = required(name);
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || value.endsWith('/')) {
      throw new Error(name + ' debe ser una URL HTTP(S) sin credenciales, query ni barra final.');
    }
    return url;
  }
  const webhook = httpUrl('N8N_WEBHOOK_BASE_URL');
  if (webhook.pathname !== '/webhook') throw new Error('N8N_WEBHOOK_BASE_URL debe terminar en /webhook.');
  const configuredOllama = httpUrl('OLLAMA_BASE_URL');
  if (configuredOllama.pathname !== '/' || (profile === 'real' && configuredOllama.hostname === 'ollama-mock')) {
    throw new Error('OLLAMA_BASE_URL debe apuntar al origen de Ollama de su perfil.');
  }
  const ollamaOrigin = profile === 'mock' ? 'http://ollama-mock:11434' : configuredOllama.origin;
  if (required('OLLAMA_MODEL') !== model) throw new Error('OLLAMA_MODEL difiere del contrato.');
  const dsn = new URL(required('DATABASE_URL'));
  const pg = {
    host: dsn.hostname,
    port: Number(dsn.port || 5432),
    database: decodeURIComponent(dsn.pathname.slice(1)),
    user: decodeURIComponent(dsn.username),
    password: decodeURIComponent(dsn.password),
    ssl: 'disable',
  };
  if (!['postgres:', 'postgresql:'].includes(dsn.protocol) || !pg.host || pg.port !== 5432 ||
      dsn.search || dsn.hash || pg.database !== required('POSTGRES_DB') ||
      pg.user !== required('POSTGRES_USER') || pg.password !== required('POSTGRES_PASSWORD') ||
      (profile === 'mock' && pg.host !== 'postgres')) {
    throw new Error('DATABASE_URL no coincide con la configuración PostgreSQL del contrato.');
  }
  const password = required('INSTALACION_PASSWORD');
  const user = required('INSTALACION_USUARIO');
  if (user.includes(':')) throw new Error('INSTALACION_USUARIO no puede contener dos puntos.');
  required('N8N_ENCRYPTION_KEY');
  const sal = required('SAL');
  if (sal.length < 32) throw new Error('SAL debe tener al menos 32 caracteres aleatorios.');
  const hostPort = Number(process.env.TRACK_B_HOST_PORT ?? 5678);
  if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) {
    throw new Error('TRACK_B_HOST_PORT debe ser un puerto válido.');
  }
  const bindAddress = process.env.TRACK_B_BIND_ADDRESS || '127.0.0.1';
  const smokeHost = bindAddress === '0.0.0.0' ? '127.0.0.1' : bindAddress;
  return {
    profile, envFile, webhookOrigin: webhook.origin + '/', webhookBase: webhook.href, ollamaOrigin,
    localN8n: 'http://' + smokeHost + ':' + hostPort + '/webhook',
    pg, sal, installation: { user, password },
    output: path.join(root, '.track-b', profile),
    source: path.join(root, profile === 'mock' ? 'tools/fixtures/paquete-v1' : 'src/dist/v1'),
  };
}

function loadPackage(directory, profile) {
  const manifestPath = path.join(directory, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('Paquete ABI v1 ausente en ' + path.relative(root, directory));
  }
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes);
  if (manifest.version !== 1 || (profile === 'mock' ? manifest.profile !== 'mock' : manifest.profile !== undefined && manifest.profile !== 'real') ||
      !manifest.sha256 || Object.keys(manifest.sha256).length !== packageFiles.length) {
    throw new Error('Manifiesto ABI v1 incompatible con el perfil ' + profile + '.');
  }
  const files = Object.fromEntries(packageFiles.map((name) => {
    const bytes = fs.readFileSync(path.join(directory, name));
    const digest = manifest.sha256[name];
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/i.test(digest) || digest.toLowerCase() !== sha256(bytes)) {
      throw new Error('SHA-256 incorrecto: ' + name);
    }
    return [name, bytes];
  }));
  const banco = JSON.parse(files['banco.json']);
  return { manifestBytes, files, banco, digest: sha256(manifestBytes) };
}

// Ensambla las fuentes n8n/*.json: URL base, origen interno, Ollama del perfil y, al final, el JS puro del
// paquete ABI v1 dentro de los nodos Code (CONTRACTS §3). Falla si queda algún marcador sin sustituir.
export function renderWorkflows(config, bundle) {
  const reemplazos = [
    ['__WEBHOOK_BASE__', JSON.stringify(config.webhookBase)],
    ['__N8N_INTERNO__', JSON.stringify(config.n8nInterno ?? 'http://127.0.0.1:5678')],
    ['__OLLAMA_MODEL__', JSON.stringify(model)],
    ['__OLLAMA_ORIGIN__', config.ollamaOrigin],
    // El formulario docente (W1) valida este código dentro del propio flujo en vez de un
    // diálogo nativo de Basic Auth (mejor usabilidad para quien no es programador); la
    // credencial HTTP Basic sigue protegiendo los endpoints JSON de instalación (POST /clases).
    ['__INSTALACION_PASSWORD__', JSON.stringify(config.installation.password)],
    ['/*__PAQUETE_MOTOR__*/', '\n' + bundle.files['motor.js'].toString('utf8') + '\n'],
    ['/*__PAQUETE_VISTAS__*/', '\n' + bundle.files['vistas.js'].toString('utf8') + '\n'],
    ['/*__PAQUETE_P1__*/', '\n' + bundle.files['p1.js'].toString('utf8') + '\n'],
  ];
  const sustituir = (valor) => {
    if (typeof valor === 'string') return reemplazos.reduce((texto, [marca, nuevo]) => texto.split(marca).join(nuevo), valor);
    if (Array.isArray(valor)) return valor.map(sustituir);
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, sustituir(v)]));
    return valor;
  };
  const workflows = workflowFiles.map((name) => sustituir(JSON.parse(read('n8n', name))));
  const texto = JSON.stringify(workflows);
  const pendiente = /__(?:WEBHOOK_BASE|N8N_INTERNO|OLLAMA_MODEL|OLLAMA_ORIGIN|INSTALACION_PASSWORD|PAQUETE_[A-Z]+)__/.exec(texto);
  if (pendiente) throw new Error('Marcador sin ensamblar en los workflows: ' + pendiente[0]);
  if (config.profile === 'real' && /ollama-mock|127\.0\.0\.1:15678/.test(texto)) {
    throw new Error('Un workflow del perfil real referencia un doble de prueba.');
  }
  return workflows;
}

function prepare(config) {
  const bundle = loadPackage(config.source, config.profile);
  const workflows = renderWorkflows(config, bundle);
  const installed = path.join(config.output, 'paquete');
  const outputWorkflows = path.join(config.output, 'workflows');
  fs.mkdirSync(installed, { recursive: true });
  fs.mkdirSync(outputWorkflows, { recursive: true });
  for (const [name, bytes] of Object.entries(bundle.files)) fs.writeFileSync(path.join(installed, name), bytes);
  fs.writeFileSync(path.join(installed, 'manifest.json'), bundle.manifestBytes);
  fs.writeFileSync(path.join(outputWorkflows, 'track-b.json'), JSON.stringify(workflows, null, 2) + '\n');
  if (config.profile === 'real') {
    // Entrega: los siete workflows ensamblados (sin secretos: las credenciales van por ID) + versión y digest.
    const exportados = path.join(root, 'n8n', 'exportados');
    fs.mkdirSync(exportados, { recursive: true });
    workflows.forEach((workflow, index) => fs.writeFileSync(path.join(exportados, workflowFiles[index]), JSON.stringify(workflow, null, 2) + '\n'));
    fs.writeFileSync(path.join(exportados, 'version.json'), JSON.stringify({ n8n: n8nVersion, paquete_sha256: bundle.digest,
      workflows: workflows.map(({ id, name }) => ({ id, name })) }, null, 2) + '\n');
    console.log('Workflows ensamblados archivados en n8n/exportados/.');
  }
  console.log('Paquete ABI v1 preparado (' + config.profile + '), SHA-256 ' + bundle.digest);
}

function compose(config, args, { input, quiet = false } = {}) {
  const flags = ['compose', '--project-name', 'edutech-track-b-' + config.profile, '--env-file', config.envFile];
  if (config.profile === 'mock') flags.push('--profile', 'mock');
  const result = spawnSync('docker', [...flags, ...args], {
    cwd: root, input, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, TRACK_B_PROFILE: config.profile, TRACK_B_WEBHOOK_ORIGIN: config.webhookOrigin },
  });
  if (result.error) throw result.error;
  if (!quiet && result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error('Docker Compose falló en ' + args[0] + ' (código ' + result.status + ').');
  return result.stdout.trim();
}

// Destino SQL: el Postgres del Compose (por defecto) o una BD externa con --database-url, alcanzada desde
// un contenedor efímero de la misma imagen (--psql docker) o con el psql instalado (--psql local).
function sqlTarget(options) {
  const text = options['database-url'] ?? process.env.TRACK_B_DATABASE_URL;
  if (!text) return null;
  const url = new URL(text.replace(/^jdbc:/, ''));
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
    throw new Error('--database-url debe ser postgresql://usuario:clave@host:puerto/base');
  }
  const mode = options.psql ?? 'docker';
  if (!['docker', 'local'].includes(mode)) throw new Error('--psql debe ser docker o local.');
  const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
  return {
    mode,
    env: {
      PGHOST: mode === 'docker' && loopback ? 'host.docker.internal' : url.hostname.replace(/^\[|\]$/g, ''),
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username || 'postgres'),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGCONNECT_TIMEOUT: '5',
      PGCLIENTENCODING: 'UTF8',
    },
    label: url.hostname + ':' + (url.port || '5432') + url.pathname,
  };
}

// Ejecuta un programa con acceso a la BD: argv sin secretos; credenciales en variables PG* o DATABASE_URL.
function inDatabase(config, target, argv, input, { quiet = true } = {}) {
  if (!target) {
    const command = argv[0] === 'psql' ? 'PGCONNECT_TIMEOUT=3 PGCLIENTENCODING=UTF8 psql "$DATABASE_URL" ' + argv.slice(1).join(' ') : argv.join(' ');
    return compose(config, ['exec', '-T', 'postgres', 'sh', '-ec', command], { input, quiet });
  }
  const passEnv = Object.keys(target.env).flatMap((name) => ['-e', name]);
  const [program, args] = target.mode === 'docker'
    ? ['docker', ['run', '--rm', '-i', '--add-host=host.docker.internal:host-gateway', ...passEnv, postgresImage, ...argv]]
    : [argv[0], argv.slice(1)];
  const result = spawnSync(program, args, {
    cwd: root, input, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...target.env },
  });
  if (result.error) throw new Error('No se pudo ejecutar ' + program + ': ' + result.error.message);
  if (!quiet && result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error('La operación SQL falló en ' + target.label + ' (código ' + result.status + ').');
  return result.stdout.trim();
}

function psql(config, input, target = null) {
  return inDatabase(config, target, ['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1'], input);
}

// Migraciones pendientes + banco + sal en UNA transacción. El banco y la sal viajan como datos de COPY
// (CSV con delimitador y comilla de control): nunca se concatenan en texto SQL.
export function databaseScript(config, bundle) {
  const migrationFiles = fs.readdirSync(path.join(root, 'data', 'migrations'))
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  const migrations = migrationFiles.map((name) => {
    const version = sqlString(name.slice(0, -4));
    return [
      'SELECT NOT EXISTS (SELECT 1 FROM app.migracion WHERE version = ' + version + ') AS pendiente \\gset',
      '\\if :pendiente',
      read('data', 'migrations', name),
      'INSERT INTO app.migracion(version) VALUES (' + version + ');',
      '\\endif',
    ].join('\n');
  });
  const entrada = JSON.stringify({ digest: bundle.digest, perfil: config.profile, banco: bundle.banco, sal: config.sal });
  return [
    '\\encoding UTF8',
    'BEGIN;',
    'SELECT pg_advisory_xact_lock(603267855);',
    read('data', 'init.sql'),
    ...migrations,
    'CREATE TEMP TABLE track_b_entrada (j text NOT NULL) ON COMMIT DROP;',
    "COPY track_b_entrada FROM STDIN WITH (FORMAT csv, DELIMITER E'\\x02', QUOTE E'\\x01');",
    entrada,
    '\\.',
    "SELECT app.importar_banco(j::jsonb->>'digest', j::jsonb->>'perfil', j::jsonb->'banco') FROM track_b_entrada;",
    "SELECT app.fijar_sal(j::jsonb->>'sal') FROM track_b_entrada;",
    'COMMIT;',
  ].join('\n') + '\n';
}

function migrateAndImport(config, bundle, target = null) {
  const output = psql(config, databaseScript(config, bundle), target);
  const versions = psql(config, 'SELECT string_agg(version, \', \' ORDER BY version) FROM app.migracion;\n', target);
  console.log('BD: migraciones ' + versions + '; banco vigente ' + bundle.digest.slice(0, 12) + '…');
  return output;
}

function dbTests(config, target = null) {
  inDatabase(config, target, ['psql', '-X', '-v', 'ON_ERROR_STOP=1'], read('tools', 'tests', 'db', 'escenarios.sql'), { quiet: false });
  if (target?.mode === 'local') {
    console.log('Prueba de concurrencia omitida con --psql local (requiere sh); usa --psql docker.');
    return;
  }
  // Sin CR: un checkout de Windows con autocrlf no debe romper el script POSIX.
  inDatabase(config, target, ['sh', '-s'], read('tools', 'tests', 'db', 'concurrencia.sh').replace(/\r\n/g, '\n'), { quiet: false });
}

function installedBundle(config) {
  const directory = path.join(config.output, 'paquete');
  if (!fs.existsSync(path.join(directory, 'manifest.json'))) {
    throw new Error('Ejecuta primero: node tools/track-b.mjs prepare --profile ' + config.profile);
  }
  return loadPackage(directory, config.profile);
}

async function migrate(config, options) {
  const target = sqlTarget(options);
  migrateAndImport(config, installedBundle(config), target);
  console.log('Base de datos lista en ' + (target ? target.label : 'el Postgres del Compose') + '.');
}

async function testDb(config, options) {
  dbTests(config, sqlTarget(options));
}

const importCredentials = [
  "const fs = require('node:fs');",
  "const { spawnSync } = require('node:child_process');",
  "const directory = fs.mkdtempSync('/tmp/track-b-');",
  "const file = directory + '/credentials.json';",
  'try {',
  "  fs.writeFileSync(file, fs.readFileSync(0), { mode: 0o600 });",
  "  const result = spawnSync('n8n', ['import:credentials', '--input=' + file], { stdio: ['ignore', 'inherit', 'inherit'] });",
  '  process.exitCode = result.status ?? 1;',
  '} finally {',
  '  fs.rmSync(directory, { recursive: true, force: true });',
  '}',
].join('\n');

async function bootstrap(config) {
  const bundle = loadPackage(path.join(config.output, 'paquete'), config.profile);
  const outputWorkflows = path.join(config.output, 'workflows');
  const workflowJson = JSON.stringify(renderWorkflows(config, bundle), null, 2) + '\n';
  fs.writeFileSync(path.join(outputWorkflows, 'track-b.json'), workflowJson);
  compose(config, ['up', '-d', '--wait', '--wait-timeout', '150']);
  migrateAndImport(config, bundle);
  const credentials = [
    { ...postgresCredential, type: 'postgres', data: config.pg },
    { ...installationCredential, type: 'httpBasicAuth', data: config.installation },
  ];
  compose(config, ['exec', '-T', 'n8n', 'node', '-e', importCredentials], { input: JSON.stringify(credentials) });
  compose(config, ['exec', '-T', 'n8n', 'n8n', 'import:workflow', '--input=/workflows/track-b.json']);
  for (const workflow of renderWorkflows(config, bundle)) {
    compose(config, ['exec', '-T', 'n8n', 'n8n', 'publish:workflow', '--id=' + workflow.id]);
  }
  compose(config, ['restart', 'n8n']);
  await waitForWebhook(config);
  console.log('Arranque completo (' + config.profile + '), paquete ABI v1 SHA-256 ' + bundle.digest);
}

async function waitForWebhook(config) {
  for (let attempt = 0; attempt < 35; attempt += 1) {
    try {
      const response = await fetch(config.localN8n + '/salud', { signal: AbortSignal.timeout(2500) });
      if ([200, 503].includes(response.status)) return;
    } catch (error) {
      if (!(error instanceof TypeError) && error.name !== 'TimeoutError') throw error;
    }
    await sleep(1000);
  }
  throw new Error('n8n no registró el webhook de producción /salud.');
}

async function test(config) {
  const installed = loadPackage(path.join(config.output, 'paquete'), config.profile);
  const installedCount = psql(config, "SELECT count(*) FROM app.banco_version WHERE vigente AND digest = " + sqlString(installed.digest) + ";\n");
  assert.equal(installedCount, '1', 'El banco verificado debe ser el vigente en PostgreSQL.');
  assert.equal(psql(config, 'SELECT 1;\n'), '1');
  console.log('SQL: conexión y banco vigente correctos.');
  dbTests(config);
  console.log('SQL: escenarios §8.3, idempotencia, concurrencia y restricciones verificados.');

  const expected = { n8n: 'ok', postgres: 'ok', ollama: 'ok', semaforo: 'verde' };
  const health = await fetch(config.localN8n + '/salud', { signal: AbortSignal.timeout(8000) });
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), expected);
  // Basic Auth de instalación en la URL de producción, sin crear datos: sin credencial 401, con credencial 422.
  const { user, password } = config.installation;
  const authorization = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  const sinCredencial = await fetch(config.localN8n + '/clases', { method: 'POST', body: '{}',
    headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000) });
  assert.equal(sinCredencial.status, 401);
  const conCredencial = await fetch(config.localN8n + '/clases', { method: 'POST', body: '{}',
    headers: { 'content-type': 'application/json', authorization }, signal: AbortSignal.timeout(8000) });
  assert.equal(conCredencial.status, 422);
  console.log('n8n: webhooks de producción y credenciales verificados.');

  if (config.profile === 'mock') {
    const { chatRequest, chatResponse } = await import('./fixtures/ollama-mock.mjs');
    const probe = [
      "const fs = require('node:fs');",
      "const { origin, chat } = JSON.parse(fs.readFileSync(0, 'utf8'));",
      'Promise.all([',
      "  fetch(origin + '/api/tags', { signal: AbortSignal.timeout(2500) }),",
      "  fetch(origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' },",
      '    body: JSON.stringify(chat), signal: AbortSignal.timeout(2500) }),',
      ']).then(responses => Promise.all(responses.map(async r => ({ status: r.status, body: await r.json() }))))',
      ".then(results => console.log(JSON.stringify(results))).catch(error => { console.error(error.message); process.exitCode = 1; });",
    ].join('\n');
    const observed = JSON.parse(compose(config, ['exec', '-T', 'n8n', 'node', '-e', probe],
      { input: JSON.stringify({ origin: config.ollamaOrigin, chat: chatRequest }), quiet: true }));
    assert.deepEqual(observed, [
      { status: 200, body: { models: [{ name: model }] } },
      { status: 200, body: chatResponse },
    ]);
    console.log('Ollama mock: GET /api/tags y POST /api/chat verificados desde el contenedor n8n.');
    await e2e(config, { caso: 'todo' });
  }
}

// E2E de caja negra por los webhooks de producción (crea clases sintéticas propias).
async function e2e(config, options) {
  const args = [path.join(root, 'tools', 'tests', 'e2e-webhooks.mjs'), '--base', config.localN8n,
    '--usuario', config.installation.user, '--clave', config.installation.password, '--caso', options.caso ?? 'todo'];
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw new Error('El E2E por webhooks falló (código ' + result.status + ').');
}

// Valida los servicios desde el consumidor: salud de n8n/PG/Ollama por la URL pública configurada.
async function health(config) {
  const url = config.webhookBase + '/salud';
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const body = await response.json();
  console.log(url + ' -> ' + response.status + ' ' + JSON.stringify(body));
  if (response.status !== 200 || body.semaforo !== 'verde') throw new Error('Salud no verde: ' + body.semaforo);
}

function parseArguments(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 2) {
    const [flag, value] = [rest[index], rest[index + 1]];
    if (!flag?.startsWith('--') || value === undefined || value.startsWith('--')) throw new Error('Argumento inválido: ' + flag);
    options[flag.slice(2)] = value;
  }
  const allowed = { prepare: ['profile'], bootstrap: ['profile'], test: ['profile'], e2e: ['profile', 'caso'], health: ['profile'],
    migrate: ['profile', 'database-url', 'psql'], 'test-db': ['profile', 'database-url', 'psql'] };
  if (!allowed[command] || !['mock', 'real'].includes(options.profile) ||
      Object.keys(options).some((name) => !allowed[command].includes(name))) {
    throw new Error([
      'Uso: node tools/track-b.mjs prepare|bootstrap|test|health --profile mock|real',
      '     node tools/track-b.mjs e2e --profile mock|real [--caso todo|cierre18|pistas]',
      '     node tools/track-b.mjs migrate|test-db --profile mock|real [--database-url postgresql://…] [--psql docker|local]',
    ].join('\n'));
  }
  return { command, options };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const { command, options } = parseArguments(process.argv.slice(2));
    const config = configuration(options.profile);
    const handlers = { prepare, bootstrap, test, migrate, 'test-db': testDb, e2e, health };
    await handlers[command](config, options);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
