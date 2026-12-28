import { Bell, Bot, Calculator, ChevronDown, Factory, FileText, Gauge, LayoutDashboard, LogOut, Menu, Pause, Play, Search, Settings2, SlidersHorizontal, TimerOff, Wrench, X, Zap } from 'lucide-react'
import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { API } from './lib/api'
import { dayDate, linesIn, machinesIn } from './lib/analytics'
import { fmtDayLong, plantDate, plural } from './lib/format'
import { ROLE_VIEW } from './lib/kpiSpecs'
import { periodLabel } from './lib/recommend'
import type { Permission, Role } from './lib/types'
import { Alerts } from './pages/Alerts'
import { Assistant } from './pages/Assistant'
import { Downtime } from './pages/Downtime'
import { Energy } from './pages/Energy'
import { MachinePage } from './pages/Machine'
import { Maintenance } from './pages/Maintenance'
import { Overview } from './pages/Overview'
import { Production } from './pages/Production'
import { ReportsArea } from './pages/Reports'
import { Settings } from './pages/Settings'
import { PACES, ROLES, useStore } from './store'
import { Button, cx, Field, IconButton, Segmented, Select } from './ui/kit'
import { AlertRow, OrderDialog } from './ui/shared'

const NAV = [
  { hash: 'overview', label: 'Overview', icon: LayoutDashboard }, { hash: 'maintenance', label: 'Predictive maintenance', icon: Wrench }, { hash: 'energy', label: 'Energy intelligence', icon: Zap }, { hash: 'production', label: 'Production analytics', icon: Gauge },
  { hash: 'downtime', label: 'Downtime analysis', icon: TimerOff }, { hash: 'assistant', label: 'AI assistant', icon: Bot }, { hash: 'reports', label: 'Reports', icon: FileText }, { hash: 'preferences', label: 'Settings', icon: Settings2 },
]
/** Pages that only some roles have in their menu. Everyone else reaches them through Reports, the bell or search. */
const EXTRA = [{ hash: 'business-case', label: 'Financial impact', icon: Calculator }, { hash: 'simulator', label: 'Scenario simulator', icon: SlidersHorizontal }, { hash: 'alerts', label: 'Alerts', icon: Bell }]
const menuFor = (role: Role) => {
  const pages = ROLE_VIEW[role].pages, mine = pages.map((h) => [...NAV, ...EXTRA].find((n) => n.hash === h)!)
  return pages.length ? { mine: [NAV[0]!, ...mine], more: NAV.slice(1).filter((n) => !pages.includes(n.hash)) } : { mine: NAV, more: [] }
}
const CANNOT: Record<Permission, string> = { 'workorders:manage': 'create work orders', 'alerts:manage': 'handle alerts', 'recommendations:decide': 'decide on recommendations', 'assumptions:edit': 'change financial assumptions', 'reports:export': 'export reports' }
const limits = (role: Role) => { const no = (Object.keys(CANNOT) as Permission[]).filter((p) => !ROLES[role].grants.includes(p)); return no.length ? `Cannot ${new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(no.map((p) => CANNOT[p]))}.` : 'Can change everything.' }
const sectionOf = (r: string) => (r.startsWith('machine-') ? 'maintenance' : r === 'business-case' || r === 'simulator' ? 'reports' : r)

/** A button with a panel under it that closes on outside click or Escape. */
function Pop({ label, button, children, className, wide }: { label: string; button: React.ReactNode; children: (close: () => void) => React.ReactNode; className?: string; wide?: boolean }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', out); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc) }
  }, [open])
  return <div ref={ref} className="relative"><button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className={className}>{button}</button>{open && <div className={cx('fade-in absolute right-0 z-40 mt-1.5 rounded-lg border border-line-strong bg-panel p-3 shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:top-14', wide ? 'w-[400px] max-sm:w-auto' : 'w-72 max-sm:w-auto')}>{children(() => setOpen(false))}</div>}</div>
}

