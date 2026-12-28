import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { byMachine, kpis, linesIn, machinesIn } from '../lib/analytics'
import { hours, kwh, num, pct, stamp } from '../lib/format'
import { HEALTH_LABEL, machineHealth, type HealthState } from '../lib/health'
import { useStore } from '../store'
import { Box, Face, Model, project, type P3 } from './iso'
import { Button, cx, Ring, Segmented, StateBadge, stateColor } from './kit'

type Mode = 'health' | 'energy' | 'downtime'
const PITCH = 90, LANE = 126, X0 = 112
const COOL = ['#1d3a57', '#22507c', '#2769a6', '#2f82d0', '#57a5f2'], WARM = ['#3a2c27', '#6a3f28', '#a0542a', '#d56c2e', '#ff8f4d']
const lamp: Record<HealthState, string> = { healthy: '#35d07f', warning: '#ffbf3c', critical: '#ff5a5a', maintenance: '#62a8ff' }
const path = (v: P3[]) => v.map((p) => project(p).join(',')).join(' ')

export function Floor() {
  const { ix, scope, a, go, startOrder, can, live } = useStore()
  const [mode, setMode] = useState<Mode>('health'), [pick, setPick] = useState<string | null>(null)
  const lines = linesIn(ix, scope), plant = { factory: scope.factory, line: scope.line, machine: null }
  const health = useMemo(() => new Map(machinesIn(ix, plant).map((m) => [m.id, machineHealth(ix, m)])), [ix, scope.factory, scope.line])
  const stats = useMemo(() => new Map(byMachine(ix, { ...scope, machine: null }, a).map((x) => [x.machine.id, x.k])), [ix, scope, a])
  const oee = useMemo(() => new Map(lines.map((l) => [l.id, kpis(ix, { ...scope, line: l.id, machine: null }, a).oee])), [ix, scope, a])
  const sel = health.get(scope.machine ?? pick ?? '') ?? [...health.values()].sort((x, y) => y.risk - x.risk)[0]!, k = stats.get(sel.machine.id)!
  const value = (id: string) => (mode === 'energy' ? stats.get(id)!.energyKwh : stats.get(id)!.unplannedMinutes), max = Math.max(...[...health.keys()].map(value), 1)
  const cols = Math.max(...lines.map((l) => ix.ds.machines.filter((m) => m.line === l.id).length)), W = X0 + cols * PITCH + 62, D = lines.length * LANE + 14
  const left = project([0, D, 0])[0] - 10, right = project([W, 0, 0])[0] + 10, bottom = project([W, D, 0])[1] + 16, top = -66

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section aria-label="Factory floor" className="relative overflow-hidden rounded-xl border border-line bg-[#0b141e]">
        <div className="absolute inset-x-4 top-3.5 z-10 flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-[15px] font-semibold">Factory floor</h2><p className="text-xs text-mute">{{ health: 'Select a machine to inspect it. A red dot means critical or stopped.', energy: 'Energy used in the selected period, MWh. Brighter means more.', downtime: 'Unplanned stops in the selected period, hours. Brighter means more.' }[mode]}</p></div><Segmented label="Colour machines by" value={mode} onChange={setMode} items={[{ id: 'health', label: 'Health' }, { id: 'energy', label: 'Energy' }, { id: 'downtime', label: 'Downtime' }]} /></div>
        <div className="overflow-x-auto pt-14 max-sm:pt-26 xl:pt-4">
          <svg viewBox={`${left} ${top} ${right - left} ${bottom - top}`} className="block w-full min-w-[720px]" role="group" aria-label="Machines on the factory floor">
            <Box at={[0, 0, -9]} s={[W, D, 9]} t={{ top: '#13212f', left: '#0e1a26', right: '#0a141e' }} />
            {Array.from({ length: Math.floor(W / 46) }, (_, i) => <polyline key={i} points={path([[(i + 1) * 46, 0, 0], [(i + 1) * 46, D, 0]])} stroke="#1a2b3b" strokeWidth="1" />)}
            {lines.map((l, row) => {
              const y = row * LANE + 16, ms = ix.ds.machines.filter((m) => m.line === l.id), running = live.on && ms.some((m) => m.cycle && health.get(m.id)!.status === 'Running') && !ms.some((m) => m.cycle && health.get(m.id)!.status === 'Stopped'), makers = ms.filter((m) => m.cycle).length, end = X0 + makers * PITCH + 8, [dx, dy] = project([PITCH / 2, 0, 0]), [lx, ly] = project([10, y + 16, 1])
              return (
                <g key={l.id}>
                  <Face p={[[6, y - 10, 0.5], [W - 8, y - 10, 0.5], [W - 8, y + 74, 0.5], [6, y + 74, 0.5]]} fill="#182938" />
                  {ms.map((m, i) => {
                    const h = health.get(m.id)!, on = sel.machine.id === m.id, v = value(m.id) / max, [ox, oy] = project([X0 + i * PITCH, y, 0]), [tx, ty] = project([28, 20, 66]), flagged = h.state !== 'healthy'
                    const pad = mode === 'health' ? lamp[h.state] : (mode === 'energy' ? COOL : WARM)[Math.min(4, Math.floor(v * 5))]!, quiet = mode === 'health' && !flagged
                    const text = mode === 'health' ? (h.state === 'maintenance' ? 'Service' : h.risk >= 0.05 && flagged ? pct(h.risk, 0) : '') : mode === 'energy' ? num(value(m.id) / 1000, 1) : num(value(m.id) / 60, 0), wide = text ? 78 + text.length * 8.6 : 62
                    return (
                      <g key={m.id} transform={`translate(${ox} ${oy})`} role="button" tabIndex={0} aria-pressed={on} aria-label={`${m.id} ${m.name}, ${HEALTH_LABEL[h.state]}, failure risk ${pct(h.risk, 0)}`} className="machine cursor-pointer" onClick={() => setPick(m.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPick(m.id) } }}>
                        <title>{`${m.id} ${m.name}`}</title>
                        <polygon points={path([[-9, -7, 1], [65, -7, 1], [65, 45, 1], [-9, 45, 1]])} fill={quiet ? '#203546' : pad} fillOpacity={quiet ? 1 : mode === 'health' ? 0.32 : 0.95} stroke={on ? '#ffffff' : quiet ? '#2b4358' : pad} strokeWidth={on ? 2.4 : 1.2} className={cx(h.state === 'critical' && mode === 'health' && 'pulse')} />
                        <g className="lift" opacity={h.status === 'Idle' ? 0.72 : 1}><Model kind={m.kind} /></g>
                        <g transform={`translate(${tx} ${ty})`}><rect x={-wide / 2} y="-14" width={wide} height="26" rx="13" fill={on ? '#ffffff' : '#0b141e'} fillOpacity={on ? 1 : 0.88} stroke={mode !== 'health' ? pad : flagged ? lamp[h.state] : '#2b4358'} strokeWidth="1.2" /><circle cx={-wide / 2 + 13} cy="-1" r="4.5" fill={mode !== 'health' ? pad : h.status === 'Stopped' ? lamp.critical : h.status === 'Idle' ? '#6d7f8e' : lamp[h.state]} /><text textAnchor="middle" x="6" y="4.500" fontSize="16" fontWeight="650" fill={on ? '#0b141e' : '#e8eef3'} className="num">{m.id.slice(2)}{text && <tspan fontWeight="500" dx="5" fill={on ? '#0b141e' : flagged && mode === 'health' ? lamp[h.state] : '#b8c6d2'}>{text}</tspan>}</text></g>
                      </g>
                    )
                  })}
                  <Box at={[X0 - 18, y + 53, 1]} s={[end - X0 + 18, 14, 5]} t={{ top: '#3a4d5e', left: '#263644', right: '#1c2935' }} />
                  <g className={running ? 'parts' : undefined} style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as React.CSSProperties}>{Array.from({ length: makers * 2 - 1 }, (_, i) => <g key={i} transform={`translate(${project([X0 - 12 + (i * PITCH) / 2, y + 56, 6]).join(' ')})`}><Box at={[0, 0, 0]} s={[10, 8, 6]} t={{ top: '#ffcf8f', left: '#e79a4a', right: '#b8712c' }} /></g>)}</g>
                  {Array.from({ length: 4 }, (_, i) => <Box key={i} at={[X0 + ms.length * PITCH + 2 + (i % 2) * 17, y + 26 + Math.floor(i / 2) * 17, 1]} s={[15, 15, 9 + ((i * 7 + row * 5) % 3) * 8]} t={{ top: '#f0cf9f', left: '#d3a56b', right: '#a67a45' }} />)}
                  <g transform={`matrix(0.88 0.4 -0.88 0.4 ${lx} ${ly})`} fill="#e8eef3"><text y="16" fontSize="26" fontWeight="700">{l.name.replace(/^(Line \d) .*/, '$1')}</text><text y="38" fontSize="18" fontWeight="600" fill="#6fb0ff" className="num">{pct(oee.get(l.id), 0)} OEE</text></g>
                </g>
              )
            })}
          </svg>
        </div>
      </section>

      <aside className="flex flex-col rounded-xl border border-line bg-panel p-4" aria-live="polite">
        <div className="flex items-start justify-between gap-2"><div><p className="num wide text-xl leading-7 font-semibold">{sel.machine.id}</p><p className="text-mute">{sel.machine.name}</p></div><StateBadge state={sel.state} /></div>
        <div className="my-3 flex items-center gap-4 max-xl:justify-start"><Ring value={sel.health / 100} color={stateColor[sel.state]} size={96} label={`Health score ${num(sel.health)} of 100`}><span className="wide text-2xl leading-7 font-semibold">{num(sel.health)}</span><span className="text-xs text-mute">health</span></Ring><dl className="num flex flex-col gap-2 [&_dd]:text-base [&_dd]:leading-5 [&_dd]:font-semibold [&_dt]:text-xs [&_dt]:text-mute"><div><dt>Failure risk</dt><dd>{pct(sel.risk, 0)}</dd></div><div><dt>Remaining life</dt><dd>{sel.capped ? '400+ h' : `${num(sel.rul)} h`}</dd></div></dl></div>
        <dl className="num grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-3 sm:max-xl:grid-cols-4 [&_dd]:font-medium [&_dt]:text-xs [&_dt]:text-mute">
          <div><dt>Status</dt><dd>{sel.status}</dd></div><div><dt>Next service</dt><dd>{sel.next.at ? stamp(sel.next.at) : sel.next.label}</dd></div><div><dt>Unplanned stops</dt><dd>{hours(k.unplannedMinutes)}</dd></div><div><dt>Energy</dt><dd>{kwh(k.energyKwh)}</dd></div>
        </dl>
        {sel.mode && sel.risk >= 0.25 && <p className="mt-3 text-xs text-mute">Sensors match <strong className="text-ink">{sel.mode.label.toLowerCase()}</strong>. {sel.mode.action}</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-4"><Button small kind="solid" onClick={() => go(`machine-${sel.machine.id.toLowerCase()}`)}>Open machine <ArrowRight size={14} /></Button>{can('workorders:manage') && <Button small onClick={() => startOrder({ machine: sel.machine.id, source: 'manual', title: sel.mode ? `Check for ${sel.mode.label.toLowerCase()}` : '', priority: sel.state === 'critical' ? 'urgent' : 'normal' })}>Work order</Button>}</div>
      </aside>
    </div>
  )
}
