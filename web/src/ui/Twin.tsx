import { ArrowRight, ChevronLeft, ChevronRight, Home, Minus, Play, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { bottleneck, byMachine, kpis, linesIn, losses, machinesIn } from '../lib/analytics'
import { hours, kwh, num, pct, sek, stamp } from '../lib/format'
import { machineHealth } from '../lib/health'
import { failureCost, recommendations } from '../lib/recommend'
import type { Machine, Role } from '../lib/types'
import { LINE_COLORS } from './charts'
import { ROLE_VIEW } from '../lib/kpiSpecs'
import { useStore } from '../store'
import { Floor } from './Floor'
import { MachinePicture } from './iso'
import { Button, cx, IconButton, Ring, Segmented, StateBadge, stateColor } from './kit'
import { LiveStrip } from './LiveStrip'
import type { TwinData, TwinMachine, TwinScene } from './twinScene'

/** The app always opens on machine health. Only switching role during the visit brings up that role's own view. */
let lastRole: Role | null = null
/** The same colour the line has in every chart. */
const lineColor = (id: string) => getComputedStyle(document.documentElement).getPropertyValue(LINE_COLORS[id]!.slice(4, -1)).trim()
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const canDraw = (() => { let ok: boolean | null = null; return () => (ok ??= (() => { try { return !!document.createElement('canvas').getContext('webgl2') } catch { return false } })()) })()

/** Owns one scene on one canvas: loads it on demand, keeps it sized, and rests it while it is off screen. */
function useScene(make: (el: HTMLCanvasElement, S: typeof TwinScene) => TwinScene) {
  const canvas = useRef<HTMLCanvasElement>(null), [scene, setScene] = useState<TwinScene | null>(null), [failed, setFailed] = useState(!canDraw())
  useEffect(() => {
    if (failed || !canvas.current) return
    let s: TwinScene | null = null, gone = false
    const el = canvas.current, size = new ResizeObserver(() => s?.resize(el.clientWidth, el.clientHeight)), seen = new IntersectionObserver(([e]) => (e!.isIntersecting ? s?.start() : s?.stop()))
    void Promise.all([import('./twinScene'), document.fonts.load('800 20px Archivo').catch(() => [])]).then(([m]) => { if (gone) return; s = make(el, m.TwinScene); s.resize(el.clientWidth, el.clientHeight); size.observe(el); seen.observe(el); setScene(s) }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; size.disconnect(); seen.disconnect(); s?.dispose(); setScene(null) }
    // The scene is built once per mount; data reaches it through setData.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed])
  return { canvas, scene, failed }
}

type Step = { title: string; text: string; machine?: string; mode?: TwinData['mode']; action?: { label: string; run: () => void } }

export function Twin({ head }: { head: ReactNode }) {
  const { ix, ds, scope, a, go, startOrder, can, live, user } = useStore(), first = ROLE_VIEW[user.role].mode
  const [mode, setMode] = useState<TwinData['mode']>(() => (lastRole && lastRole !== user.role ? first : 'health')), [pick, setPick] = useState<string | null>(null), [hover, setHover] = useState<string | null>(null), [step, setStep] = useState(-1), [auto, setAuto] = useState(true)
  const box = useRef<HTMLDivElement>(null), tags = useRef(new Map<string, HTMLElement>())
  const { canvas, scene, failed } = useScene((el, S) => new S(el, { motion: !calm(), onPick: (id) => setPick(id), onHover: setHover, onLabels: (all) => { for (const l of all) { const t = tags.current.get(l.id); if (t) { t.style.transform = `translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px) translate(-50%,-100%)`; t.style.zIndex = String(1000 - Math.round(l.far * 4)); t.style.opacity = l.far < 24 && t.getAttribute('aria-pressed') === 'true' ? '0' : '' } } } }))
  const plant = { factory: scope.factory, line: scope.line, machine: null }
  const health = useMemo(() => new Map(machinesIn(ix, plant).map((m) => [m.id, machineHealth(ix, m)])), [ix, scope.factory, scope.line])
  const stats = useMemo(() => new Map(byMachine(ix, { ...scope, machine: null }, a).map((x) => [x.machine.id, x.k])), [ix, scope, a])
  const value = (id: string) => (mode === 'energy' ? stats.get(id)!.energyKwh : stats.get(id)!.unplannedMinutes)
  const data = useMemo<TwinData>(() => {
    const lines = linesIn(ix, plant), max = Math.max(...[...health.keys()].map(value), 1), hour = Number(ds.meta.clock.slice(11, 13))
    return {
      key: `${scope.factory}-${scope.line ?? 'all'}`, mode, hour, open: [...health.values()].some((h) => h.status === 'Running' || h.status === 'Stopped'),
      lines: lines.map((l) => { const ms = ds.machines.filter((m) => m.line === l.id), at = (m: Machine) => health.get(m.id)!, makers = ms.filter((m) => m.cycle); return { id: l.id, title: l.name.slice(0, 6), sub: l.name.slice(7), color: lineColor(l.id), makers: makers.length, flowing: live.on && makers.every((m) => at(m).status === 'Running'), machines: ms.map((m): TwinMachine => ({ id: m.id, kind: m.kind, state: at(m).state, status: live.on || at(m).status !== 'Running' ? at(m).status : 'Idle', level: value(m.id) / max })) } }),
    }
  }, [ix, ds, health, stats, mode, live.on, scope.factory, scope.line])

  const worst = [...health.values()].sort((x, y) => y.risk - x.risk)[0]!, leader = mode === 'health' ? worst : health.get([...health.keys()].reduce((x, y) => (value(y) > value(x) ? y : x)))!, chosen = health.get(scope.machine ?? pick ?? ''), sel = chosen ?? leader, k = stats.get(sel.machine.id)!
  const steps = useMemo<Step[]>(() => {
    if (step < 0) return []
    const s = { ...scope, machine: null }, all = kpis(ix, s, a), name = ix.ds.factories.find((f) => f.id === scope.factory)!, cost = failureCost(ix, worst.machine.id, a)
    const recs = recommendations(ix, s, a), first = recs.find((r) => r.key.startsWith('bottleneck'))?.line ?? data.lines[0]!.id, tight = { l: ix.line.get(first)!, b: bottleneck(ix, s, first) }
    const hungry = [...stats.entries()].sort((x, y) => y[1].energyKwh - x[1].energyKwh)[0]!, stops = losses(ix, s, a, 'machine').filter((l) => l.key.startsWith('M-'))[0], yearly = recs.filter((r) => r.valueLabel.includes('per year')).reduce((n, r) => n + r.valueSek, 0)
    return [
      { title: name.name, text: `${health.size} machines on ${data.lines.length} lines, running at ${pct(all.oee)} OEE. ${num(all.output)} good units in this period, ${pct(all.attainment, 0)} of target.` },
      { title: `${worst.machine.id} is most likely to fail next`, text: `The model gives it a ${pct(worst.risk, 0)} chance of failing within ${ds.modelCard.horizonHours} operating hours.${worst.mode ? ` The sensors match ${worst.mode.label.toLowerCase()}.` : ''} A breakdown would cost about ${sek(cost.total)}.`, machine: worst.machine.id, action: can('workorders:manage') ? { label: 'Create work order', run: () => startOrder({ machine: worst.machine.id, title: worst.mode ? `Check for ${worst.mode.label.toLowerCase()}` : 'Inspect', priority: 'urgent', type: 'condition_based', source: 'recommendation' }) } : undefined },
      { title: `${tight.b.worst.machine.id} sets the pace of ${tight.l.name}`, text: `It can make ${num(tight.b.worst.capacity, 1)} units an hour after stops. The next slowest station can make ${num(tight.b.next.capacity, 1)}, so every minute won here is a minute won for the line.`, machine: tight.b.worst.machine.id },
      ...(stops ? [{ title: `${stops.key} loses the most time`, text: `${hours(stops.minutes)} stopped in ${num(stops.events)} events, worth about ${sek(stops.cost)}. The columns show unplanned stops for every machine.`, machine: stops.key, mode: 'downtime' as const }] : []),
      { title: `${hungry[0]} uses the most electricity`, text: `${kwh(hungry[1].energyKwh)} in this period, ${kwh(hungry[1].idleKwh)} of it while the plant was closed. The columns show energy for every machine.`, machine: hungry[0], mode: 'energy' },
      { title: yearly > 0 ? `About ${sek(yearly)} a year is within reach` : 'The plant is in good shape', text: `${recs.length} recommended actions follow below. Accept one and the plant applies it, then measures what it saved. All figures here come from simulated demo data.`, action: { label: 'See the actions', run: () => { end(); setTimeout(() => document.getElementById('actions')?.scrollIntoView(), 350) } } },
    ]
    // The words stay put while a tour runs, even as the plant moves on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step < 0, scope.factory])
  const touring = step >= 0 && steps.length > 0, now = steps[Math.min(step, steps.length - 1)]
  const end = () => { setStep(-1); setMode('health'); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined) }

  useEffect(() => {
    if (lastRole && lastRole !== user.role) { setMode(first); setPick(null); scene?.goTo('home') }
    lastRole = user.role
  }, [user.role])
  useEffect(() => { scene?.setData(data) }, [scene, data])
  useEffect(() => { if (!scene || !canvas.current) return; scene.clearRight = canvas.current.clientWidth > 1000 ? 0.24 : 0; scene.resize(canvas.current.clientWidth, canvas.current.clientHeight); scene.goTo('home') }, [scene, data.key])
  useEffect(() => { scene?.select(touring ? now?.machine ?? null : pick) }, [scene, pick, touring, now])
  useEffect(() => { if (scene && pick && !touring) scene.goTo({ machine: pick }) }, [scene, pick])
  useEffect(() => { if (!scene || !now) return; setMode(now.mode ?? 'health'); scene.goTo(now.machine ? { machine: now.machine } : 'home') }, [scene, step, touring])
  useEffect(() => { if (!touring || !auto || calm() || step >= steps.length - 1) return; const t = setTimeout(() => setStep(step + 1), 9000); return () => clearTimeout(t) }, [touring, auto, step, steps.length])
  useEffect(() => { if (!touring) return; const key = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') { setAuto(false); setStep(Math.min(step + 1, steps.length - 1)) } else if (e.key === 'ArrowLeft') { setAuto(false); setStep(Math.max(step - 1, 0)) } else if (e.key === 'Escape') end() }; addEventListener('keydown', key); return () => removeEventListener('keydown', key) })
  if (failed) return <>{head}<LiveStrip /><Floor /></>

  /** Only the largest users carry a figure, so the labels stay readable. The rest show theirs on hover. */
  const top = new Set([...health.keys()].sort((x, y) => value(y) - value(x)).slice(0, 8))
  const text = (id: string) => { const h = health.get(id)!; return mode === 'energy' ? `${num(value(id) / 1000, 1)} MWh` : mode === 'downtime' ? `${num(value(id) / 60, 0)} h` : h.state === 'maintenance' ? 'Service' : h.state !== 'healthy' ? pct(h.risk, 0) : '' }
  const play = () => { setAuto(true); setPick(null); setStep(0); void box.current?.requestFullscreen?.().catch(() => undefined) }
  return (
    <div ref={box} className={cx('twin relative flex flex-col gap-4', touring && 'touring')}>
      <div className="lg:pointer-events-none lg:absolute lg:inset-x-0 lg:top-0 lg:z-20 lg:max-w-[62%]">{!touring && head}</div>
      <div className="twin-stage relative -mx-3 h-[400px] overflow-hidden sm:-mx-5 lg:h-[clamp(600px,84vh,880px)]">
        <canvas ref={canvas} className="absolute inset-0 size-full" role="img" aria-label="Three-dimensional view of the plant. Use the machine buttons to select a machine." />
        {!scene && <p role="status" className="absolute inset-0 grid place-items-center text-mute">Building the plant…</p>}
        {!touring && <div className="twin-fade pointer-events-none absolute inset-0" />}
        {scene && <div className="pointer-events-none absolute inset-0 isolate overflow-hidden">{[...health.values()].map((h) => { const id = h.machine.id, t = text(id), on = !touring && sel.machine.id === id && pick !== null, loud = on || hover === id || (mode === 'health' ? h.state !== 'healthy' : top.has(id)); return <button key={id} ref={(el) => { if (el) tags.current.set(id, el); else tags.current.delete(id) }} type="button" tabIndex={touring ? -1 : 0} aria-pressed={on} aria-label={`${id} ${h.machine.name}, ${h.state}, failure risk ${pct(h.risk, 0)}`} onClick={() => { setPick(id); if (pick === id) scene.goTo({ machine: id }) }} className={cx('num pointer-events-auto absolute top-0 left-0 flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap will-change-transform', on ? 'bg-solid text-on-solid shadow-md' : loud ? 'border border-line-strong bg-panel text-ink shadow-md' : 'bg-white/75 text-mute max-sm:hidden', touring && now?.machine !== id && !now?.mode && 'opacity-0')}><span className="size-2 rounded-full" style={{ background: h.status === 'Stopped' ? 'var(--crit)' : stateColor[h.state] }} />{id.slice(2)}{hover === id && !on ? <span className="font-normal">{h.machine.name}</span> : null}{t && (loud || mode === 'health') && <span style={on || mode !== 'health' ? undefined : { color: `var(--${h.state === 'critical' ? 'crit-ink' : h.state === 'warning' ? 'warn-ink' : 'accent'})` }}>{t}</span>}</button> })}</div>}
        {!touring && <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2 sm:left-5 lg:bottom-[116px]"><Button small kind="solid" disabled={!scene} onClick={play}><Play size={14} />Guided tour</Button><div className="glass rounded-md"><Segmented label="Show" value={mode} onChange={setMode} items={[{ id: 'health', label: 'Health' }, { id: 'energy', label: 'Energy' }, { id: 'downtime', label: 'Downtime' }]} /></div><div className="glass flex rounded-md"><IconButton label="Zoom in" onClick={() => scene?.zoom(0.8)}><Plus size={16} /></IconButton><IconButton label="Zoom out" onClick={() => scene?.zoom(1.25)}><Minus size={16} /></IconButton><IconButton label="Whole plant" onClick={() => { setPick(null); scene?.goTo('home') }}><Home size={16} /></IconButton></div><span className="hidden text-xs text-mute xl:inline">Drag to turn. Select a machine to fly to it.</span></div>}
        {touring && now && <section aria-live="polite" className="glass fade-in absolute inset-x-3 bottom-4 z-20 mx-auto max-w-2xl rounded-xl p-5 sm:bottom-8">
          <div className="mb-3 flex gap-1.5" aria-hidden>{steps.map((_, i) => <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-line-strong"><span key={`${step}-${auto}`} className={cx('block h-full bg-solid', i < step ? 'w-full' : i === step ? (auto && step < steps.length - 1 ? 'tour-bar' : 'w-full') : 'w-0')} /></span>)}</div>
          <h2 key={step} className="wide fade-in text-2xl leading-8 font-semibold">{now.title}</h2><p className="mt-1.5 text-[15px] leading-6 text-mute">{now.text}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2"><Button small disabled={step === 0} onClick={() => { setAuto(false); setStep(step - 1) }}><ChevronLeft size={15} />Back</Button>{step < steps.length - 1 && <Button small kind="solid" onClick={() => { setAuto(false); setStep(step + 1) }}>Next<ChevronRight size={15} /></Button>}{now.action && <Button small onClick={() => { setAuto(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); now.action!.run() }}>{now.action.label}</Button>}<Button small kind="plain" className="ml-auto" onClick={end}><X size={15} />End tour</Button></div>
        </section>}
      </div>
      {!touring && <aside key={sel.machine.id} className="glass fade-in flex flex-col rounded-xl p-4 lg:absolute lg:top-2 lg:right-0 lg:z-10 lg:w-[292px]" aria-live="polite">
        {!chosen && <p className="mb-1.5 text-xs text-mute">{{ health: 'Highest failure risk', energy: 'Uses the most energy', downtime: 'Most unplanned stop time' }[mode]}</p>}
        <div className="flex items-start justify-between gap-2"><div><p className="num wide text-xl leading-7 font-semibold">{sel.machine.id}</p><p className="text-mute">{sel.machine.name}</p></div><StateBadge state={sel.state} /></div>
        <div className="my-3 flex items-center gap-4"><Ring value={sel.health / 100} color={stateColor[sel.state]} size={96} label={`Health score ${num(sel.health)} of 100`}><span className="wide text-2xl leading-7 font-semibold">{num(sel.health)}</span><span className="text-xs text-mute">health</span></Ring><dl className="num flex flex-col gap-2 [&_dd]:text-base [&_dd]:leading-5 [&_dd]:font-semibold [&_dt]:text-xs [&_dt]:text-mute"><div><dt>Failure risk</dt><dd>{pct(sel.risk, 0)}</dd></div><div><dt>Remaining life</dt><dd>{sel.capped ? '400+ h' : `${num(sel.rul)} h`}</dd></div></dl></div>
        <dl className="num grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-3 [&_dd]:font-medium [&_dt]:text-xs [&_dt]:text-mute"><div><dt>Status</dt><dd>{sel.status}</dd></div><div><dt>Next service</dt><dd>{sel.next.at ? stamp(sel.next.at) : sel.next.label}</dd></div><div><dt>Unplanned stops</dt><dd>{hours(k.unplannedMinutes)}</dd></div><div><dt>Energy</dt><dd>{kwh(k.energyKwh)}</dd></div></dl>
        {sel.mode && sel.risk >= 0.25 && <p className="mt-3 text-xs text-mute">Sensors match <strong className="text-ink">{sel.mode.label.toLowerCase()}</strong>. {sel.mode.action}</p>}
        <div className="mt-4 flex flex-wrap gap-2"><Button small kind="solid" onClick={() => go(`machine-${sel.machine.id.toLowerCase()}`)}>Open machine <ArrowRight size={14} /></Button>{can('workorders:manage') && <Button small onClick={() => startOrder({ machine: sel.machine.id, source: 'manual', title: sel.mode ? `Check for ${sel.mode.label.toLowerCase()}` : '', priority: sel.state === 'critical' ? 'urgent' : 'normal' })}>Work order</Button>}</div>
      </aside>}
      {!touring && <div className="lg:absolute lg:inset-x-0 lg:bottom-3 lg:z-10"><LiveStrip /></div>}
    </div>
  )
}

/** One machine turning on a stand, moving when the real one runs. */
export function MachineStage({ id, className }: { id: string; className?: string }) {
  const { ix, ds, live } = useStore(), m = ix.machine.get(id)!, h = useMemo(() => machineHealth(ix, m), [ix, m])
  const { canvas, scene, failed } = useScene((el, S) => new S(el, { single: true, motion: !calm() }))
  useEffect(() => { scene?.setData({ key: id, mode: 'health', hour: Number(ds.meta.clock.slice(11, 13)), open: true, lines: [{ id: m.line, title: '', sub: '', color: '#257de0', flowing: false, makers: 1, machines: [{ id, kind: m.kind, state: h.state, status: live.on || h.status !== 'Running' ? h.status : 'Idle', level: 0 }] }] }) }, [scene, ds, h, id, m, live.on])
  if (failed) return <MachinePicture kind={m.kind} color={stateColor[h.state]} className={className} />
  return <div className={cx('twin-single relative', className)}><canvas ref={canvas} className="absolute inset-0 size-full cursor-grab" role="img" aria-label={`Three-dimensional model of ${id} ${m.name}. Drag to turn.`} /></div>
}