function SearchBox() {
  const { ds, ix, alerts, orders, go, setScope } = useStore(), [q, setQ] = useState(''), [on, setOn] = useState(false), [at, setAt] = useState(0), ref = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select'))) { e.preventDefault(); ref.current?.focus() } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    const has = (...s: (string | null)[]) => s.some((x) => x?.toLowerCase().includes(t))
    return [
      ...NAV.filter((n) => has(n.label)).map((n) => ({ kind: 'Page', text: n.label, run: () => go(n.hash) })),
      ...[['Scenario simulator', 'simulator'], ['Financial impact', 'business-case'], ['Alerts', 'alerts']].filter(([l]) => has(l!)).map(([l, h]) => ({ kind: 'Page', text: l!, run: () => go(h!) })),
      ...ds.machines.filter((m) => has(m.id, m.id.replace('-', ''), m.name, m.kind)).slice(0, 7).map((m) => ({ kind: 'Machine', text: `${m.id} ${m.name}`, run: () => { const f = ix.line.get(m.line)!.factory; setScope({ factory: f }); go(`machine-${m.id.toLowerCase()}`) } })),
      ...ds.lines.filter((l) => has(l.name, l.product)).map((l) => ({ kind: 'Line', text: l.name, run: () => { setScope({ factory: l.factory }); setScope({ line: l.id }); go('production') } })),
      ...orders.filter((o) => has(o.id) || (o.status !== 'done' && has(o.title))).slice(0, 4).map((o) => ({ kind: 'Work order', text: `${o.id} ${o.title}`, run: () => go(`machine-${o.machine.toLowerCase()}`) })),
      ...alerts.filter((x) => has(x.id) || (x.status !== 'resolved' && has(x.title))).slice(0, 4).map((x) => ({ kind: 'Alert', text: x.title, run: () => go('alerts') })),
    ].slice(0, 12)
  }, [q, ds, ix, alerts, orders, go, setScope])
  const run = (i: number) => { hits[i]?.run(); setQ(''); setOn(false); ref.current?.blur() }
  return (
    <div ref={box} className="relative w-full md:max-w-64" onBlur={(e) => { if (!box.current?.contains(e.relatedTarget)) setOn(false) }}>
      <Search size={15} className="pointer-events-none absolute top-2.5 left-2.5 text-mute" aria-hidden />
      <input ref={ref} id="global-search" type="search" role="combobox" aria-expanded={on && hits.length > 0} aria-controls="search-hits" aria-label="Search machines, lines, orders and pages" placeholder="Search" title="Press / to search" className={cx(Field, 'pl-8')} value={q} onFocus={() => setOn(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOn(true) }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, hits.length - 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)) } else if (e.key === 'Enter') run(at); else if (e.key === 'Escape') { setQ(''); ref.current?.blur() } }} />
      {on && q.trim() && <ul id="search-hits" role="listbox" className="fade-in absolute left-0 z-40 mt-1.5 max-h-96 w-80 max-w-[calc(100vw-24px)] overflow-y-auto rounded-lg border border-line-strong bg-panel p-1 shadow-lg">{hits.length ? hits.map((h, i) => <li key={i} role="option" aria-selected={i === at}><button type="button" tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={() => run(i)} onPointerEnter={() => setAt(i)} className={cx('flex w-full items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-left', i === at && 'bg-raise')}><span className="truncate">{h.text}</span><span className="shrink-0 text-xs text-mute">{h.kind}</span></button></li>) : <li className="px-2.5 py-2 text-mute">Nothing found</li>}</ul>}
    </div>
  )
}

