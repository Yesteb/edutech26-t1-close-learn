import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { cargarBanco } from '../banco/cargar.mjs'
import { activityContent, baseContent, profiles, seedFor } from './fixtures.mjs'
import { page } from './pages.mjs'
import {
  adaptationDefaults, applyAttempt, assignedItems, capture, conflict, deadline, invalid,
  MockError, newRecord, panelFor, pasosDe, publicStep, seedRecord, state, textoDeItem,
} from './practice.mjs'

const banco = cargarBanco()
const demoClass = '11111111-1111-4111-8111-111111111111'
const demoPractice = '22222222-2222-4222-8222-222222222222'
const demoActivity = '33333333-3333-4333-8333-333333333333'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const duration = 12 * 60 * 60_000
const unknown = () => { throw new MockError(404, 'NO_EXISTE', 'No existe el recurso.') }
const denied = () => { throw new MockError(403, 'FUERA_DE_ALCANCE', 'Acceso fuera de alcance.') }
const unauthenticated = () => { throw new MockError(401, 'SIN_ACCESO', 'Ingresa con una credencial vigente.') }
const closed = () => { throw new MockError(410, 'PRACTICA_CERRADA', 'La práctica cerró.') }
const jsonError = () => { throw new MockError(400, 'JSON_INVALIDO', 'Envía un objeto JSON válido.') }
const date = time => new Date(time).toISOString()
const canonical = value => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}
const response = (status, model) => ({ status, model })
const ok = model => response(200, model)
const html = (kind, model, token) => ({ status: 200, model, kind, token })

async function readBody(req, form) {
  let raw = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 65_536) jsonError()
  }
  const parsed = form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) jsonError()
  return parsed
}

function makeClass(fields, time, demo = false) {
  return {
    id: demo ? demoClass : randomUUID(), area: fields.area, destreza: fields.destreza_codigo,
    n: fields.n_estudiantes, minutes: fields.minutos_refuerzo, materials: fields.materiales,
    token: demo ? 'demo-docente' : randomUUID(), expires: time + duration,
    codes: demo ? { A: 'K7M3A', B: 'K7M3B' } : {},
    practices: { A: demo ? demoPractice : randomUUID(), B: randomUUID() },
    records: { A: new Map(), B: new Map() }, adaptations: new Map(),
    activity: null, opened: null, sessions: new Map(),
  }
}

function makeActivity(cls, origin, version, seeded = false) {
  const source = origin === 'ia' ? activityContent : baseContent
  return {
    actividad_id: seeded ? demoActivity : randomUUID(), clase_id: cls.id, cat_id: 'CAT-TIRAS',
    fuente: 'Guía IES de fracciones', ce_id: 'CE-FR-01',
    contenido: { ...source, minutos: cls.minutes, materiales: [...cls.materials] },
    origen: origin, estado: seeded ? 'aprobada' : 'borrador', editada: false, version,
  }
}

function validateContent(data, previous, cls) {
  const limits = { titulo: 60, objetivo: 160, pregunta_cierre: 120 }
  const allowed = [...Object.keys(limits), 'pasos', 'minutos', 'materiales']
  if (!data || typeof data !== 'object' || Object.keys(data).length !== allowed.length ||
      !allowed.every(key => Object.hasOwn(data, key))) invalid()
  const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
  if (Object.entries(limits).some(([key, limit]) => !validText(data[key], limit)) ||
      data.minutos !== cls.minutes || !Array.isArray(data.materiales) || data.materiales.length > 5 ||
      !data.materiales.every(value => cls.materials.includes(value)) ||
      !Array.isArray(data.pasos) || data.pasos.length < 3 || data.pasos.length > 5 ||
      Math.abs(data.pasos.length - previous.pasos.length) > 1 ||
      !data.pasos.every(value => validText(value, 160))) invalid()
}

