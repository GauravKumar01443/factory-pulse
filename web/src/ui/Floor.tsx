import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { byMachine, kpis, linesIn, machinesIn } from '../lib/analytics'
import { hours, kwh, num, pct, stamp } from '../lib/format'
import { HEALTH_LABEL, machineHealth, type HealthState } from '../lib/health'
import { useStore } from '../store'
import { Glyph } from './glyph'
import { Button, cx, Panel, Segmented, StateBadge, stateColor } from './kit'

type Mode = 'health' | 'energy' | 'downtime'
const mix = (c: string, n: number) => `color-mix(in oklab, ${c} ${n}%, var(--panel))`
const wash: Record<HealthState, string> = { healthy: 'var(--raise)', warning: 'var(--warn-wash)', critical: 'var(--crit-wash)', maintenance: 'var(--accent-wash)' }

export function Floor() {
  const { ix, scope, a, go, startOrder, can } = useStore()
  const [mode, setMode] = useState<Mode>('health')
  const lines = linesIn(ix, scope), plant = { factory: scope.factory, line: scope.line, machine: null }
  const health = useMemo(() => new Map(machinesIn(ix, plant).map((m) => [m.id, machineHealth(ix, m)])), [ix, scope.factory, scope.line])
  const stats = useMemo(() => new Map(byMachine(ix, { ...scope, machine: null }, a).map((x) => [x.machine.id, x.k])), [ix, scope, a])
  const oee = useMemo(() => new Map(lines.map((l) => [l.id, kpis(ix, { ...scope, line: l.id, machine: null }, a).oee])), [ix, scope, a])
  const worst = [...health.values()].sort((x, y) => y.risk - x.risk)[0]!
  const [pick, setPick] = useState<string | null>(null)
  const sel = health.get(scope.machine ?? pick ?? '') ?? worst, k = stats.get(sel.machine.id)!
  const value = (id: string) => (mode === 'energy' ? stats.get(id)!.energyKwh : stats.get(id)!.unplannedMinutes)
  const max = Math.max(...[...health.keys()].map(value), 1)
  const cols = Math.max(...lines.map((l) => ix.ds.machines.filter((m) => m.line === l.id).length))
  return (
    <Panel title="Factory floor" sub="Select a machine to inspect it. Material flows left to right." actions={<Segmented label="Colour machines by" value={mode} onChange={setMode} items={[{ id: 'health', label: 'Health' }, { id: 'energy', label: 'Energy' }, { id: 'downtime', label: 'Downtime' }]} />} pad={false}>
      <div className="grid border-t border-line xl:grid-cols-[minmax(0,1fr)_292px]">
        <div className="overflow-x-auto px-4 py-3">
          <div className="flex min-w-[660px] flex-col gap-3.5">
            {lines.map((l) => (
              <div key={l.id} className="grid items-center gap-3" style={{ gridTemplateColumns: '104px minmax(0,1fr)' }}>
                <div><p className="leading-4 font-semibold">{l.name.replace(/^(Line \d) /, '$1\n').split('\n').map((t, i) => <span key={t} className={cx('block', i > 0 && 'font-normal')}>{t}</span>)}</p><p className="num mt-1 text-xs text-mute">OEE {pct(oee.get(l.id))}</p></div>
                <div className="relative">
                  <div aria-hidden className="belt belt-run absolute inset-x-0 top-[50px] h-2.5 rounded-full" />
                  <div className="relative grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
                    {ix.ds.machines.filter((m) => m.line === l.id).map((m) => {
                      const h = health.get(m.id)!, on = sel.machine.id === m.id, v = value(m.id)
                      const bg = mode === 'health' ? wash[h.state] : mix(mode === 'energy' ? 'var(--s1)' : 'var(--s2)', 6 + (v / max) * 62)
                      const text = mode === 'health' ? (h.state === 'maintenance' ? 'Service' : `Risk ${pct(h.risk, 0)}`) : mode === 'energy' ? kwh(v).replace(' kWh', ' kWh') : hours(v, 0)
                      return (
                        <button key={m.id} type="button" onClick={() => setPick(m.id)} aria-pressed={on} title={`${m.id} ${m.name}, ${HEALTH_LABEL[h.state]}`} className={cx('flex flex-col items-center rounded-md border px-1 pt-1.5 pb-1 text-ink transition-shadow hover:border-ink', on ? 'border-ink shadow-[inset_0_0_0_1px_var(--ink)]' : 'border-line-strong')} style={{ background: `linear-gradient(${bg},${bg}), var(--panel)` }}>
                          <Glyph kind={m.kind} className="h-11 w-full max-w-16" />
                          <span className="num narrow mt-1 flex items-center gap-1 text-xs font-semibold">{mode === 'health' && <span className="size-2 rounded-full" style={{ background: stateColor[h.state] }} />}{m.id}</span>
                          <span className="num narrow text-xs">{text}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <aside className="border-t border-line px-4 py-3 xl:border-t-0 xl:border-l" aria-live="polite">
          <div className="flex items-start justify-between gap-2"><div><p className="num text-lg leading-6 font-semibold">{sel.machine.id}</p><p className="text-mute">{sel.machine.name}</p></div><StateBadge state={sel.state} /></div>
          <dl className="num mt-3 grid grid-cols-2 gap-x-4 sm:max-xl:grid-cols-4 gap-y-2.5 [&_dt]:text-xs [&_dt]:text-mute [&_dd]:font-medium">
            <div><dt>Status</dt><dd>{sel.status}</dd></div><div><dt>Health score</dt><dd>{num(sel.health)} of 100</dd></div>
            <div><dt>Failure risk</dt><dd>{pct(sel.risk, 0)}</dd></div><div><dt>Remaining life</dt><dd>{sel.capped ? '400+ h' : `${num(sel.rul)} h`}</dd></div>
            <div><dt>Unplanned stops</dt><dd>{hours(k.unplannedMinutes)}</dd></div><div><dt>Energy</dt><dd>{kwh(k.energyKwh)}</dd></div>
            <div className="col-span-2"><dt>Next maintenance</dt><dd>{sel.next.at ? stamp(sel.next.at) : sel.next.label}{sel.next.at && sel.next.label ? `, ${sel.next.label.toLowerCase()}` : ''}</dd></div>
          </dl>
          {sel.mode && sel.risk >= 0.25 && <p className="mt-3 text-xs">Sensors match <strong>{sel.mode.label.toLowerCase()}</strong>. {sel.mode.action}</p>}
          <div className="mt-3 flex flex-wrap gap-2"><Button small kind="solid" onClick={() => go(`machine-${sel.machine.id.toLowerCase()}`)}>Open machine <ArrowRight size={14} /></Button>{can('workorders:manage') && <Button small onClick={() => startOrder({ machine: sel.machine.id, source: 'manual', title: sel.mode ? `Check for ${sel.mode.label.toLowerCase()}` : '' })}>Work order</Button>}</div>
        </aside>
      </div>
    </Panel>
  )
}