function PlantClock() {
  const { ds, live } = useStore(), [sure, setSure] = useState(false), t = plantDate(ds.meta.clock)
  const time = `${fmtDayLong(t)}, ${ds.meta.clock.slice(11)}`
  return (
    <div className="flex items-center gap-1">
      {!API && <IconButton label={live.on ? 'Pause the plant' : 'Run the plant'} onClick={() => live.setOn(!live.on)}>{live.on ? <Pause size={16} /> : <Play size={16} />}</IconButton>}
      <Pop label={`Plant time ${time}`} className="flex h-9 items-center gap-2 rounded-md px-1.5 hover:bg-raise" button={<><span className={cx('size-2 shrink-0 rounded-full', live.on ? 'bg-good' : 'bg-quiet')} /><span className="num text-left text-xs leading-4 font-medium whitespace-nowrap">{time}<span className="block font-normal text-mute">{live.on ? 'Live' : API ? 'No new data' : 'Paused'}, demo data</span></span></>}>{() => (
        <div className="flex flex-col gap-3"><p>{API ? 'The clock follows the hours received from the plant.' : 'The simulated plant runs on its own clock. Machines wear, stop and get repaired as time passes, and your work orders and accepted measures change what happens.'}</p>
          {!API && <><div><p className="mb-1 text-xs text-mute">One plant hour takes {plural(live.pace, 'second')}</p><Segmented label="Pace" value={String(live.pace)} onChange={(v) => live.setPace(Number(v))} items={PACES.map((p) => ({ id: String(p.s), label: p.label }))} /></div>
            <div className="border-t border-line pt-3"><p className="mb-2 text-xs text-mute">Your session is saved in this browser.</p><Button small onClick={() => (sure ? void live.restart() : setSure(true))}>{sure ? 'Discard everything and restart' : 'Start over from 19 Dec'}</Button></div></>}
          <dl className="flex flex-col gap-1 border-t border-line pt-3 text-xs [&_div]:flex [&_div]:justify-between [&_dt]:text-mute"><div><dt>Sensors reporting</dt><dd className="num">{ds.sensors.length}</dd></div><div><dt>Risk model</dt><dd>{ds.modelCard.version}</dd></div></dl></div>)}
      </Pop>
    </div>
  )
}

function DateRange() {
  const { ix, scope, setScope } = useStore(), last = ix.ds.meta.days - 1, span = scope.to - scope.from + 1
  const iso = (d: number) => dayDate(ix, d).toISOString().slice(0, 10), parse = (v: string) => Math.round((Date.parse(`${v}T06:00:00Z`) - ix.start.getTime()) / 864e5)
  const clamp = (d: number) => Math.min(last, Math.max(0, d))
  const presets = [['Last day', 1], ['Last 7 days', 7], ['Last 14 days', 14], ['Last 30 days', 30], ['Last 13 weeks', 91]] as const
  return (
    <Pop label="Date range" className="num flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-panel px-2.5 whitespace-nowrap hover:bg-raise" button={<>{scope.to > last ? 'Today so far' : (scope.to === last && presets.find((p) => p[1] === span)?.[0]) || periodLabel(ix, scope)}<ChevronDown size={14} /></>}>
      {(close) => <div className="flex flex-col gap-1">{ix.ds.meta.hours % 24 > 0 && <button type="button" onClick={() => { setScope({ from: last + 1, to: last + 1 }); close() }} className={cx('rounded-md px-2.5 py-1.5 text-left hover:bg-raise', scope.to > last && 'bg-raise font-semibold')}>Today so far</button>}{presets.map(([l, n]) => <button key={l} type="button" onClick={() => { setScope({ from: last - n + 1, to: last }); close() }} className={cx('rounded-md px-2.5 py-1.5 text-left hover:bg-raise', scope.to === last && span === n && 'bg-raise font-semibold')}>{l}</button>)}
        <div className="mt-1 grid grid-cols-2 gap-2 border-t border-line pt-2.5 text-xs font-medium"><label>From<input id="range-from" type="date" className={cx(Field, 'mt-1 px-2')} min={iso(0)} max={iso(scope.to)} value={iso(Math.min(scope.from, last))} onChange={(e) => e.target.value && setScope({ from: Math.min(clamp(parse(e.target.value)), scope.to) })} /></label><label>To<input id="range-to" type="date" className={cx(Field, 'mt-1 px-2')} min={iso(scope.from)} max={iso(last)} value={iso(Math.min(scope.to, last))} onChange={(e) => e.target.value && setScope({ to: Math.max(clamp(parse(e.target.value)), scope.from) })} /></label></div>
        <p className="mt-1 text-xs text-mute">Finished days: {periodLabel(ix, { ...scope, from: 0, to: last })}.</p></div>}
    </Pop>
  )
}

