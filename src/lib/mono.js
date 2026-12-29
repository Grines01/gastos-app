// Monotributo: facturas emitidas contra el tope de la categoría.
// Cuenta lo facturado (no lo cobrado) en los 12 meses que mira la próxima recategorización.
// Una factura (tabla invoices): { id, date, amount (centavos de pesos), note, currency, origAmount?, rate?, credit? (nota de crédito: resta) }
// En ajustes: settings.mono = { category, limits?: { A: centavos… }, limitsFrom? }
import { S, today } from './store.js'

export const CATS = 'ABCDEFGHIJK'.split('')
// Topes de ARCA desde el 1/8/2026 (arca.gob.ar/monotributo/categorias.asp), en centavos. Se pueden editar en la app.
export const DEFAULT_LIMITS = {
  from: '2026-08-01',
  values: { A: 1200941045, B: 1759518274, C: 2467049431, D: 3062865143, E: 3602823133, F: 4515165941, G: 5399579887, H: 8192466037, I: 9169976190, J: 10501251920, K: 12661083875 },
}
export const mono = () => S.settings.mono || {}
export const limits = () => {
  const m = mono()
  return m.limits && (m.limitsFrom || '') >= DEFAULT_LIMITS.from ? { from: m.limitsFrom, values: m.limits } : DEFAULT_LIMITS
}
export const signed = (f) => (f.credit ? -f.amount : f.amount)

// Los 12 meses que cuentan para la próxima recategorización y hasta cuándo se hace (en general, 5 de febrero y 5 de agosto)
export function evalWindow(t0 = today()) {
  const y = +t0.slice(0, 4), md = t0.slice(5)
  if (md <= '02-05') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, deadline: `${y}-02-05` }
  if (md <= '08-05') return { from: `${y - 1}-07-01`, to: `${y}-06-30`, deadline: `${y}-08-05` }
  return { from: `${y}-01-01`, to: `${y}-12-31`, deadline: `${y + 1}-02-05` }
}
export const billed = (from, to) => S.invoices.filter((f) => f.date >= from && f.date <= to).reduce((s, f) => s + signed(f), 0)
// Categoría más baja cuyo tope alcanza; null si supera la K (queda fuera del monotributo)
export const categoryFor = (total, values = limits().values) => CATS.find((c) => total <= values[c]) || null
// ARCA publica topes nuevos a mediados de enero y de julio
export function limitsStale(t0 = today()) {
  const y = +t0.slice(0, 4), md = t0.slice(5)
  const last = md >= '07-15' ? `${y}-07-15` : md >= '01-15' ? `${y}-01-15` : `${y - 1}-07-15`
  return limits().from < last
}
export function monoStatus(t0 = today()) {
  const w = evalWindow(t0), total = billed(w.from, w.to), { values } = limits(), category = mono().category || null
  const limit = category ? values[category] : null
  return { ...w, total, category, limit, left: limit == null ? null : limit - total, pct: limit ? total / limit : 0, fits: categoryFor(total, values) }
}
