import { items } from './fixtures.mjs'

export const adaptationDefaults = Object.freeze({
  menos_items: false, mas_tiempo: false, voz: false, letra_grande: false, alto_contraste: false,
})

export function newRecord(adaptations = adaptationDefaults) {
  return { adaptations: { ...adaptationDefaults, ...adaptations }, results: [], attempts: [],
    revision: 0, index: 0, step: 0, help: 0, hintAt: null, hint: null, twin: false,
    itemHelp: 0 }
}

export function assignedItems(form, adaptations = adaptationDefaults) {
  return [1, 2, 3].slice(0, adaptations.menos_items ? 2 : 3).map(number => items[form + number])
}

export function publicStep({ paso_id, orden, enunciado, razones, opciones }) {
  return { paso_id, orden, enunciado, razones, opciones }
}

export function target(record, form) {
  const original = assignedItems(form, record.adaptations)[record.index]
  const active = record.twin ? items['G-' + original.item_id] : original
  return { original, active, step: active?.pasos[record.step] }
}

const iso = time => new Date(time).toISOString()
export const deadline = (cls, record) => cls.opened === null ? null :
  cls.opened + (record.adaptations.mas_tiempo ? 15 : 10) * 60_000

export function state(cls, record, form) {
  const { active, step } = target(record, form)
  return {
    revision: record.revision,
    modo: form === 'A' ? 'practica' : 'cierre',
    actual: active ? { item_id: active.item_id, enunciado: active.enunciado, paso: publicStep(step), texto: null } : null,
    fase: active ? (record.twin ? 'gemelo' : 'paso') : 'fin',
    items_asignados: assignedItems(form, record.adaptations).length,
    items_terminados: record.results.length,
    sin_ayuda: record.results.filter(result => result.correct && result.help === 0).length,
    pista: record.hint,
    solucion_disponible_desde: record.help === 3 ? iso(record.hintAt + 8000) : null,
    vence_en: form === 'B' ? iso(deadline(cls, record)) : null,
    adaptaciones: record.adaptations,
    insignias: [],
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

function evaluate(step, answer, reason) {
  if (typeof answer !== 'string' || !step.razones.some(option => option.id === reason)) invalid()
  const input = answer.trim()
  const fraction = value => value.split('/').map(BigInt)
  const validFraction = /^\d+\/[1-9]\d*$/
  let match
  if (step.orden === 1) {
    if (!/^\d+$/.test(input) && !validFraction.test(input)) invalid()
    match = /^\d+$/.test(input) && BigInt(input) === BigInt(step.esperada)
  } else if (step.orden === 2) {
    const parts = input.split(',').map(part => part.trim())
    if (parts.length !== 2 || !parts.every(part => validFraction.test(part))) invalid()
    match = parts.join(',') === step.esperada
  } else {
    if (!validFraction.test(input)) invalid()
    const [a, b] = fraction(input)
    const [c, d] = fraction(step.esperada)
    match = a * d === b * c
  }
  const correcta = match && reason === step.razon
  return { correcta, ce_id: !correcta && reason === 'R-SUMA' && Object.hasOwn(step.ce, input) ? step.ce[input] : null }
}

function advance(record, item, step, correct, finish = false) {
  record.help = 0
  record.hint = null
  record.hintAt = null
  record.twin = false
  if (finish || step.orden === item.pasos.length) {
    record.results.push({ correct, help: record.itemHelp })
    record.index++
    record.step = 0
    record.itemHelp = 0
  } else {
    record.step++
  }
}

export function applyAttempt(cls, record, form, body, origin, time) {
  const { original, active, step } = target(record, form)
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
    record.hint = { nivel: record.help, texto: step.pistas[record.help - 1], parrafo_ref: null }
    record.itemHelp = Math.max(record.itemHelp, record.help)
  }
  const action = body.accion
  let correcta = null
  let ce_id = null
  let solucion = null
  let pista = null
  if (action === 'responder') {
    const { respuesta, razon } = body
    const verdict = evaluate(step, respuesta, razon)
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
  for (const item of assignedItems(form, record.adaptations)) {
    for (const step of item.pasos) {
      const error = errors.find(entry => entry.item_id === item.item_id && (entry.orden ?? 1) === step.orden)
      const respond = (respuesta, razon) => applyAttempt(cls, record, form, {
        paso_id: step.paso_id, revision: record.revision, accion: 'responder', respuesta, razon,
      }, 'clase', time)
      if (error) respond(error.respuesta, error.razon)
      if (!error || form === 'A') respond(step.esperada, step.razon)
      if (!complete) return record
    }
  }
  return record
}

export function capture(cls, record, form, rows, time) {
  const selected = assignedItems(form, record.adaptations)
  const expected = selected.flatMap(item => item.pasos)
  if (!Array.isArray(rows) || rows.length !== expected.length ||
      rows.some(row => !row || typeof row !== 'object') ||
      new Set(rows.map(row => row.paso_id)).size !== expected.length) invalid()
  for (const item of selected) {
    let correct = true
    for (const step of item.pasos) {
      const row = rows.find(entry => entry.paso_id === step.paso_id)
      if (!row) invalid()
      const verdict = evaluate(step, row.respuesta, row.razon)
      correct = form === 'B' ? verdict.correcta : correct && verdict.correcta
      record.attempts.push({ item_id: item.item_id, paso_id: step.paso_id, ...verdict,
        pista_nivel: 0, origen: 'papel', ts: iso(time) })
    }
    record.results.push({ correct, help: 0 })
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
