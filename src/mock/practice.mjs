import { cargarBanco } from '../banco/cargar.mjs'
import { cargarMotor } from '../motor/cargar.mjs'

const banco = cargarBanco()
const { calificar } = cargarMotor()

export const adaptationDefaults = Object.freeze({
  menos_items: false, mas_tiempo: false, voz: false, letra_grande: false, alto_contraste: false,
})

export function newRecord(adaptations = adaptationDefaults) {
  return { adaptations: { ...adaptationDefaults, ...adaptations }, results: [], attempts: [],
    revision: 0, index: 0, step: 0, help: 0, hintAt: null, hint: null, twin: false,
    itemHelp: 0 }
}

export function assignedItems(form, adaptations = adaptationDefaults, area) {
  return banco.itemsAsignables(form, area).slice(0, adaptations.menos_items ? 2 : 3)
}

export const pasosDe = itemId => banco.pasosDe(itemId)
const textoDe = textoId => (textoId ? banco.banco.textos.find(t => t.texto_id === textoId) ?? null : null)
export const textoDeItem = item => textoDe(item?.texto_id)

export function publicStep({ paso_id, orden, enunciado, razones, opciones }) {
  return { paso_id, orden, enunciado, razones, opciones: opciones ?? [] }
}

export function target(record, form, area) {
  const original = assignedItems(form, record.adaptations, area)[record.index]
  const active = original ? (record.twin ? banco.gemeloDe(original.item_id) : original) : undefined
  const step = active ? pasosDe(active.item_id)[record.step] : undefined
  return { original, active, step }
}

// "Insignias solo por resolución sin ayuda" (PLAN_JULIO A6), contadas por destreza: se otorga
// cuando TODOS los ítems asignados de esa destreza quedaron correctos y sin ninguna pista.
function insigniasDe(cls, record, form) {
  const asignados = assignedItems(form, record.adaptations, cls.area)
  const esperadosPorDestreza = new Map()
  for (const item of asignados) {
    const destreza = banco.item(item.item_id)?.destreza_codigo
    esperadosPorDestreza.set(destreza, (esperadosPorDestreza.get(destreza) ?? 0) + 1)
  }
  const logradosPorDestreza = new Map()
  for (const resultado of record.results) {
    const destreza = banco.item(resultado.item_id)?.destreza_codigo
    if (resultado.correct && resultado.help === 0) {
      logradosPorDestreza.set(destreza, (logradosPorDestreza.get(destreza) ?? 0) + 1)
    }
  }
  const insignias = []
  for (const [destreza, esperados] of esperadosPorDestreza) {
    if (esperados > 0 && logradosPorDestreza.get(destreza) === esperados) insignias.push('INSIGNIA-' + destreza)
  }
  return insignias
}

const iso = time => new Date(time).toISOString()
export const deadline = (cls, record) => cls.opened === null ? null :
  cls.opened + (record.adaptations.mas_tiempo ? 15 : 10) * 60_000

export function state(cls, record, form) {
  const { active, step } = target(record, form, cls.area)
  return {
    revision: record.revision,
    modo: form === 'A' ? 'practica' : 'cierre',
    actual: active ? { item_id: active.item_id, enunciado: active.enunciado, paso: publicStep(step),
      texto: textoDe(active.texto_id) } : null,
    fase: active ? (record.twin ? 'gemelo' : 'paso') : 'fin',
    items_asignados: assignedItems(form, record.adaptations, cls.area).length,
    items_terminados: record.results.length,
    sin_ayuda: record.results.filter(result => result.correct && result.help === 0).length,
    pista: record.hint,
    solucion_disponible_desde: record.help === 3 ? iso(record.hintAt + 8000) : null,
    vence_en: form === 'B' ? iso(deadline(cls, record)) : null,
    adaptaciones: record.adaptations,
    insignias: insigniasDe(cls, record, form),
  }
}

export class MockError extends Error {
  constructor(status, code, message, retry = false) {
    super(message)
    this.status = status
    this.code = code
    this.retry = retry
  }
}

export function conflict(code = 'ACCION_NO_PERMITIDA', message = 'Acción no permitida.') {
  throw new MockError(409, code, message)
}

export function invalid(message = 'Revisa los campos.') {
  throw new MockError(422, 'CAMPO_INVALIDO', message)
}

// Validación de forma (API, antes de invocar al motor puro). El motor (src/motor/motor.js)
// no valida forma: recibe entradas ya saneadas y solo decide corrección/CE (CONTRACTS.md §3).
function formatoValido(paso, entrada) {
  const tipo = paso.tolerancia.tipo
  if (tipo === 'entero') return /^\d+$/.test(entrada) || /^\d+\/[1-9]\d*$/.test(entrada)
  if (tipo === 'par_ordenado') {
    const partes = entrada.split(',').map(parte => parte.trim())
    return partes.length === 2 && partes.every(parte => /^\d+\/[1-9]\d*$/.test(parte))
  }
  if (tipo === 'fraccion_exacta' || tipo === 'fraccion_equivalente') return /^\d+\/[1-9]\d*$/.test(entrada)
  if (tipo === 'opcion') return (paso.opciones ?? []).some(opcion => opcion.id === entrada)
  return false
}