export function App() {
  const { ds, ix, scope, setScope, user, setRole, signOut, alerts, route, go, toasts, toast } = useStore()
  const [menu, setMenu] = useState(false), nav = menuFor(user.role), section = nav.mine.some((n) => n.hash === route) ? route : sectionOf(route)
  useEffect(() => setMenu(false), [route])
  const open = alerts.filter((x) => x.factory === scope.factory && x.status === 'open'), lines = linesIn(ix, { ...scope, line: null })
  const filters = !['assistant', 'preferences'].includes(section) && !route.startsWith('machine-'), reset = scope.line || scope.machine || scope.shift !== null
  const page = route.startsWith('machine-') ? <MachinePage key={route} id={route.slice(8).toUpperCase()} /> : { maintenance: <Maintenance />, energy: <Energy />, production: <Production />, downtime: <Downtime />, assistant: <Assistant />, reports: <ReportsArea tab="reports" />, 'business-case': <ReportsArea tab="business-case" />, simulator: <ReportsArea tab="simulator" />, alerts: <Alerts />, preferences: <Settings /> }[route] ?? <Overview />
  const link = ({ hash, label, icon: I }: (typeof NAV)[number]) => <li key={hash}><a href={`#${hash}`} aria-current={section === hash ? 'page' : undefined} className={cx('flex h-10 items-center gap-2.5 rounded-md px-2.5 font-medium', section === hash ? 'bg-[#1e3040] text-white shadow-[inset_3px_0_0_#57a5f2]' : 'hover:bg-[#162636] hover:text-white')}><I size={17} aria-hidden />{label}</a></li>
  return (
    <div className="flex h-full">
      {menu && <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 bg-black/45 lg:hidden" style={{ background: 'rgb(0 0 0 / .45)' }} onClick={() => setMenu(false)} />}
      <nav aria-label="Main" className={cx('z-50 flex w-58 border-r border-[#1e2e3d] shrink-0 flex-col bg-rail text-[#a9bac8] max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:transition-transform', !menu && 'max-lg:invisible max-lg:-translate-x-full')}>
        <a href="#overview" className="flex h-14 items-center gap-2.5 px-4 text-[17px] font-semibold text-white"><svg viewBox="0 0 28 28" className="size-7" aria-hidden><rect width="28" height="28" rx="5" fill="#fff" /><path d="M4 20v-7l5 3v-3l5 3V9h3v11z" fill="#15191c" /><path d="M17 15h2l1.500-4 2 8 1.500-4h2" fill="none" stroke="#257de0" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg><span className="narrow">Factory Pulse</span></a>
        <ul className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2">{nav.mine.map(link)}{nav.more.length > 0 && <li className="mt-3 border-t border-[#1e2e3d] px-2.5 pt-3 pb-1 text-xs">More</li>}{nav.more.map(link)}</ul>
        <div className="border-t border-[#1e2e3d] px-4 py-3 text-xs"><p className="font-semibold text-white">Demo data</p><p>A simulated plant that runs live. No real equipment, company or result is shown.</p></div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="dusk z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:px-5">
          <IconButton label="Open menu" className="lg:hidden" onClick={() => setMenu(true)}><Menu size={19} /></IconButton>
          <label className="relative"><span className="sr-only">Factory</span><Factory size={15} className="pointer-events-none absolute top-2.5 left-2.5 text-mute" aria-hidden /><Select className="pl-8 font-medium max-sm:max-w-40" value={scope.factory} onChange={(e) => { setScope({ factory: e.target.value }); if (route.startsWith('machine-')) go('maintenance') }}>{ds.factories.map((f) => <option key={f.id} value={f.id}>{f.short}</option>)}</Select></label>
          <DateRange />
          <div className="order-last flex w-full justify-start md:order-none md:w-auto md:flex-1 md:justify-center"><SearchBox /></div>
          <div className="ml-auto flex items-center gap-1">
            {window.claude && createElement('claude-share')}
            <PlantClock />
            <Pop wide label={`Notifications, ${open.length} open`} className="relative grid size-9 place-items-center rounded-md hover:bg-raise" button={<><Bell size={18} />{open.length > 0 && <span className="num absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#c22728] px-1 text-[11px] font-semibold text-white">{open.length}</span>}</>}>{(close) => <div><div className="mb-2 flex items-center justify-between"><p className="font-semibold">Open alerts</p><Button small kind="plain" onClick={() => { go('alerts'); close() }}>All alerts</Button></div>{open.length ? <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">{open.slice(0, 6).map((x) => <AlertRow key={x.id} alert={x} compact />)}</ul> : <p className="py-3 text-mute">Nothing new. Acknowledged alerts are on the alerts page.</p>}</div>}</Pop>
            <Pop label={`Account, ${user.name}`} className="flex h-9 items-center gap-2 rounded-md px-1.5 text-left hover:bg-raise" button={<><span className="grid size-7 place-items-center rounded-full bg-solid text-xs font-semibold text-on-solid">{user.name.split(' ').map((n) => n[0]).join('')}</span><span className="hidden leading-4 whitespace-nowrap lg:block"><span className="block font-medium">{user.name}</span><span className="block text-xs text-mute">{ROLES[user.role].label}</span></span><ChevronDown size={14} /></>}>{(close) => <div className="flex flex-col gap-2"><p><span className="font-semibold">{user.name}</span><span className="block text-xs text-mute">{ROLES[user.role].label}</span></p>{signOut ? <Button onClick={signOut}><LogOut size={15} />Sign out</Button> : <><p className="border-t border-line pt-2 text-xs text-mute">See the plant as another role. The start page, menu and what you may change follow the role.</p><ul>{(Object.keys(ROLES) as Role[]).map((r) => <li key={r}><button type="button" aria-pressed={r === user.role} onClick={() => { setRole(r); go('overview'); document.querySelector('main')?.scrollTo(0, 0); toast(`Now viewing as ${ROLES[r].label.toLowerCase()}. ${limits(r)}`); close() }} className={cx('w-full rounded-md px-2.5 py-1.5 text-left hover:bg-raise', r === user.role && 'bg-raise font-semibold')}>{ROLES[r].label}<span className="block text-xs font-normal text-mute">{ROLES[r].focus}</span></button></li>)}</ul></>}</div>}</Pop>
          </div>
        </header>
        <main className="flex-1 overflow-x-hidden overflow-y-auto" tabIndex={-1}>
          {filters && <div className="dusk flex items-center gap-2 overflow-x-auto px-3 pt-3 max-sm:*:shrink-0 sm:flex-wrap sm:px-5 max-sm:[&>select]:max-w-44">
            <Select aria-label="Production line" value={scope.line ?? ''} onChange={(e) => setScope({ line: e.target.value || null })}><option value="">All lines</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
            <Select aria-label="Machine" value={scope.machine ?? ''} onChange={(e) => setScope({ machine: e.target.value || null })}><option value="">All machines</option>{machinesIn(ix, { ...scope, machine: null }).map((m) => <option key={m.id} value={m.id}>{m.id} {m.name}</option>)}</Select>
            <Select aria-label="Shift" value={scope.shift ?? ''} onChange={(e) => setScope({ shift: e.target.value === '' ? null : Number(e.target.value) })}><option value="">All shifts</option>{ds.meta.shifts.map((s) => <option key={s.id} value={s.id}>{s.name} {s.start} to {s.end}</option>)}</Select>
            {reset && <Button kind="plain" onClick={() => setScope({ line: null, machine: null, shift: null })}><X size={14} />Clear filters</Button>}
          </div>}
          <div className={cx('mx-auto max-w-[1520px] px-3 py-4 sm:px-5', route === 'assistant' && 'h-full')}>{page}</div>
        </main>
      </div>
      <OrderDialog />
      <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2" role="status">{toasts.map((t) => <p key={t.id} className={cx('fade-in rounded-md px-4 py-2.5 font-medium shadow-lg', t.tone !== 'ok' ? 'bg-[#b32224] text-white' : 'bg-solid text-on-solid')}>{t.text}</p>)}</div>
    </div>
  )
}
