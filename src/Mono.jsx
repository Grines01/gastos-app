import { useEffect, useState } from 'preact/hooks'
import { S, put, bulkPut, remove, saveSettings, today } from './lib/store.js'
import { money as money0, parseAmount, ddmm, uid } from './lib/format.js'
import { CATS, mono, limits, limitsStale, monoStatus, signed } from './lib/mono.js'
import { readInvoices } from './lib/invoices.js'
import { Icon, Seg, Sheet, toast, confirmDialog } from './ui.jsx'

const money = (c) => money0(c, { decimals: false, sign: c < 0 ? '−' : '' })
const fmtIn = (c) => (c ? (c / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '')
const saveMono = (patch) => saveSettings({ mono: { ...mono(), ...patch } })

export function monoHeadline() {
  const s = monoStatus()
  return s.category && S.invoices.length ? `${s.category} · ${Math.round(s.pct * 100)}%` : ''
}

// ---------- Más → Monotributo ----------
export function MonoPage() {
  const [edit, setEdit] = useState(null)
  const [editLim, setEditLim] = useState(false)
  const [read, setRead] = useState(null) // facturas leídas de archivos, para revisar
  const [busy, setBusy] = useState(false)
  const pick = async (input) => {
    const files = [...input.files]; input.value = ''
    if (!files.length) return
    setBusy(true)
    try { setRead(await readInvoices(files)) } finally { setBusy(false) }
  }
  const s = monoStatus(), lim = limits()
  const over = s.left != null && s.left < 0
  const closed = today() > s.to
  const level = over ? 'over' : s.pct >= 0.85 ? 'warn' : 'ok'
  const inWin = S.invoices.filter((f) => f.date >= s.from && f.date <= s.to)
  const others = S.invoices.filter((f) => f.date < s.from || f.date > s.to)
  const list = (fs) => (
    <ul class="wl-list">
      {fs.map((f) => <li><button onClick={() => setEdit(f)}><span>{f.note || (f.credit ? 'Nota de crédito' : 'Factura')}<small>{ddmm(f.date)}{f.currency === 'USD' ? ` · US$ ${fmtIn(f.origAmount)} a ${f.rate.toLocaleString('es-AR')}` : ''}</small></span><b class="num">{money(signed(f))}</b></button></li>)}
    </ul>
  )
  return (
    <>
      <div class="tiles fut-tiles">
        <div class="tile"><span class="tile-l">Facturado</span><b class="tile-v num">{money(s.total)}</b><span class="tile-s">Del {ddmm(s.from)} al {ddmm(s.to)}</span></div>
        <div class="tile"><span class="tile-l">{over ? `Te pasaste de la ${s.category}` : `Margen en la ${s.category || 'categoría'}`}</span>
          <b class={`tile-v num ${over ? 'neg' : ''}`}>{s.left == null ? '—' : money(Math.abs(s.left))}</b>
          <span class="tile-s">{s.limit ? `Tope ${money(s.limit)}` : 'Elegí tu categoría abajo'}</span></div>
      </div>
      {s.limit && <div class="pad-x mono-bar"><span class="bud-track"><span class={`bud-fill ${level}`} style={{ width: `${Math.min(100, Math.max(0, s.pct * 100))}%` }} /></span></div>}
      {inWin.length > 0 && (
        <p class="fine pad-x mono-fit">
          {s.fits ? <>Por lo facturado {closed ? 'te corresponde' : 'hasta hoy te correspondería'} la <b>categoría {s.fits}</b>.</> : <b class="neg">Superaste el tope de la K: quedás fuera del monotributo. Hablalo con un contador cuanto antes.</b>}
          {' '}La recategorización se hace, en general, hasta el {ddmm(s.deadline)}. ARCA también mira alquiler, superficie y luz.
        </p>
      )}
      {limitsStale() && <button class="notice" onClick={() => setEditLim(true)}>Los topes cargados son del {ddmm(lim.from)} y ARCA ya debería haber publicado otros. Tocá para actualizarlos.</button>}
      <div class="pad-x wl-actions"><button class="btn primary" onClick={() => setEdit({ date: today(), currency: 'ARS' })}><Icon name="plus" size={18} /> Nueva factura</button>
        <label class={`btn ghost file-btn${busy ? ' busy' : ''}`}>{busy ? 'Leyendo…' : 'Cargar archivos'}<input type="file" multiple disabled={busy} accept=".pdf,.xlsx,.csv,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pick(e.currentTarget)} /></label></div>
      <p class="fine pad-x" style="margin-bottom:12px">Con "Cargar archivos" podés elegir varios juntos: los PDF de tus facturas o el listado de emitidos de Mis Comprobantes (ARCA). Se leen en tu teléfono y los revisás antes de guardar.</p>

      <section class="card">
        <h2>Facturas de este período</h2>
        {inWin.length ? list(inWin) : <p class="fine">Cargá cada factura con la fecha en que la emitiste, aunque la cobres después. Para lo anterior alcanza con un total por mes.</p>}
      </section>
      {others.length > 0 && <details class="proj-table pad-x"><summary>Fuera de este período ({others.length})</summary>{list(others)}</details>}

      <section class="card">
        <div class="card-head"><h2>Categoría y topes</h2><button class="link-btn" onClick={() => setEditLim(true)}>Editar topes</button></div>
        <label class="sel"><span>Tu categoría actual</span>
          <select value={s.category || ''} onChange={(e) => saveMono({ category: e.currentTarget.value || null })}>
            <option value="">Elegir</option>{CATS.map((c) => <option value={c}>{c} · hasta {money(lim.values[c])}</option>)}
          </select>
        </label>
        <p class="fine">Topes anuales del {ddmm(lim.from)}. Cambian dos veces por año, a mediados de enero y de julio. Esto es una guía: no reemplaza a un contador.</p>
      </section>

      <InvoiceSheet f={edit} onClose={() => setEdit(null)} />
      {read && <ReviewSheet read={read} onClose={() => setRead(null)} />}
      {editLim && <LimitsSheet onClose={() => setEditLim(false)} />}
    </>
  )
}

function InvoiceSheet({ f, onClose }) {
  const [v, setV] = useState(null)
  useEffect(() => { setV(f ? { ...f, amt: fmtIn(f.currency === 'USD' ? f.origAmount : f.amount), rateStr: f.rate ? String(f.rate).replace('.', ',') : '' } : null) }, [f])
  if (!f || !v) return null
  const usd = v.currency === 'USD', raw = parseAmount(v.amt), rate = parseAmount(v.rateStr) / 100
  const ars = usd ? (rate > 0 ? Math.round(raw * rate) : NaN) : raw
  const save = async () => {
    if (!(raw > 0)) return toast('Escribí el monto')
    if (!(ars > 0)) return toast('Poné la cotización de la factura')
    await put('invoices', { ...(f.id ? { id: f.id, ref: f.ref || null } : {}), date: v.date, amount: ars, note: (v.note || '').trim(), credit: !!v.credit, currency: v.currency, origAmount: usd ? raw : null, rate: usd ? rate : null })
    onClose(); toast(f.id ? 'Factura actualizada' : 'Factura cargada')
  }
  const del = async () => { if (!confirmDialog('¿Borrar esta factura del medidor?')) return; await remove('invoices', f.id); onClose() }
  return (
    <Sheet open title={f.id ? 'Editar factura' : 'Nueva factura'} onClose={onClose}>
      <div class="form">
        <Seg small value={v.credit ? 'c' : 'f'} onChange={(x) => setV({ ...v, credit: x === 'c' })} options={[{ value: 'f', label: 'Factura' }, { value: 'c', label: 'Nota de crédito' }]} />
        <label class="sel"><span>Fecha de emisión</span><input type="date" value={v.date} onInput={(e) => e.currentTarget.value && setV({ ...v, date: e.currentTarget.value })} /></label>
        <label class="sel amount-sel"><span>Monto</span>
          <span class="affix"><button type="button" class="cur-mini" onClick={(e) => { e.preventDefault(); setV({ ...v, currency: usd ? 'ARS' : 'USD' }) }} aria-label="Cambiar moneda">{usd ? 'US$' : '$'}</button>
            <input inputmode="decimal" value={v.amt} placeholder="0" onInput={(e) => setV({ ...v, amt: e.currentTarget.value })} /></span>
        </label>
        {usd ? <>
          <label class="sel"><span>Cotización de la factura</span><input inputmode="decimal" value={v.rateStr} placeholder="La que figura en el comprobante" onInput={(e) => setV({ ...v, rateStr: e.currentTarget.value })} /></label>
          {ars > 0 && <p class="fine">Cuenta como <b class="num">{money(ars)}</b>.</p>}
        </> : <p class="fine">Tocá $ si la hiciste en dólares.</p>}
        <label class="sel"><span>Detalle (opcional)</span><input value={v.note || ''} placeholder="Ej: cliente o número" onInput={(e) => setV({ ...v, note: e.currentTarget.value })} /></label>
        {f.id && <button class="btn ghost danger" onClick={del}><Icon name="trash" size={18} /> Borrar</button>}
        <button class="btn primary" onClick={save}>Guardar</button>
      </div>
    </Sheet>
  )
}

// Lo leído de los archivos: se elige qué guardar y se completa la cotización que falte
function ReviewSheet({ read, onClose }) {
  const [rows, setRows] = useState(() => read.rows.map((f, i) => ({ ...f, i, on: !f.known, rateStr: f.rate ? String(f.rate).replace('.', ',') : '' })).sort((a, b) => (a.date < b.date ? -1 : 1)))
  const set = (i, patch) => setRows((rs) => rs.map((r) => (r.i === i ? { ...r, ...patch } : r)))
  const rateOf = (r) => { const v = Number(r.rateStr.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return v > 1 ? v : null }
  const ars = (r) => (r.currency === 'USD' ? (rateOf(r) ? Math.round(r.origAmount * rateOf(r)) : null) : r.amount)
  const on = rows.filter((r) => r.on), missing = on.filter((r) => ars(r) == null).length
  const total = on.reduce((s, r) => s + signed({ ...r, amount: ars(r) || 0 }), 0)
  const save = async () => {
    const list = on.map((r) => ({ id: uid(), date: r.date, amount: ars(r), note: r.note, credit: !!r.credit, currency: r.currency, origAmount: r.origAmount, rate: r.currency === 'USD' ? rateOf(r) : null, ref: r.ref }))
    await bulkPut('invoices', list); onClose()
    toast(`${list.length} ${list.length === 1 ? 'factura cargada' : 'facturas cargadas'}`, { label: 'Deshacer', fn: async () => { for (const f of list) await remove('invoices', f.id) } })
  }
  return (
    <Sheet open title="Revisá las facturas" onClose={onClose}>
      <div class="form">
        {read.errors.map((e) => <p class="fine neg"><b>{e.file}</b>: {e.msg}.</p>)}
        {rows.length > 0 && <p class="fine">Compará fecha y monto con tus facturas. Destildá las que no van.</p>}
        <ul class="pl-split">
          {rows.map((r) => (
            <li class="inv-row">
              <label class="remember split-part"><input type="checkbox" checked={r.on} onChange={(e) => set(r.i, { on: e.currentTarget.checked })} />
                <span>{r.note}<small>{ddmm(r.date)}{r.currency === 'USD' ? ` · US$ ${fmtIn(r.origAmount)}` : ''}{r.known ? ' · parece ya cargada' : ''}</small></span>
                <b class="num">{ars(r) == null ? '—' : money(signed({ ...r, amount: ars(r) }))}</b></label>
              {r.currency === 'USD' && r.on && <label class="inv-rate">Cotización <input inputmode="decimal" value={r.rateStr} placeholder="La de la factura" onInput={(e) => set(r.i, { rateStr: e.currentTarget.value })} /></label>}
            </li>
          ))}
        </ul>
        {rows.length > 0
          ? <button class="btn primary" disabled={!on.length || missing > 0} onClick={save}>{missing ? `Falta la cotización en ${missing}` : `Cargar ${on.length} · ${money(total)}`}</button>
          : <button class="btn ghost" onClick={onClose}>Cerrar</button>}
      </div>
    </Sheet>
  )
}

function LimitsSheet({ onClose }) {
  const [v, setV] = useState(() => Object.fromEntries(CATS.map((c) => [c, fmtIn(limits().values[c])])))
  const save = async () => {
    const out = {}
    for (const [i, c] of CATS.entries()) {
      out[c] = parseAmount(v[c])
      if (!(out[c] > 0) || (i && out[c] <= out[CATS[i - 1]])) return toast(`Revisá el tope de la ${c}: tiene que ser mayor que el anterior`)
    }
    await saveMono({ limits: out, limitsFrom: today() }); onClose(); toast('Topes actualizados')
  }
  return (
    <Sheet open title="Topes por categoría" onClose={onClose}>
      <div class="form">
        <p class="fine">Ingresos brutos anuales de cada categoría, de la tabla de ARCA (arca.gob.ar/monotributo).</p>
        {CATS.map((c) => <label class="sel wl-in"><span>Categoría {c}</span><span class="affix"><i>$</i><input inputmode="decimal" value={v[c]} onInput={(e) => setV({ ...v, [c]: e.currentTarget.value })} /></span></label>)}
        <button class="btn primary" onClick={save}>Guardar</button>
      </div>
    </Sheet>
  )
}
