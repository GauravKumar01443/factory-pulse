import { useMemo } from 'react'
import { energy, kpis, machinesIn } from '../lib/analytics'
import { num, pct, plural } from '../lib/format'
import { machineHealth } from '../lib/health'
import { useStore } from '../store'
import { cx } from './kit'

/** The plant this hour: what runs, what is stopped and how the current day is going. */
export function LiveStrip() {
  const { ix, ds, scope, a, go } = useStore(), day = ds.meta.days, into = ds.meta.hours % 24
  const m = useMemo(() => {
    const where = { factory: scope.factory, line: scope.line, machine: scope.machine, shift: null }, h = machinesIn(ix, where).map((x) => machineHealth(ix, x))
    const last = Math.floor((ds.meta.hours - 1) / 24), load = energy(ix, { ...where, from: last, to: last }).series.at(-1) ?? 0
    const stops = ds.downtime.slice(-250).filter((e) => e.startMin + e.minutes >= ds.meta.hours * 60 && ix.line.get(e.line)!.factory === scope.factory && (!scope.line || e.line === scope.line) && e.category !== 'planned_maintenance')
    return { h, load, stops, today: into ? kpis(ix, { ...where, from: day, to: day }, a) : null, open: !h.every((x) => x.status === 'Idle' || x.status === 'In maintenance') }
  }, [ix, ds, scope.factory, scope.line, scope.machine, a, day, into])
  const service = m.h.filter((x) => x.status === 'In maintenance'), t = m.today
  const cells: [string, string, string][] = [
    ['Running now', `${m.h.filter((x) => x.status === 'Running').length} of ${m.h.length}`, m.open ? (service.length ? `${service.map((x) => x.machine.id).join(', ')} in service` : 'No machine in service') : 'Plant closed'],
    ['Load this hour', `${num(m.load)} kW`, 'All metered machines'],
    ['Good units today', t?.target ? num(t.output) : '–', t?.target ? `${pct(t.attainment, 0)} of target so far` : 'Nothing scheduled yet'],
    ['OEE today', pct(t?.oee ?? null), t?.oee ? 'Since 06:00' : 'Nothing scheduled yet'],
  ]
  return (
    <section aria-label="Plant right now" className="grid overflow-hidden rounded-lg border border-line bg-panel md:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.6fr)] max-md:grid-cols-2">
      {cells.map(([l, v, n]) => <div key={l} className="border-line px-3.5 py-2.5 max-md:border-b md:border-r"><p className="text-xs text-mute">{l}</p><p className="narrow text-lg leading-6 font-semibold">{v}</p><p className="text-xs text-mute">{n}</p></div>)}
      <div className="px-3.5 py-2.5 max-md:col-span-2"><p className="text-xs text-mute">{m.stops.length ? plural(m.stops.length, 'stop') + ' in progress' : 'Stops in progress'}</p>
        {m.stops.length ? <ul className="num mt-0.5 max-h-10 overflow-y-auto text-xs">{m.stops.map((e) => <li key={e.id}><button type="button" className={cx('text-left hover:underline', !e.machine && 'font-semibold')} onClick={() => go(e.machine ? `machine-${e.machine.toLowerCase()}` : 'downtime')}>{e.machine ?? ix.line.get(e.line)!.name}: {e.cause.toLowerCase()}, {e.minutes} min</button></li>)}</ul> : <p className="mt-0.5">{m.open ? 'None. Every scheduled machine is available.' : 'None. The plant is closed.'}</p>}
      </div>
    </section>
  )
}
