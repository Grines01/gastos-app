// Pruebas de los cálculos, con datos inventados.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { S } from '../src/lib/store.js'
import { findPayment as recPayment, keyFrom } from '../src/lib/recurring.js'
import { propose, findRule } from '../src/lib/importer.js'
import { projectClose } from '../src/lib/metrics.js'
import { isOpen } from '../src/lib/split.js'
import { evalWindow, monoStatus, categoryFor, limitsStale, DEFAULT_LIMITS } from '../src/lib/mono.js'
import { splitIncome, isCommission, splitOf, togglePart, customSplit } from '../src/lib/plan.js'

const tx = (o) => ({ id: Math.random().toString(36), type: 'expense', accountId: 'a', toAccountId: null, categoryId: null, tagIds: [], note: '', currency: 'ARS', source: 'manual', ...o })
beforeEach(() => Object.assign(S, { accounts: [{ id: 'a', name: 'Banco' }, { id: 'b', name: 'Inversiones' }], categories: [], tags: [], txs: [], rules: [], snapshots: [], invoices: [], settings: {} }))

test('pagos automáticos: reconoce nombres cortos y "mantenimiento"', () => {
  for (const name of ['Gas', 'Luz', 'Gym', 'Mantenimiento banco', 'Netflix']) {
    const r = { id: 'r', name, key: keyFrom(name), amount: 30000, currency: 'ARS', freq: 'monthly' }
    assert.ok(recPayment(r, '2026-12-20', [tx({ date: '2026-12-21', amount: 30000, note: `${name} dic` })]), name)
  }
  assert.equal(keyFrom('Pago gym'), 'gym')
  const viejo = { id: 'r', name: 'Pago gym', key: 'pago', amount: 30000, currency: 'ARS', freq: 'monthly' }
  assert.equal(recPayment(viejo, '2026-12-20', [tx({ date: '2026-12-20', amount: 30000, note: 'Pago peluquería' })]), null)
})

test('reglas de importación: palabras enteras', () => {
  S.rules = [{ id: '1', pattern: 'dia', action: 'category' }]
  assert.equal(findRule('farmacia diagonal'), null)
  assert.ok(findRule('supermercado dia 12'))
  assert.ok(findRule('mp*dia'))
})

test('importar: una transferencia ya cargada no entra de nuevo', () => {
  S.txs = [tx({ type: 'transfer', date: '2026-11-20', amount: 25000000, toAccountId: 'b' })]
  const it = (amount) => ({ date: '2026-11-21', amount, desc: 'Transferencia', ref: 'x' })
  const [out] = propose([it(-25000000)], { format: 'santander', accountId: 'a' })
  assert.deepEqual([out.status, out.include, out.type, out.toAccountId], ['dup', false, 'transfer', 'b'])
  const [inc] = propose([it(25000000)], { format: 'santander', accountId: 'b' })
  assert.deepEqual([inc.status, inc.toAccountId], ['dup', 'a'])
  assert.equal(propose([it(25000000)], { format: 'santander', accountId: 'a' })[0].status, 'new') // sentido contrario
  assert.equal(propose([it(-9900000)], { format: 'santander', accountId: 'a' })[0].status, 'new')
})

test('cierre del mes: un gasto único no se repite por día', () => {
  const entries = [{ amount: 1000, fijo: true }, { amount: 100 }, { amount: 5000 }]
  assert.equal(projectClose({ entries, isFixed: (e) => !!e.fijo, avgSpent: 10000, avgFixed: 1500, dayNow: 10, days: 30 }), 1500 + 5000 + 300)
})

test('gasto compartido: sin el reintegro, vuelve a deber', () => {
  const p = { name: 'Ana', amount: 100, paidId: 'inc' }
  S.txs = [tx({ id: 'inc', type: 'income' })]
  assert.equal(isOpen(p), false)
  S.txs = []
  assert.equal(isOpen(p), true)
  assert.equal(isOpen({ ...p, waived: true }), false)
})

