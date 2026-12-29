// Lectura de facturas, con comprobantes inventados.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseNum, fromRows, fromText, markKnown } from '../src/lib/invoices.js'

test('números en los dos formatos', () => {
  for (const [s, v] of [['4.900,00', 4900], ['4900,00', 4900], ['4,900.00', 4900], ['4900.00', 4900], ['1500.000000', 1500], ['1.500', 1500], ['1500,5', 1500.5], ['1234567', 1234567], ['0,00', 0], [12.5, 12.5]]) assert.equal(parseNum(s), v, s)
  assert.ok(Number.isNaN(parseNum('')))
})

const head = ['Fecha de Emisión', 'Tipo de Comprobante', 'Punto de Venta', 'Número Desde', 'Número Hasta', 'Cód. Autorización', 'Tipo Doc. Receptor', 'Nro. Doc. Receptor', 'Denominación Receptor', 'Tipo Cambio', 'Moneda', 'Imp. Neto Gravado Total', 'Imp. Total']
const row = (date, type, nro, rate, cur, total) => [date, type, '2', nro, nro, '1', '80', '1', 'X', rate, cur, '0,00', total]
test('listado de Mis Comprobantes: pesos, dólares y nota de crédito', () => {
  const out = fromRows([['Mis Comprobantes Emitidos'], head, row('2026-03-02', '11', '7', '1,00', 'PES', '1000,50'), row('05/03/2026', '19 - Factura de Exportación E', '8', '1500,00', 'DOL', '200,00'), row('2026-03-06', '21', '9', '1500,00', 'USD', '50,00')])
  assert.deepEqual(out.map((f) => [f.date, f.note, f.amount, f.credit]), [['2026-03-02', 'Factura C 2-7', 100050, false], ['2026-03-05', 'Factura E 2-8', 30000000, false], ['2026-03-06', 'Nota de crédito E 2-9', 7500000, true]])
  assert.throws(() => fromRows([head.map((x) => x.replace('Receptor', 'Emisor')), row('2026-03-02', '11', '7', '1', 'PES', '1')]), /recibidos/)
})

const pdf = (extra) => `ORIGINAL\nE FACTURA\nCOD. 019 Punto de Venta: 00002 Comp. Nro: 00000008\nFecha de Emisión: 05/03/2026\nInicio de Actividades: 01/01/2020\n${extra}`
test('PDF: dólares con y sin cotización, y pesos', () => {
  const a = fromText(pdf('Divisa: USD - Dólar Estadounidense\nTipo de Cambio: 1500.000000\nSubtotal: 200,00\nImporte Total: USD 200,00'))
  assert.deepEqual([a.date, a.currency, a.origAmount, a.rate, a.amount, a.ref], ['2026-03-05', 'USD', 20000, 1500, 30000000, '19|2|8'])
  const b = fromText(pdf('Moneda: Dólares\nImporte Total: 200,00'))
  assert.deepEqual([b.currency, b.origAmount, b.rate], ['USD', 20000, null])
  const c = fromText('FACTURA\nCOD. 011\nPunto de Venta: Comp. Nro: 00002 00000009\nFecha de Emisión: 05/03/2026\nSubtotal: $ 900,00\nImporte Total: $ 1.234,50')
  assert.deepEqual([c.currency, c.amount, c.note], ['ARS', 123450, 'Factura C 2-9'])
  assert.throws(() => fromText('Resumen de tarjeta'), /No parece/)
})

test('no repite las que ya están ni las elegidas dos veces', () => {
  const f = { date: '2026-03-05', currency: 'USD', origAmount: 20000, amount: 1, credit: false, ref: '19|2|8' }
  assert.deepEqual(markKnown([f, f, { ...f, ref: '19|2|9' }], []).map((x) => x.known), [false, true, false])
  assert.equal(markKnown([f], [{ ...f, ref: null }])[0].known, true) // cargada a mano
})
