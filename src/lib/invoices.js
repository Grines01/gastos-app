// Leer facturas de ARCA: varios PDF (Comprobantes en línea) o el listado de "Mis Comprobantes" (.xlsx o .csv).
// Todo se lee en el teléfono: ningún archivo se sube a ningún lado.
import { parseDate, norm } from './format.js'
import { S } from './store.js'

class Msg extends Error {} // mensajes propios, para mostrar tal cual
const CREDIT = new Set([3, 8, 13, 21, 53, 113, 203, 208, 213]) // códigos de notas de crédito
const LETTER = { 1: 'A', 2: 'A', 3: 'A', 6: 'B', 7: 'B', 8: 'B', 11: 'C', 12: 'C', 13: 'C', 19: 'E', 20: 'E', 21: 'E' }
const DEBIT = new Set([2, 7, 12, 20])

// "4.900,00", "4900,00", "4,900.00" o "4900.00" → 4900. El último separador con 1 o 2 cifras (o 6, en cotizaciones) es el decimal
export function parseNum(v) {
  if (typeof v === 'number') return v
  const s = String(v ?? '').replace(/[^\d.,-]/g, '')
  const m = s.match(/^(-?[\d.,]*?)(?:[.,](\d{1,2}|\d{4,}))?$/)
  if (!m || !/\d/.test(s)) return NaN
  return Number(`${m[1].replace(/[.,]/g, '') || 0}.${m[2] || 0}`)
}
const name = (code, credit, pv, nro) => `${credit ? 'Nota de crédito' : DEBIT.has(code) ? 'Nota de débito' : 'Factura'}${LETTER[code] ? ` ${LETTER[code]}` : ''}${nro ? ` ${pv}-${nro}` : ''}`

// { date, total, usd, rate, code, credit, pv, nro } → factura del medidor. rate falta si la factura no lo dice
function make({ date, total, currency, rate, code, credit, pv, nro }) {
  const usd = currency === 'USD', cents = Math.round(Math.abs(total) * 100)
  return {
    date, note: name(code, credit, +pv, +nro), credit, currency, ref: nro && code ? `${code}|${+pv}|${+nro}` : null,
    origAmount: usd ? cents : null, rate: usd && rate > 1 ? rate : null, amount: !usd ? cents : rate > 1 ? Math.round(cents * rate) : 0,
  }
}

// ---------- listado de Mis Comprobantes ----------
export function fromRows(rows) {
  const h0 = rows.findIndex((r) => { const h = r.map(norm); return h.some((x) => x.startsWith('fecha')) && h.some((x) => x.startsWith('imp. total')) })
  if (h0 < 0) throw new Msg('No es un listado de Mis Comprobantes')
  const h = rows[h0].map(norm), at = (...ns) => h.findIndex((x) => ns.some((n) => x.startsWith(n)))
  if (at('denominacion emisor', 'nro. doc. emisor') >= 0 && at('denominacion receptor', 'nro. doc. receptor') < 0) throw new Msg('Son comprobantes recibidos: descargá los emitidos')
  const c = { date: at('fecha'), type: at('tipo de comprobante', 'tipo'), pv: at('punto de venta'), nro: at('numero desde'), rate: at('tipo cambio', 'tipo de cambio'), cur: at('moneda'), total: at('imp. total') }
  const out = []
  for (const r of rows.slice(h0 + 1)) {
    const date = parseDate(r[c.date]), total = parseNum(r[c.total])
    if (!date || !(Math.abs(total) > 0)) continue
    const type = String(r[c.type] ?? ''), code = Number(type.match(/\d+/)?.[0]) || 0
    const cur = String(r[c.cur] ?? '').trim().toUpperCase()
    const currency = !cur || ['PES', '$', 'ARS', 'PESOS'].includes(cur) ? 'ARS' : /^(DOL|USD|U\$S|US\$)/.test(cur) ? 'USD' : null
    if (!currency) throw new Msg(`Hay una factura en ${cur}: cargala a mano`)
    out.push(make({ date, total, currency, rate: parseNum(r[c.rate]), code, credit: CREDIT.has(code) || /credito/.test(norm(type)), pv: r[c.pv], nro: r[c.nro] }))
  }
  if (!out.length) throw new Msg('No tiene comprobantes')
  return out
}