export function createMock({ profile = 'base19', now = Date.now, publicOrigin } = {}) {
  const classes = new Map()
  const codes = new Map()
  const credentials = new Map()
  const activities = new Map()
  const replays = new Map()
  let health
  let writeTimeout = false

  function addClass(cls) {
    classes.set(cls.id, cls)
    credentials.set(cls.token, { cls, role: 'teacher', expires: cls.expires })
    for (const form of ['A', 'B']) {
      if (!cls.codes[form]) {
        do {
          cls.codes[form] = [...randomBytes(5)].map(byte => alphabet[byte % alphabet.length]).join('')
        } while (codes.has(cls.codes[form]))
      }
      codes.set(cls.codes[form], { cls, form })
    }
    return cls
  }

  function reset(selected = 'base19') {
    if (!profiles.includes(selected)) throw new RangeError('Fixture desconocido: ' + selected)
    const seed = seedFor(selected)
    for (const map of [classes, codes, credentials, activities, replays]) map.clear()
    writeTimeout = false
    health = { n8n: 'ok', postgres: selected === 'sin_bd' ? 'caido' : 'ok',
      ollama: selected === 'sin_ia' ? 'caido' : 'ok',
      semaforo: selected === 'sin_bd' ? 'rojo' : selected === 'sin_ia' ? 'amarillo' : 'verde' }
    const time = now()
    const cls = addClass(makeClass({ area: 'Matemática', destreza_codigo: 'M.3.1.39',
      n_estudiantes: 20, minutos_refuerzo: 8, materiales: ['papel'] }, time, true))
    for (const { numero, ...adaptations } of seed.adaptations ?? []) cls.adaptations.set(numero, adaptations)
    if (seed.opened) {
      cls.opened = time
      cls.activity = makeActivity(cls, 'ia', 2, true)
      activities.set(cls.activity.actividad_id, cls)
    }
    for (const [form, group] of [['A', seed.a], ['B', seed.b]]) {
      for (const row of group) cls.records[form].set(row.numero, seedRecord(cls, form, row, time))
    }
  }

  const installation = req => {
    if (req.headers.authorization !== 'Basic ZGVtbzpkZW1v') {
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1]
      const actor = credentials.get(token)
      if (actor && now() < actor.expires) denied()
      unauthenticated()
    }
    return 'installation'
  }
  function authorize(req, url, wantsHtml, role, cls = null) {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] ??
      (wantsHtml && req.method === 'GET' ? url.searchParams.get('token') : null)
    const actor = credentials.get(token)
    if (!actor || now() >= actor.expires) unauthenticated()
    if (actor.role !== role || (cls && actor.cls !== cls)) denied()
    return { ...actor, token }
  }

  const getClass = id => classes.get(id) ?? unknown()
  const getCode = code => codes.get(code) ?? unknown()
  const rosterNumber = (cls, number) => {
    if (!Number.isInteger(number) || number < 1 || number > cls.n) invalid()
    return number
  }
  const classLinks = (cls, base) => ({
    clase_id: cls.id, practica_id: cls.practices.A, codigo: cls.codes.A,
    panel_url: base + '/panel/' + cls.id + '?token=' + cls.token, practica_url: base + '/p/' + cls.codes.A,
  })
  const projection = (cls, base) => ({
    codigo: cls.codes.B, practica_url: base + '/p/' + cls.codes.B, cierra_en: date(cls.opened + 600_000),
  })
  const current = (cls, id) => {
    if (cls.activity.actividad_id !== id) conflict('REVISION_OBSOLETA', 'Recarga la actividad.')
    return cls.activity
  }
  const pg = () => {
    if (health.postgres === 'caido') throw new MockError(503, 'PG_ERROR', 'Base de datos no disponible.', true)
  }
  function write(req, keyActor, path, body, operation) {
    const key = req.headers['idempotency-key']
    if (typeof key !== 'string' || !uuid.test(key)) invalid('Indica una clave de idempotencia UUID.')
    const id = JSON.stringify([path, keyActor, key.toLowerCase()])
    const binding = canonical(body)
    if (replays.has(id)) {
      const replay = replays.get(id)
      if (replay.binding !== binding) conflict('CLAVE_REUTILIZADA', 'Usa una clave nueva.')
      return replay.result
    }
    pg()
    if (writeTimeout) {
      writeTimeout = false
      throw new MockError(504, 'PLAZO_AGOTADO', 'La escritura no se confirmó.', true)
    }
    const result = structuredClone(operation())
    replays.set(id, { binding, result })
    return result
  }

  function createAssignment(body, base, time) {
    if (['grado', 'paralelo', 'destreza_codigo', 'docente_codigo'].some(key =>
      !['string', 'number'].includes(typeof body[key]) || !String(body[key]).trim()) ||
      !['Matemática', 'Lengua'].includes(body.area) ||
      banco.destreza(body.destreza_codigo)?.area !== body.area ||
      ![8, 10, 15].includes(body.minutos_refuerzo) ||
      !Array.isArray(body.materiales) || body.materiales.length > 5 ||
      !body.materiales.every(value => typeof value === 'string' && value.trim()) ||
      !Number.isInteger(body.n_estudiantes) || body.n_estudiantes < 1) invalid()
    return classLinks(addClass(makeClass(body, time)), base)
  }

  function route(req, url, body, base) {
    const path = url.pathname
    const method = req.method
    const get = method === 'GET'
    const wantsHtml = get && !req.headers.accept?.includes('application/json')
    const time = now()
    if (path === '/form/asignar-practica') {
      installation(req)
      if (get) return html('form', classLinks(getClass(demoClass), base))
      pg()
      const fields = { ...body, minutos_refuerzo: Number(body.minutos_refuerzo), n_estudiantes: Number(body.n_estudiantes),
        materiales: (body.materiales ?? '').split(',').map(value => value.trim()).filter(Boolean) }
      return html('assigned', createAssignment(fields, base, time))
    }
    const match = /^\/webhook\/([a-z]+)(?:\/([^/]+))?$/.exec(path)
    if (!match) unknown()
    const [, operation, id] = match
    const screen = (kind, model, token) => wantsHtml ? html(kind, model, token) : ok(model)
    if (operation === 'salud' && !id && get) return response(health.postgres === 'caido' ? 503 : 200, health)
    if (operation === 'clases' && !id && !get) {
      return write(req, installation(req), path, body, () => response(201, createAssignment(body, base, time)))
    }
    if (operation === 'p' && id && get) {
      const { cls, form } = getCode(id)
      const abierta = form === 'A' || (cls.opened !== null && time < cls.opened + 900_000 &&
        (time < cls.opened + 600_000 || [...cls.adaptations.values()].some(value => value.mas_tiempo)))
      return screen('practica', { codigo: id, area: cls.area, modo: form === 'A' ? 'practica' : 'cierre', abierta })
    }
    if (operation === 'sesion' && !id && !get) {
      if (typeof body.codigo !== 'string' || !/^[A-HJ-NP-Z2-9]{5}$/.test(body.codigo)) invalid()
      const { cls, form } = getCode(body.codigo)
      const numero = rosterNumber(cls, body.numero_lista)
      if (!['clase', 'casa'].includes(body.origen)) invalid()
      const actorId = cls.practices[form] + ':' + numero
      return write(req, actorId, path, body, () => {
        const record = cls.records[form].get(numero) ?? newRecord(cls.adaptations.get(numero))
        if (form === 'B' && (cls.opened === null || time >= deadline(cls, record))) closed()
        cls.records[form].set(numero, record)
        const previous = cls.sessions.get(actorId)
        const token = previous ?? (cls.id === demoClass && form === 'A' && numero === 4 ? 'demo-alumno-04' : randomUUID())
        cls.sessions.set(actorId, token)
        const origin = credentials.get(token)?.origin ?? body.origen
        credentials.set(token, { cls, form, numero, origin, role: 'student', expires: time + duration })
        return ok({ sesion: token, practica_id: cls.practices[form], estado: state(cls, record, form) })
      })
    }
    if (!id && ((operation === 'estado' && get) || (operation === 'intento' && !get))) {
      const actor = authorize(req, url, false, 'student')
      const { cls, form, numero } = actor
      const record = cls.records[form].get(numero)
      if (get) {
        pg()
        return ok(state(cls, record, form))
      }
      return write(req, cls.practices[form] + ':' + numero, path, body,
        () => ok(applyAttempt(cls, record, form, body, actor.origin, time)))
    }
    if (operation === 'captura' && !id && !get) {
      const actor = authorize(req, url, false, 'teacher')
      if (actor.cls.id !== body.clase_id) denied()
      const { cls, form } = getCode(body.codigo)
      if (cls !== actor.cls) denied()
      return write(req, actor.token, path, body, () => {
        const numero = rosterNumber(cls, body.numero_lista)
        if (cls.records[form].get(numero)?.attempts.length) conflict()
        const record = newRecord(cls.adaptations.get(numero))
        if (form === 'B' && (cls.opened === null || time >= deadline(cls, record))) closed()
        const count = capture(cls, record, form, body.respuestas, time)
        cls.records[form].set(numero, record)
        return ok({ guardados: count, origen: 'papel' })
      })
    }
    if (id && ['revision', 'aprobar'].includes(operation) && (get === (operation === 'revision'))) {
      const actor = authorize(req, url, wantsHtml, 'teacher')
      const cls = activities.get(id) ?? unknown()
      if (actor.cls !== cls) denied()
      if (get) {
        pg()
        return screen('revision', current(cls, id), actor.token)
      }
      return write(req, actor.token, path, body, () => {
        const activity = current(cls, id)
        if (!Number.isInteger(body.version)) invalid()
        if (body.version !== activity.version || activity.estado !== 'borrador') {
          conflict('REVISION_OBSOLETA', 'Recarga la actividad.')
        }
        validateContent(body.contenido, activity.contenido, cls)
        cls.activity = { ...activity, contenido: body.contenido, estado: 'aprobada',
          editada: canonical(activity.contenido) !== canonical(body.contenido), version: activity.version + 1 }
        return ok(cls.activity)
      })
    }
    if (!id) unknown()
    const teacherRoutes = get ? ['panel', 'proyeccion', 'papel', 'intentos'] : ['adaptaciones', 'refuerzo', 'cierre']
    if (!teacherRoutes.includes(operation)) unknown()
    const actor = authorize(req, url, wantsHtml, 'teacher')
    const cls = getClass(id)
    if (actor.cls !== cls) denied()
    if (get) {
      if (operation === 'panel') return screen('panel', panelFor(cls, health), actor.token)
      pg()
      if (operation === 'intentos') {
        return ok({ intentos: [...cls.records.A.values(), ...cls.records.B.values()].flatMap(record => record.attempts) })
      }
      if (operation === 'proyeccion') {
        if (cls.opened === null) conflict('REQUIERE_APROBACION', 'Abre un cierre aprobado.')
        return screen('proyeccion', projection(cls, base), actor.token)
      }
      const form = url.searchParams.get('forma') ?? 'A'
      if (!['A', 'B'].includes(form)) invalid()
      const number = url.searchParams.get('numero_lista')
      const adaptations = number === null ? undefined : cls.adaptations.get(rosterNumber(cls, Number(number)))
      const asignados = assignedItems(form, adaptations, cls.area)
      const texto = asignados.map(textoDeItem).find(Boolean) ?? null
      return screen('papel', { forma: form, items: asignados.map(item => ({
        item_id: item.item_id, enunciado: item.enunciado, pasos: pasosDe(item.item_id).map(publicStep),
      })), texto: texto ? { titulo: texto.titulo, parrafos: texto.parrafos } : null }, actor.token)
    }
    return write(req, actor.token, path, body, () => {
      if (operation === 'adaptaciones') {
        const number = rosterNumber(cls, body.numero_lista)
        if (Object.keys(adaptationDefaults).some(key => typeof body[key] !== 'boolean')) invalid()
        if (cls.records.A.has(number) || cls.records.B.has(number)) conflict()
        cls.adaptations.set(number, Object.fromEntries(Object.keys(adaptationDefaults).map(key => [key, body[key]])))
        return ok({ guardado: true })
      }
      if (operation === 'refuerzo') {
        if (!['proponer', 'regenerar', 'usar_base'].includes(body.accion)) invalid()
        const panel = panelFor(cls, health)
        if (body.accion === 'proponer' && (panel.datos_insuficientes || !panel.ce_id)) {
          conflict('DATOS_INSUFICIENTES', 'Todavía no hay un patrón con muestra suficiente.')
        }
        if (cls.activity?.estado === 'aprobada') conflict()
        if (body.accion === 'regenerar' && !cls.activity) conflict()
        const origin = health.ollama === 'caido' || body.accion === 'usar_base' ? 'plantilla' : 'ia'
        const activity = makeActivity(cls, origin, (cls.activity?.version ?? 0) + 1)
        cls.activity = activity
        activities.set(activity.actividad_id, cls)
        return response(201, { actividad_id: activity.actividad_id,
          revision_url: base + '/revision/' + activity.actividad_id + '?token=' + cls.token,
          origen: origin, estado: 'borrador' })
      }
      if (Object.keys(body).length) invalid()
      if (cls.activity?.estado !== 'aprobada') conflict('REQUIERE_APROBACION', 'Aprueba primero la actividad.')
      const status = cls.opened === null ? 201 : 200
      cls.opened ??= time
      return response(status, { practica_id: cls.practices.B, codigo: cls.codes.B,
        cierra_en: projection(cls, base).cierra_en, proyeccion_url: base + '/proyeccion/' + cls.id + '?token=' + cls.token })
    })
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.headers.origin) {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    const address = server.address()
    const root = publicOrigin ?? 'http://127.0.0.1:' + address.port
    const base = root + '/webhook'
    let result
    try {
      const url = new URL(req.url, root)
      if (!['GET', 'POST'].includes(req.method)) unknown()
      let body
      if (req.method === 'POST') {
        const form = url.pathname === '/form/asignar-practica'
        const type = req.headers['content-type']?.split(';')[0].toLowerCase()
        if (type !== (form ? 'application/x-www-form-urlencoded' : 'application/json')) jsonError()
        try { body = await readBody(req, form) } catch { jsonError() }
      }
      result = route(req, url, body, base)
      const output = result.kind ? page(result.kind, result.model, { base, token: result.token }) : JSON.stringify(result.model)
      res.writeHead(result.status, { 'Content-Type': (result.kind ? 'text/html' : 'application/json') + '; charset=utf-8' })
      res.end(output)
    } catch (error) {
      const known = error instanceof MockError
      if (!known) console.error('Error interno del mock:', error)
      if (error.status === 401 && (req.url === '/form/asignar-practica' ||
          (req.url === '/webhook/clases' && !req.headers.accept?.includes('application/json')))) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Mock Julio"')
      }
      res.writeHead(known ? error.status : 500, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { codigo: known ? error.code : 'ERROR_INTERNO',
        mensaje: known ? error.message : 'Error interno del mock.', reintentable: known && error.retry } }))
    }
  })
  reset(profile)
  return { server, reset, timeoutNextWrite() { writeTimeout = true } }
}
