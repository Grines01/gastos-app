import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useStore, load, setFx } from './lib/store.js'
import { getSeries, monthlyAvg } from './lib/rates.js'
import { defaultPeriod, range, inRange } from './lib/period.js'
import { today } from './lib/format.js'
import { Home } from './Home.jsx'
import { Movs } from './Movs.jsx'
import { Dashboard } from './Dashboard.jsx'
import { More } from './More.jsx'
import { TxSheet } from './TxSheet.jsx'
import { ImportFlow } from './ImportFlow.jsx'
import { Pending } from './Pending.jsx'
import { isPending } from './lib/store.js'
import { dupeGroups } from './Dupes.jsx'
import { askReminderCheck, cardAlerts } from './Cards.jsx'
import { pendingThisMonth } from './Future.jsx'
import { owedSummary } from './lib/split.js'
import { reviewProgress } from './Review.jsx'
import { planHeadline, PlanPage, SplitSheet } from './Plan.jsx'
import { Icon, Toaster, openSheets } from './ui.jsx'

const EMPTY_FILTER = { type: 'all', categoryId: null, accountId: null, tagId: null, q: '' }

export function App() {
  const S = useStore()
  const [tab, setTab] = useState('home')
  const [period, setPeriod] = useState(defaultPeriod())
  const [kind, setKind] = useState('expense')
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [sheet, setSheet] = useState(null) // { tx?, type }
  const [importing, setImporting] = useState(false)
  const [morePage, setMorePage] = useState(null)
  const [pending, setPending] = useState(false)
  const [dashMonth, setDashMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [splitFor, setSplitFor] = useState(null) // comisión recién cargada: cómo repartirla
  const [returnTo, setReturnTo] = useState(null) // pestaña a la que vuelve "atrás" (p. ej. de Movimientos a Resumen)

  useEffect(() => { load() }, [])
  // la app puede quedar abierta días: si al volver cambió la fecha y estabas viendo el período actual, sigue al nuevo
  const lastDay = useRef(today())
  useEffect(() => {
    const onBack = () => {
      const t0 = today(), was = lastDay.current
      if (document.visibilityState === 'hidden' || t0 === was) return
      lastDay.current = t0
      setPeriod((p) => (p.kind !== 'custom' && inRange(was, range(p)) ? { ...p, anchor: t0 } : p))
      const d = new Date()
      setDashMonth((a) => (`${a.getFullYear()}-${a.getMonth() + 1}` === `${+was.slice(0, 4)}-${+was.slice(5, 7)}` ? new Date(d.getFullYear(), d.getMonth(), 1) : a))
    }
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    return () => { document.removeEventListener('visibilitychange', onBack); window.removeEventListener('focus', onBack) }
  }, [])
  // promedio mensual del dólar elegido (Inicio en dólares y presupuestos en USD); queda guardado en el teléfono
  const rateKind = S.settings.rateKind || 'bolsa'
  // al abrir la app, que el service worker revise si hay que avisar de un cierre o vencimiento
  useEffect(() => { if (S.ready) askReminderCheck() }, [S.ready])
  // tocar el aviso "¿Te pagaron?" abre Te deben (con la app cerrada llega como #te-deben; abierta, como mensaje)
  const openMore = (page, from = 'home') => { setSheet(null); setImporting(false); setPending(false); setTab('more'); setMorePage(page); setReturnTo(from); window.scrollTo(0, 0) }
  const openDebts = (from) => openMore('debts', from)
  useEffect(() => {
    if (!S.ready) return
    const HASH = { '#te-deben': 'debts', '#plan': 'plan' }
    if (HASH[location.hash]) { const pg = HASH[location.hash]; history.replaceState(null, '', location.pathname + location.search); pg === 'plan' ? go('plan') : openMore(pg) }
    const onMsg = (e) => { if (e.data?.type === 'open' && e.data.page === 'plan') go('plan'); else if (e.data?.type === 'open' && e.data.page === 'debts') openMore('debts') }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [S.ready])
  useEffect(() => { if (!S.ready) return; let alive = true; getSeries(rateKind).then((s) => alive && s && setFx(monthlyAvg(s))); return () => { alive = false } }, [S.ready, rateKind])
  // botón "Instalar app" (Chrome en Android ofrece el evento beforeinstallprompt)
  const [installEvt, setInstallEvt] = useState(null)
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallEvt(e) }
    const onInstalled = () => setInstallEvt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  const install = async () => { installEvt.prompt(); await installEvt.userChoice; setInstallEvt(null) }
  // botón "atrás" de Android: mientras haya algo abierto (pestaña, hoja, pantalla) dejamos UNA entrada
  // "trampa" en el historial; cada "atrás" la consume, cierra la capa de arriba y, si queda algo abierto, la repone.
  const splitId = splitFor && S.txs.some((t) => t.id === splitFor) ? splitFor : null // si la deshiciste, no hay qué repartir
  const layers = (tab !== 'home' ? 1 : 0) + (morePage ? 1 : 0) + (importing ? 1 : 0) + (pending ? 1 : 0) + (sheet ? 1 : 0) + (splitId ? 1 : 0)
  const trap = useRef(false)
  // useLayoutEffect: la trampa queda puesta en el mismo instante en que se abre la capa (useEffect espera al próximo cuadro)
  useLayoutEffect(() => { if (layers > 0 && !trap.current) { history.pushState({ trap: true }, ''); trap.current = true } })
  // el listener se registra una vez y lee siempre el estado más reciente
  const nav = useRef()
  nav.current = { splitId, sheet, importing, pending, morePage, tab, returnTo }
  useEffect(() => {
    const onPop = () => {
      const n = nav.current
      trap.current = false
      if (n.splitId) setSplitFor(null)
      else if (n.sheet) setSheet(null)
      else if (openSheets.length) { openSheets.at(-1).close(); history.pushState({ trap: true }, ''); trap.current = true }
      else if (n.importing) setImporting(false)
      else if (n.pending) setPending(false)
      else if (n.morePage && !n.returnTo) setMorePage(null)
      else if (n.tab !== 'home') { setMorePage(null); setTab(n.returnTo || 'home'); setReturnTo(null) }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  if (!S.ready) return <div class="boot">Cargando…</div>

  const nPending = S.txs.filter(isPending).length
  const nDupes = dupeGroups().length
  const openPending = () => setPending(true)
  const ph = planHeadline(), planDue = ph ? ph.due.length + ph.splits : 0
  const go = (t) => { setTab(t); setMorePage(null); setReturnTo(null); window.scrollTo(0, 0) }
  const fromDash = (t) => { go(t); setReturnTo('dash') }
  const setMore = (p) => { if (p) return setMorePage(p); setMorePage(null); if (returnTo) { setTab(returnTo); setReturnTo(null) } }

  return (
    <>
      {installEvt && !importing && !pending && (
        <div class="install-bar">
          <span>Instalá la app en tu teléfono para abrirla como cualquier otra.</span>
          <button class="btn primary sm" onClick={install}>Instalar</button>
          <button class="icon-btn sm" onClick={() => setInstallEvt(null)} aria-label="Ahora no"><Icon name="close" size={18} /></button>
        </div>
      )}
      {importing ? <ImportFlow onClose={() => setImporting(false)} onPending={() => { setImporting(false); openPending() }} />
        : pending ? <Pending onBack={() => setPending(false)} onEdit={(tx) => setSheet({ tx })} /> : (
        <>
          {tab === 'home' && <Home period={period} setPeriod={setPeriod} kind={kind} setKind={setKind} onAdd={(type) => setSheet({ type })} nPending={nPending} openPending={openPending}
            nDupes={nDupes} openDupes={() => { go('more'); setMorePage('dupes'); setReturnTo('home') }}
            alerts={cardAlerts()} openCards={() => { go('more'); setMorePage('cards'); setReturnTo('home') }}
            review={reviewProgress()} openReview={() => { go('more'); setMorePage('review'); setReturnTo('home') }}
            planInfo={planHeadline()} openPlan={() => go('plan')}
            debts={owedSummary()} openDebts={() => openDebts('home')}
            future={S.recurring.length || S.txs.some((t) => t.installment) ? pendingThisMonth() : null} openFuture={() => { go('more'); setMorePage('future'); setReturnTo('home') }}
            openCategory={(categoryId, k) => { if (!categoryId) return openPending(); setFilter({ ...EMPTY_FILTER, type: k, categoryId }); go('movs') }} />}
          {tab === 'movs' && <Movs period={period} setPeriod={setPeriod} filter={filter} setFilter={setFilter} onEdit={(tx) => setSheet({ tx })} onImport={() => setImporting(true)} openPending={openPending} />}
          {tab === 'dash' && <Dashboard anchor={dashMonth} setAnchor={setDashMonth} onEdit={(tx) => setSheet({ tx })}
            openAccounts={() => { fromDash('more'); setMorePage('accounts') }}
            openBudgets={() => { fromDash('more'); setMorePage('budgets') }}
            openFuture={() => { fromDash('more'); setMorePage('future') }}
            openCategory={(categoryId, month, q) => {
              setPeriod({ kind: 'month', anchor: `${month}-01` })
              if (!categoryId) return openPending()
              const one = (q || '').split(',').map((x) => x.trim()).filter(Boolean)
              setFilter({ ...EMPTY_FILTER, type: 'expense', categoryId, q: one.length === 1 ? one[0] : '' }); fromDash('movs')
            }} />}
          {tab === 'plan' && <main class="screen"><header class="top"><h1>Plan</h1></header><PlanPage openWealth={() => { go('more'); setMorePage('wealth'); setReturnTo('plan') }} /></main>}
          {tab === 'more' && <More onEdit={(tx) => setSheet({ tx })} page={morePage} setPage={setMore} onImport={() => setImporting(true)} nPending={nPending} openPending={openPending} />}
          <nav class="nav" aria-label="Secciones">
            <button class={tab === 'home' ? 'on' : ''} onClick={() => go('home')}><Icon name="home" /><span>Inicio</span></button>
            <button class={tab === 'movs' ? 'on' : ''} onClick={() => go('movs')}><Icon name="list" /><span>Movimientos</span>{nPending > 0 && <i class="nav-badge" aria-label={`${nPending} sin categoría`}>{nPending > 99 ? '99+' : nPending}</i>}</button>
            <button class="fab" onClick={() => setSheet({ type: tab === 'home' ? kind : 'expense' })} aria-label="Cargar movimiento"><Icon name="plus" size={28} stroke={2.5} /></button>
            <button class={tab === 'dash' ? 'on' : ''} onClick={() => go('dash')}><Icon name="chart" /><span>Resumen</span></button>
            <button class={tab === 'plan' ? 'on' : ''} onClick={() => go('plan')}><Icon name="flag" /><span>Plan</span>{planDue > 0 && <i class="nav-badge" aria-label={`${planDue} pendientes`}>{planDue}</i>}</button>
            <button class={tab === 'more' ? 'on' : ''} onClick={() => go('more')}><Icon name="more" /><span>Más</span></button>
          </nav>
        </>
      )}
      <TxSheet open={!!sheet} tx={sheet?.tx} initialType={sheet?.type || 'expense'} onClose={() => setSheet(null)} onCommission={setSplitFor} />
      <SplitSheet id={splitId} onClose={() => setSplitFor(null)} />
      <Toaster />
    </>
  )
}