function calificarRespuesta(paso, respuesta, razon) {
  if (typeof respuesta !== 'string' || !paso.razones.some(opcion => opcion.id === razon)) invalid()
  const entrada = respuesta.trim()
  if (!formatoValido(paso, entrada)) invalid()
  return calificar(paso, respuesta, razon)
}

// Convención del banco: el último elemento de `razones` es la razón pedagógicamente correcta
// (CONTRACTS.md §3.1); se usa solo para sembrar fixtures sintéticas, nunca para calificar.
const razonCorrecta = paso => paso.razones.at(-1).id

function advance(record, item, step, correct, finish = false) {
  record.help = 0
  record.hint = null
  record.hintAt = null
  record.twin = false
  if (finish || step.orden === pasosDe(item.item_id).length) {
    record.results.push({ correct, help: record.itemHelp, item_id: item.item_id })
    record.index++
    record.step = 0
    record.itemHelp = 0
  } else {
    record.step++
  }
}

export function applyAttempt(cls, record, form, body, origin, time) {
  const { original, active, step } = target(record, form, cls.area)
  if (!Number.isInteger(body.revision) || typeof body.paso_id !== 'string') invalid()
  if (body.revision !== record.revision || (step && body.paso_id !== step.paso_id)) {
    conflict('REVISION_OBSOLETA', 'Recarga el paso.')
  }
  if (form === 'B' && time >= deadline(cls, record)) {
    throw new MockError(410, 'PRACTICA_CERRADA', 'La práctica cerró.')
  }
  if (!active) conflict()
  const ready = record.hintAt !== null && time >= record.hintAt + 8000
  const exposeHint = () => {
    record.help++
    record.hintAt = time
    const pista = banco.pistasDe(step.paso_id)[record.help - 1]
    record.hint = { nivel: pista.nivel, texto: pista.texto, parrafo_ref: pista.parrafo_ref }
    record.itemHelp = Math.max(record.itemHelp, record.help)
  }
  const action = body.accion
  let correcta = null
  let ce_id = null
  let solucion = null
  let pista = null
  if (action === 'responder') {
    const { respuesta, razon } = body
    const verdict = calificarRespuesta(step, respuesta, razon)
    correcta = verdict.correcta
    ce_id = verdict.ce_id
    const twin = record.twin
    if (form === 'B') {
      advance(record, original, step, correcta)
    } else if (correcta) {
      advance(record, original, step, true)
    } else if (!twin) {
      if (record.help === 0 || (record.help < 3 && ready)) exposeHint()
      pista = record.hint
    }
    if (!twin) {
      record.attempts.push({ item_id: original.item_id, paso_id: step.paso_id, ce_id, correcta,
        pista_nivel: pista?.nivel ?? 0, origen: origin, ts: iso(time) })
    }
  } else {
    if (form === 'B' || record.twin || 'respuesta' in body || 'razon' in body) conflict()
    switch (action) {
      case 'otra_pista':
        if (!record.help || record.help === 3) conflict()
        if (!ready) conflict('PISTA_TEMPRANA', 'Espera antes de pedir otra pista.')
        exposeHint()
        pista = record.hint
        break
      case 'ver_solucion':
        if (record.help !== 3) conflict()
        if (!ready) conflict('PISTA_TEMPRANA', 'Espera antes de ver la solución.')
        solucion = step.solucion
        record.twin = true
        record.itemHelp = 4
        record.help = 0
        record.hintAt = null
        record.hint = null
        break
      case 'finalizar_sin_resolver':
        advance(record, original, step, false, true)
        break
      default:
        invalid()
    }
    record.attempts.push({ item_id: original.item_id, paso_id: step.paso_id, ce_id, correcta,
      pista_nivel: pista?.nivel ?? 0, origen: origin, ts: iso(time) })
  }
  record.revision++
  return { correcta, ce_id, pista, solucion, estado: state(cls, record, form) }
}

export function seedRecord(cls, form, { numero, errors, complete = true }, time) {
  const record = newRecord(cls.adaptations.get(numero))
  for (const item of assignedItems(form, record.adaptations, cls.area)) {
    for (const step of pasosDe(item.item_id)) {
      const error = errors.find(entry => entry.item_id === item.item_id && (entry.orden ?? 1) === step.orden)
      const respond = (respuesta, razon) => applyAttempt(cls, record, form, {
        paso_id: step.paso_id, revision: record.revision, accion: 'responder', respuesta, razon,
      }, 'clase', time)
      if (error) respond(error.respuesta, error.razon)
      if (!error || form === 'A') respond(step.respuesta_esperada, razonCorrecta(step))
      if (!complete) return record
    }
  }
  return record
}