// ---------- PDF de una factura ----------
// text: la primera página, un renglón por línea (las otras son duplicado y triplicado)
export function fromText(text) {
  const t = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ \t]+/g, ' ')
  if (!/factura|nota de (credito|debito)/i.test(t)) throw new Msg('No parece una factura')
  const NUM = '(-?\\d[\\d.,]*\\d|\\d)'
  const code = Number(t.match(/cod(?:igo)?\.? ?(?:n[°ºo]\.? ?)?0*(\d{1,3})\b/i)?.[1]) || 0
  const date = parseDate(t.match(/fecha de emision:?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)?.[1] || t.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/)?.[0])
  const n = t.match(/punto de venta:?\s*(?:comp\.? ?nro\.?:?\s*)?(\d{1,5})\s*(?:comp\.? ?nro\.?:?\s*)?(\d{1,8})\b/i) || t.match(/\b(\d{4,5}) ?- ?(\d{8})\b/)
  const CUR = '(?:usd|u\\$s|us\\$|dol|ars|\\$|dolar(?:es)?(?: estadounidenses?)?)'
  const totals = [...t.matchAll(new RegExp(`(?:importe )?total(?: a pagar)?(?: \\(?${CUR}\\)?)?:?\\s*(${CUR})?\\s*${NUM}`, 'gi'))]
  const total = totals.length ? parseNum(totals.at(-1)[2]) : NaN
  if (!date || !(total > 0)) throw new Msg('No encontré la fecha o el total')
  const usd = /\busd\b|u\$s|us\$|dolar(es)? estadounidense|\bdolar(es)?\b/i.test(t)
  const rate = parseNum(t.match(new RegExp(`(?:tipo de cambio|cotizacion)[^\\d]{0,40}${NUM}`, 'i'))?.[1])
  return make({ date, total, currency: usd ? 'USD' : 'ARS', rate, code, credit: CREDIT.has(code) || (!code && /nota de credito/i.test(t)), pv: n?.[1], nro: n?.[2] })
}

async function pdfText(file) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
    .catch(() => { throw new Msg('Para leer PDF necesitás internet') }) // no se guarda para usar sin conexión: pesa 1,7 MB
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const page = await (await task.promise).getPage(1)
    const lines = new Map()
    for (const it of (await page.getTextContent()).items) {
      if (!it.str?.trim()) continue
      const y = Math.round(it.transform[5]), k = [y, y - 1, y + 1, y - 2, y + 2].find((v) => lines.has(v)) ?? y
      lines.set(k, [...(lines.get(k) || []), { x: it.transform[4], s: it.str }])
    }
    return [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, l]) => l.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')).join('\n')
  } finally { task.destroy() }
}

// ---------- varios archivos → lista para revisar ----------
export async function readInvoices(files) {
  const found = [], errors = []
  for (const f of files) {
    try {
      const n = f.name.toLowerCase()
      if (n.endsWith('.pdf') || f.type === 'application/pdf') found.push(fromText(await pdfText(f)))
      else if (n.endsWith('.zip')) throw new Msg('Está comprimido: abrilo y elegí el archivo de adentro')
      else { const { readRows } = await import('./importer.js'); found.push(...fromRows(await readRows(f))) }
    } catch (e) { errors.push({ file: f.name, msg: e instanceof Msg ? e.message : 'No pude leerlo' }) }
  }
  return { rows: markKnown(found), errors }
}
// known: ya está en el medidor (mismo número, o misma fecha y monto) o repetida entre los archivos elegidos
export function markKnown(list, have = S.invoices) {
  const seen = [...have]
  const orig = (f) => (f.currency === 'USD' ? f.origAmount : f.amount)
  return list.map((f) => {
    const known = seen.some((x) => (x.ref && f.ref ? x.ref === f.ref : x.date === f.date && x.currency === f.currency && !!x.credit === !!f.credit && orig(x) === orig(f)))
    seen.push(f)
    return { ...f, known }
  })
}