test('monotributo: ventana, categoría y topes', () => {
  assert.deepEqual(evalWindow('2026-12-29'), { from: '2026-01-01', to: '2026-12-31', deadline: '2027-02-05' })
  assert.deepEqual(evalWindow('2027-01-20'), { from: '2026-01-01', to: '2026-12-31', deadline: '2027-02-05' })
  assert.deepEqual(evalWindow('2027-02-06'), { from: '2026-07-01', to: '2027-06-30', deadline: '2027-08-05' })
  S.settings = { mono: { category: 'C' } }
  S.invoices = [{ date: '2025-12-31', amount: 9e9 }, { date: '2026-01-01', amount: 2000000000 }, { date: '2026-12-31', amount: 1000000000 }, { date: '2026-12-31', amount: 100000000, credit: true }]
  const s = monoStatus('2026-12-31')
  assert.deepEqual([s.total, s.fits, s.left], [2900000000, 'D', DEFAULT_LIMITS.values.C - 2900000000])
  assert.equal(categoryFor(DEFAULT_LIMITS.values.C), 'C')
  assert.equal(categoryFor(DEFAULT_LIMITS.values.K + 1), null)
  assert.equal(limitsStale('2027-01-14'), false)
  assert.equal(limitsStale('2027-01-15'), true)
})

test('comisión: reparto, tope por meta y lo apartado', () => {
  const save = (id, amountUsd, extra) => ({ id, name: id, amountUsd, due: '2029-12', kind: 'save', source: 'manual', startUsd: 0, ...extra })
  S.settings = { plan: { createdAt: '2026-11-01', goals: [save('fondo', 1000, { startUsd: 800 }), save('viaje', 5000), save('largo', 90000)],
    split: [{ to: 'largo', pct: 10 }, { to: 'fondo', pct: 30 }, { to: 'viaje', pct: 30 }, { to: 'disfrute', label: 'Disfrute', pct: 30 }], splitFallback: 'largo' } }
  S.categories = [{ id: 'c', kind: 'income', name: 'Comisiones' }, { id: 's', kind: 'income', name: 'Sueldo' }]
  const usd = (rows) => Object.fromEntries(rows.map((r) => [r.to, r.usd]))
  assert.deepEqual(usd(splitIncome(1000)), { largo: 200, fondo: 200, viaje: 300, disfrute: 300 })
  const t = tx({ type: 'income', categoryId: 'c', date: '2026-12-29', currency: 'USD', origAmount: 100000, amount: 1 })
  assert.ok(isCommission(t)); assert.ok(!isCommission({ ...t, categoryId: 's' }))
  S.settings.planState = togglePart(t, 'fondo')
  assert.equal(S.settings.planState.saved.fondo, 1000)
  assert.deepEqual(usd(splitOf(t).rows), { largo: 200, fondo: 200, viaje: 300, disfrute: 300 }) // no cambia al cumplirse la meta
  S.settings.planState = togglePart(t, 'fondo')
  assert.equal(S.settings.planState.saved.fondo, 800)
  // montos a mano: suman lo editado, sobreviven a desmarcar y se corrigen si ya estaban apartados
  S.settings.planState = customSplit(t, [{ to: 'viaje', usd: 650 }, { to: 'largo', usd: 250 }, { to: 'fondo', usd: 0 }, { to: 'x-1', label: 'Impuestos', usd: 100 }])
  assert.deepEqual(usd(splitOf(t).rows), { viaje: 650, largo: 250, 'x-1': 100 })
  S.settings.planState = togglePart(t, 'viaje')
  assert.equal(S.settings.planState.saved.viaje, 650)
  S.settings.planState = customSplit(t, splitOf(t).rows.map((r) => (r.to === 'viaje' ? { ...r, usd: 600 } : r.to === 'largo' ? { ...r, usd: 300 } : r)))
  assert.equal(S.settings.planState.saved.viaje, 600)
  S.settings.planState = togglePart(t, 'viaje')
  assert.equal(S.settings.planState.saved.viaje, 0)
  assert.deepEqual(usd(splitOf(t).rows), { viaje: 600, largo: 300, 'x-1': 100 })
  // menos que el ingreso, y el ingreso editado después: lo elegido no cambia
  S.settings.planState = customSplit(t, [{ to: 'viaje', usd: 490 }, { to: 'largo', usd: 490 }])
  const o = splitOf({ ...t, origAmount: 110000 })
  assert.deepEqual([o.usd, o.net, o.rows[0].pct], [1100, 980, 50])
})
