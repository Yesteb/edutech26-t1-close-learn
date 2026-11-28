import { existsSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cargarP1 } from '../ia/cargar.mjs'
import { cargarBanco } from '../banco/cargar.mjs'

const raiz = fileURLToPath(new URL('../../', import.meta.url))

// CONTRACTS.md §2: cada máquina crea su propio .env ignorado por git. No sobreescribe
// variables ya presentes en el entorno del proceso (p. ej. las que inyecta el CI).
function cargarEnv(env) {
  const ruta = raiz + '.env'
  if (!existsSync(ruta)) return
  for (const linea of readFileSync(ruta, 'utf8').split('\n')) {
    const limpia = linea.trim()
    if (!limpia || limpia.startsWith('#')) continue
    const igual = limpia.indexOf('=')
    if (igual === -1) continue
    const clave = limpia.slice(0, igual).trim()
    const valor = limpia.slice(igual + 1).trim().replace(/^["']|["']$/g, '')
    if (env[clave] === undefined) env[clave] = valor
  }
}

function contextoDeDemo(banco) {
  const base = banco.catalogo('CAT-TIRAS')
  const destreza = banco.destrezas()[0]
  const ceFr01 = banco.conceptos().find(c => c.ce_id === 'CE-FR-01')
  const contexto = {
    area: 'Matemática', destreza_codigo: destreza.codigo, texto_destreza: destreza.texto,
    ce_id: 'CE-FR-01', descripcion_ce: ceFr01.descripcion, ejemplo_error: '2/5',
    n_patron: 10, n_total: 20, paso: 1, minutos: base.minutos, materiales: [...base.materiales],
  }
  return { contexto, base }
}

async function sondearSalud(baseUrl, modelo) {
  const controlador = new AbortController()
  const limite = setTimeout(() => controlador.abort(), 2000)
  try {
    const respuesta = await fetch(baseUrl + '/api/tags', { signal: controlador.signal })
    clearTimeout(limite)
    if (!respuesta.ok) return { ok: false, motivo: 'HTTP_' + respuesta.status }
    const datos = await respuesta.json()
    const presente = (datos.models ?? []).some(m => m.name === modelo)
    return { ok: presente, motivo: presente ? null : 'MODELO_NO_LISTADO' }
  } catch (error) {
    clearTimeout(limite)
    return { ok: false, motivo: error.name === 'AbortError' ? 'OLLAMA_TIMEOUT' : 'PC2_SIN_RED' }
  }
}

async function llamarOllama(baseUrl, cuerpo, validarE1, contexto, base, msRestantes) {
  const controlador = new AbortController()
  const limite = setTimeout(() => controlador.abort(), Math.max(1, Math.min(msRestantes, 90_000)))
  const inicio = Date.now()
  try {
    const respuesta = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: controlador.signal,
    })
    clearTimeout(limite)
    const latenciaMs = Date.now() - inicio
    if (!respuesta.ok) return { ok: false, error: 'HTTP_' + respuesta.status, latenciaMs }
    const sobre = await respuesta.json()
    if (!sobre.done) return { ok: false, error: 'RESPUESTA_INCOMPLETA', latenciaMs }
    let data
    try {
      data = JSON.parse(sobre.message.content)
    } catch {
      return { ok: false, error: 'JSON_INVALIDO', latenciaMs }
    }
    const validacion = validarE1(data, contexto, base)
    const evalCount = sobre.eval_count ?? null
    const evalDuracionNs = sobre.eval_duration ?? null
    const tokensPorSegundo = evalCount && evalDuracionNs ? Number((evalCount / (evalDuracionNs / 1e9)).toFixed(1)) : null
    return { ok: true, latenciaMs, tokensPorSegundo, evalCount, validacion, data }
  } catch (error) {
    clearTimeout(limite)
    return { ok: false, error: error.name === 'AbortError' ? 'OLLAMA_TIMEOUT' : 'PC2_SIN_RED', latenciaMs: Date.now() - inicio }
  }
}

export async function verifyModel({ env = process.env, log = console.log, now = () => new Date().toISOString() } = {}) {
  cargarEnv(env)
  const { construirP1, validarE1 } = cargarP1()
  const banco = cargarBanco()
  const { contexto, base } = contextoDeDemo(banco)
  const { system, user, schema } = construirP1(contexto, base)

  const modelo = env.OLLAMA_MODEL || 'qwen3:4b-instruct-2507-q4_K_M'
  const baseUrl = (env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '')
  const cuerpo = {
    model: modelo,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    format: schema,
    stream: false,
    think: false,
    keep_alive: '30m',
    options: { temperature: 0.2, num_ctx: 4096, num_predict: 500, seed: 42 },
  }

  const presupuestoMs = 55_000
  const inicioTotal = Date.now()
  log('Modelo: ' + modelo)
  log('OLLAMA_BASE_URL: ' + baseUrl)

  const salud = await sondearSalud(baseUrl, modelo)
  log('Salud de Ollama (/api/tags): ' + (salud.ok ? 'ok' : 'caido (' + salud.motivo + ')'))

  const resultado = { ts: now(), modelo, baseUrl, salud, fria: null, caliente: null }
  if (salud.ok) {
    resultado.fria = await llamarOllama(baseUrl, cuerpo, validarE1, contexto, base, presupuestoMs - (Date.now() - inicioTotal))
    log('Llamada fría: ' + describir(resultado.fria))
    resultado.caliente = await llamarOllama(baseUrl, cuerpo, validarE1, contexto, base, presupuestoMs - (Date.now() - inicioTotal))
    log('Llamada caliente: ' + describir(resultado.caliente))
  } else {
    log('Se omiten las llamadas de medición: Ollama no está disponible en este nodo. ' +
      'Esto es esperado en un entorno de desarrollo sin `ollama serve` corriendo; ' +
      'ejecutar este comando en el nodo de Julio con el modelo precalentado para medir T-06 real.')
  }

  registrar(resultado)
  return resultado
}

function describir(llamada) {
  if (!llamada.ok) return 'falló (' + llamada.error + ', ' + llamada.latenciaMs + ' ms)'
  return llamada.latenciaMs + ' ms, ' + (llamada.tokensPorSegundo ?? '?') + ' tok/s, validador ' +
    (llamada.validacion.ok ? 'OK' : 'FALLÓ: ' + llamada.validacion.errores.join('; '))
}

function registrar(resultado) {
  const dir = raiz + 'docs/julio/'
  mkdirSync(dir, { recursive: true })
  appendFileSync(dir + 'verify-model.log.jsonl', JSON.stringify(resultado) + '\n', 'utf8')
}
