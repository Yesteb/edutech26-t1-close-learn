import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = fileURLToPath(new URL('./banco.json', import.meta.url))

export function validarBanco(banco) {
  const errores = []
  const destrezas = new Set(banco.destrezas.map(d => d.codigo))
  const conceptos = new Map(banco.conceptos.map(c => [c.ce_id, c]))
  const items = new Map(banco.items.map(i => [i.item_id, i]))

  for (const c of banco.conceptos) {
    if (!destrezas.has(c.destreza_codigo)) errores.push(`CE ${c.ce_id} referencia destreza inexistente`)
  }
  for (const i of banco.items) {
    if (!destrezas.has(i.destreza_codigo)) errores.push(`Ítem ${i.item_id} referencia destreza inexistente`)
    if (i.gemelo_de !== null && !items.has(i.gemelo_de)) errores.push(`Ítem ${i.item_id} referencia gemelo_de inexistente`)
    if (!['A', 'B'].includes(i.forma)) errores.push(`Ítem ${i.item_id} tiene forma inválida`)
  }

  const pasos = new Map(banco.pasos.map(p => [p.paso_id, p]))
  const pasosPorItem = new Map()
  for (const p of banco.pasos) {
    if (!items.has(p.item_id)) errores.push(`Paso ${p.paso_id} referencia item_id inexistente`)
    if (!pasosPorItem.has(p.item_id)) pasosPorItem.set(p.item_id, [])
    pasosPorItem.get(p.item_id).push(p.orden)
    for (const regla of p.tolerancia?.reglas_ce ?? []) {
      if (regla.ce_id !== null && !conceptos.has(regla.ce_id)) {
        errores.push(`Paso ${p.paso_id} referencia CE inexistente ${regla.ce_id}`)
      }
      if (regla.razon_id !== null && !p.razones.some(r => r.id === regla.razon_id)) {
        errores.push(`Paso ${p.paso_id} referencia razón inexistente en reglas_ce: ${regla.razon_id}`)
      }
    }
    if (!p.tolerancia?.razones_validas?.every(id => p.razones.some(r => r.id === id))) {
      errores.push(`Paso ${p.paso_id} declara razones_validas fuera de sus opciones públicas`)
    }
  }
  for (const [itemId, ordenes] of pasosPorItem) {
    const esperado = ordenes.slice().sort((a, b) => a - b)
    if (esperado.some((value, index) => value !== index + 1)) {
      errores.push(`Ítem ${itemId} tiene pasos con orden no consecutivo: ${esperado.join(',')}`)
    }
  }

  for (const h of banco.pistas) {
    if (!pasos.has(h.paso_id)) errores.push(`Pista ${h.pista_id} referencia paso inexistente`)
    if (![1, 2, 3].includes(h.nivel)) errores.push(`Pista ${h.pista_id} tiene nivel inválido`)
    if (h.aprobada !== true || !h.aprobada_por) errores.push(`Pista ${h.pista_id} no está aprobada ni firmada`)
    if (h.ce_id !== null && !conceptos.has(h.ce_id)) errores.push(`Pista ${h.pista_id} referencia CE inexistente`)
  }
  for (const cat of banco.catalogo) {
    for (const ce of cat.ce_ids) {
      if (!conceptos.has(ce)) errores.push(`Catálogo ${cat.cat_id} referencia CE inexistente ${ce}`)
    }
  }

  if (errores.length) throw new Error('Banco inválido: ' + errores.join('; '))
}

export function cargarBanco() {
  const banco = JSON.parse(readFileSync(path, 'utf8'))
  validarBanco(banco)

  const pasosPorItem = new Map()
  for (const paso of banco.pasos) {
    if (!pasosPorItem.has(paso.item_id)) pasosPorItem.set(paso.item_id, [])
    pasosPorItem.get(paso.item_id).push(paso)
  }
  for (const lista of pasosPorItem.values()) lista.sort((a, b) => a.orden - b.orden)

  const pistasPorPaso = new Map()
  for (const pista of banco.pistas) {
    if (!pistasPorPaso.has(pista.paso_id)) pistasPorPaso.set(pista.paso_id, [])
    pistasPorPaso.get(pista.paso_id).push(pista)
  }
  for (const lista of pistasPorPaso.values()) lista.sort((a, b) => a.nivel - b.nivel)

  const asignables = banco.items.filter(item => item.gemelo_de === null).sort((a, b) => a.orden - b.orden)
  const itemsById = new Map(banco.items.map(i => [i.item_id, i]))
  const gemelosPorOriginal = new Map(banco.items.filter(i => i.gemelo_de !== null).map(i => [i.gemelo_de, i]))
  const destrezasPorCodigo = new Map(banco.destrezas.map(d => [d.codigo, d]))
  const areaDeDestreza = codigo => destrezasPorCodigo.get(codigo)?.area ?? null

  return {
    banco,
    item: id => itemsById.get(id) ?? null,
    pasosDe: itemId => pasosPorItem.get(itemId) ?? [],
    pistasDe: pasoId => pistasPorPaso.get(pasoId) ?? [],
    // area es opcional: sin ella se mantiene el comportamiento previo (todas las formas A/B
    // mezcladas). Con ella, solo devuelve ítems cuya destreza pertenezca a esa área —
    // necesario desde que el banco mezcla Matemática y Lengua.
    itemsAsignables: (forma, area) => asignables.filter(i => i.forma === forma &&
      (!area || areaDeDestreza(i.destreza_codigo) === area)),
    gemeloDe: itemId => gemelosPorOriginal.get(itemId) ?? null,
    catalogo: catId => banco.catalogo.find(c => c.cat_id === catId) ?? null,
    conceptos: () => banco.conceptos,
    destrezas: () => banco.destrezas,
    destreza: codigo => destrezasPorCodigo.get(codigo) ?? null,
  }
}