export function capture(cls, record, form, rows, time) {
  const selected = assignedItems(form, record.adaptations, cls.area)
  const expected = selected.flatMap(item => pasosDe(item.item_id))
  if (!Array.isArray(rows) || rows.length !== expected.length ||
      rows.some(row => !row || typeof row !== 'object') ||
      new Set(rows.map(row => row.paso_id)).size !== expected.length) invalid()
  for (const item of selected) {
    let correct = true
    for (const step of pasosDe(item.item_id)) {
      const row = rows.find(entry => entry.paso_id === step.paso_id)
      if (!row) invalid()
      const verdict = calificarRespuesta(step, row.respuesta, row.razon)
      correct = form === 'B' ? verdict.correcta : correct && verdict.correcta
      record.attempts.push({ item_id: item.item_id, paso_id: step.paso_id, ...verdict,
        pista_nivel: 0, origen: 'papel', ts: iso(time) })
    }
    record.results.push({ correct, help: 0, item_id: item.item_id })
  }
  record.index = selected.length
  record.revision = expected.length
  return expected.length
}

function classify(record) {
  if (!record.results.length) return 'sin_resolver'
  if (record.results.some(result => result.help === 4)) return 'con_solucion'
  if (record.results.some(result => !result.correct)) return 'sin_resolver'
  return record.results.some(result => result.help) ? 'con_pistas' : 'sin_ayuda'
}

export function panelFor(cls, salud) {
  const a = [...cls.records.A].filter(([, record]) => record.attempts.length > 0)
  const numbers = new Set([...a.map(([number]) => number), ...cls.records.B.keys()])
  const ayuda = { sin_ayuda: 0, con_pistas: 0, con_solucion: 0, sin_resolver: 0, por_nivel: [0, 0, 0] }
  const comparacion = { pares: 0, solo_a: 0, solo_b: 0, parciales: 0, antes: 0, despues: 0,
    total_a: 0, total_b: 0, delta_pp: null }
  const patterns = new Map()
  let con_patron = 0
  for (const [, record] of a) {
    ayuda[classify(record)]++
    const itemIds = new Map()
    const stepsByCe = new Map()
    const hintByStep = new Map()
    for (const { item_id, paso_id, ce_id, correcta, pista_nivel } of record.attempts) {
      if (pista_nivel) hintByStep.set(paso_id, pista_nivel)
      if (correcta && hintByStep.has(paso_id)) {
        ayuda.por_nivel[hintByStep.get(paso_id) - 1]++
        hintByStep.delete(paso_id)
      }
      if (ce_id) {
        if (!itemIds.has(ce_id)) itemIds.set(ce_id, new Set())
        if (!stepsByCe.has(ce_id)) stepsByCe.set(ce_id, new Set())
        itemIds.get(ce_id).add(item_id)
        stepsByCe.get(ce_id).add(paso_id)
      }
    }
    let patterned = false
    for (const [ce, distinct] of itemIds) {
      if (distinct.size < 2) continue
      patterned = true
      if (!patterns.has(ce)) patterns.set(ce, { count: 0, steps: [0, 0, 0] })
      const pattern = patterns.get(ce)
      pattern.count++
      for (const stepId of stepsByCe.get(ce)) pattern.steps[Number(stepId.at(-1)) - 1]++
    }
    if (patterned) con_patron++
  }
  for (const number of numbers) {
    const left = cls.records.A.get(number)
    const right = cls.records.B.get(number)
    const full = record => record && record.results.length === (record.adaptations.menos_items ? 2 : 3)
    if (full(left) && full(right)) {
      comparacion.pares++
      comparacion.total_a += left.results.length
      comparacion.total_b += right.results.length
      comparacion.antes += left.results.filter(result => result.correct && !result.help).length
      comparacion.despues += right.results.filter(result => result.correct).length
    } else {
      if (full(left)) comparacion.solo_a++
      if (full(right)) comparacion.solo_b++
      if ([left, right].some(record => record?.attempts.length && !full(record))) comparacion.parciales++
    }
  }
  const round = value => Math.round(value * 10) / 10
  if (comparacion.pares) {
    comparacion.delta_pp = round(100 * (comparacion.despues / comparacion.total_b - comparacion.antes / comparacion.total_a))
  }
  const dominant = [...patterns].sort(([idA, x], [idB, y]) => y.count - x.count || idA.localeCompare(idB))[0]
  const n = a.length
  return {
    clase_id: cls.id, destreza_codigo: cls.destreza, datos_ficticios: true,
    practicaron: n, con_patron, porcentaje: n ? round(100 * con_patron / n) : null,
    ce_id: dominant?.[0] ?? null, paso_frecuente: dominant ? dominant[1].steps.indexOf(Math.max(...dominant[1].steps)) + 1 : null,
    datos_insuficientes: n < 10, ayuda,
    adaptaciones_activas: [...cls.adaptations.values()].filter(value => Object.values(value).some(Boolean)).length,
    comparacion, actividad: cls.activity, salud,
  }
}
