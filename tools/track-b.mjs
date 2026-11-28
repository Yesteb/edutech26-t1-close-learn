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
const healthId = 'TrackBSaludW6001';
const packageId = 'TrackBPaqueteABI';
const postgresCredential = { id: 'TrackBPostgres01', name: 'Track B · PostgreSQL' };
const installationCredential = { id: 'TrackBBasicAuth1', name: 'Track B · Instalación docente' };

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
  required('SAL');
  const hostPort = Number(process.env.TRACK_B_HOST_PORT ?? 5678);
  if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) {
    throw new Error('TRACK_B_HOST_PORT debe ser un puerto válido.');
  }
  const bindAddress = process.env.TRACK_B_BIND_ADDRESS || '127.0.0.1';
  const smokeHost = bindAddress === '0.0.0.0' ? '127.0.0.1' : bindAddress;
  return {
    profile, envFile, webhookOrigin: webhook.origin + '/', webhookBase: webhook.href, ollamaOrigin,
    localN8n: 'http://' + smokeHost + ':' + hostPort + '/webhook',
    pg, installation: { user, password },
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

function renderWorkflows(config, bundle) {
  const health = JSON.parse(read('n8n', 'w6-salud.json'));
  health.nodes.find(({ name }) => name === 'Sonda Ollama').parameters.url = config.ollamaOrigin + '/api/tags';
  const state = health.nodes.find(({ name }) => name === 'Estado');
  state.parameters.jsCode = state.parameters.jsCode.replace('__OLLAMA_MODEL__', JSON.stringify(model));

  const pedagogy = JSON.parse(read('n8n', 'paquete-abi.json'));
  const code = pedagogy.nodes.find(({ name }) => name === 'Funciones del paquete');
  code.parameters.jsCode = ['motor.js', 'vistas.js', 'p1.js'].map((name) => bundle.files[name].toString('utf8')).join('\n\n') + `
// Estas funciones se insertan al ensamblar. El input aporta únicamente datos.
return $input.all().map(({ json }) => {
  switch (json.operacion) {
    case 'calificar': return { json: calificar(json.paso, json.respuesta, json.razon) };
    case 'render': return { json: { html: render(json.vista, json.modelo, __WEBHOOK_BASE__) } };
    case 'construirP1': return { json: construirP1(json.contexto, json.base) };
    case 'validarE1': return { json: validarE1(json.data, json.contexto, json.base) };
    default: throw new Error('Operación ABI desconocida.');
  }
});
`.replace('__WEBHOOK_BASE__', JSON.stringify(config.webhookBase));
  return [health, pedagogy];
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

function psql(config, input) {
  return compose(config, ['exec', '-T', 'postgres', 'sh', '-ec',
    'PGCONNECT_TIMEOUT=3 psql "$DATABASE_URL" -XqAt -v ON_ERROR_STOP=1'], { input, quiet: true });
}

function migrateAndImport(config, bundle) {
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
  psql(config, [
    'BEGIN;',
    'SET LOCAL standard_conforming_strings = on;',
    'SELECT pg_advisory_xact_lock(603267855);',
    read('data', 'init.sql'),
    ...migrations,
    'SELECT app.importar_banco(' + sqlString(bundle.digest) + ', ' + sqlString(config.profile) + ', ' +
      sqlString(JSON.stringify(bundle.banco)) + '::jsonb);',
    'COMMIT;',
  ].join('\n') + '\n');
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
  compose(config, ['exec', '-T', 'n8n', 'n8n', 'publish:workflow', '--id=' + healthId]);
  compose(config, ['exec', '-T', 'n8n', 'n8n', 'publish:workflow', '--id=' + packageId]);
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
  const installedCount = psql(config, "SELECT count(*) FROM app.banco_version WHERE digest = " + sqlString(installed.digest) + ";\n");
  assert.equal(installedCount, '1', 'El banco verificado debe estar en PostgreSQL.');
  assert.equal(psql(config, 'SELECT 1;\n'), '1');
  console.log('SQL: conexión y banco instalado correctos.');

  const expected = { n8n: 'ok', postgres: 'ok', ollama: 'ok', semaforo: 'verde' };
  const health = await fetch(config.localN8n + '/salud', { signal: AbortSignal.timeout(8000) });
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), expected);
  const privateUrl = config.localN8n + '/b1/salud-instalacion';
  const unauthenticated = await fetch(privateUrl, { signal: AbortSignal.timeout(8000) });
  assert.equal(unauthenticated.status, 401);
  const { user, password } = config.installation;
  const authorization = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  const authenticated = await fetch(privateUrl, { headers: { authorization }, signal: AbortSignal.timeout(8000) });
  assert.equal(authenticated.status, 200);
  assert.deepEqual(await authenticated.json(), expected);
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
  }
}

try {
  const [command, flag, profile, ...extra] = process.argv.slice(2);
  if (!['prepare', 'bootstrap', 'test'].includes(command) || flag !== '--profile' ||
      !['mock', 'real'].includes(profile) || extra.length) {
    throw new Error('Uso: node tools/track-b.mjs prepare|bootstrap|test --profile mock|real');
  }
  const config = configuration(profile);
  await { prepare, bootstrap, test }[command](config);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
