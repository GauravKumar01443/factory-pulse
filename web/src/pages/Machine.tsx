import { ArrowLeft, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { categoryLabel, dayDate, kpis, reliability, segmentsIn } from '../lib/analytics'
import { cap, fmtDay, hours, kwh, num, pct, sek, stamp, toIso } from '../lib/format'
import { machineHealth } from '../lib/health'
import { failureCost } from '../lib/recommend'
import type { SensorKind } from '../lib/types'
import { useStore } from '../store'
import { TimeChart } from '../ui/charts'
import { MachineStage } from '../ui/Twin'
import { Band, Button, cx, Empty, Note, Panel, Ring, Segmented, SimpleTable, Stat, StatRow, StateBadge, stateColor } from '../ui/kit'

const SENSORS: { k: SensorKind; name: string; unit: string; d: number }[] = [{ k: 'vib', name: 'Vibration', unit: 'mm/s RMS', d: 1 }, { k: 'temp', name: 'Temperature', unit: '°C', d: 0 }, { k: 'pres', name: 'Pressure', unit: 'bar', d: 0 }, { k: 'cur', name: 'Motor current', unit: 'A', d: 0 }]
type Span = '72' | '168' | '720' | '2184'

export function MachinePage({ id }: { id: string }) {
  const { ix, scope, a, orders, alerts, startOrder, can, ds, go } = useStore()
  const [span, setSpan] = useState<Span>('720')
  const m = ix.machine.get(id)
  const series = useMemo(() => {
    if (!m) return []
    const n = Number(span), step = n > 1000 ? 8 : n > 300 ? 4 : 1, tel = ds.telemetry[m.id]!, out: Record<string, unknown>[] = []
    for (let h = ds.meta.hours - n; h < ds.meta.hours; h += step) {
      const row: Record<string, unknown> = {}, open = (x: number) => tel.cur![x]! / ds.meta.scale.cur > m.baseline.cur! * 0.8 // skip hours with long stops
      const t = new Date(ix.start.getTime() + h * 36e5)
      row.label = n <= 168 ? stamp(toIso(t)).replace(',', '') : fmtDay(t)
      row.full = stamp(toIso(t))
      for (const s of SENSORS) {
        const v = tel[s.k]
        if (!v) continue
        const run = Array.from({ length: step }, (_, i) => h + i).filter((x) => x < ds.meta.hours && open(x))
        row[s.k] = run.length ? run.reduce((q, x) => q + v[x]!, 0) / run.length / ds.meta.scale[s.k] : null
      }
      out.push(row)
    }
    return out
  }, [ix, ds, m, span])
  if (!m) return <Empty title={`There is no machine ${id}`}><Button onClick={() => go('maintenance')}>Back to all machines</Button></Empty>

  const line = ix.line.get(m.line)!, h = machineHealth(ix, m), p = ds.predictions[m.id]!, card = ds.modelCard
  const s = { ...scope, factory: line.factory, line: m.line, machine: m.id, shift: null }, k = kpis(ix, s, a), rel = reliability(ix, s), cost = failureCost(ix, m.id, a)
  const drivers = card.features.map((f, i) => ({ f, v: p.features[i]!, w: p.contributions[i]! })).sort((x, y) => Math.abs(y.w) - Math.abs(x.w)), top = Math.max(...drivers.map((d) => Math.abs(d.w)), 0.5)
  const records = ds.maintenance.filter((r) => r.machine === m.id).slice().reverse(), stops = segmentsIn(ix, s).filter((g) => g.first && g.event.machine === m.id).slice().reverse()
  const failures = ds.downtime.filter((e) => e.machine === m.id && e.category === 'breakdown' && e.mode), sudden = ds.downtime.filter((e) => e.machine === m.id && e.category === 'breakdown' && !e.mode)
  const patterns = [...new Map([...failures, ...sudden].map((e) => [e.cause, 0])).keys()].map((c) => { const e = [...failures, ...sudden].filter((x) => x.cause === c); return { c, n: e.length, min: e.reduce((t, x) => t + x.minutes, 0), last: e.map((x) => x.at).sort().at(-1)! } }).sort((x, y) => y.min - x.min)
  const mine = orders.filter((o) => o.machine === m.id && (o.status === 'open' || o.status === 'in_progress')), open = alerts.filter((x) => x.machine === m.id && x.status !== 'resolved')
  const over = SENSORS.filter((x) => m.baseline[x.k] !== null)
  const newOrder = () => startOrder({ machine: m.id, title: h.mode ? `Check for ${h.mode.label.toLowerCase()}` : `Inspect ${m.name.toLowerCase()}`, notes: h.mode?.action ?? '', type: h.risk >= 0.25 ? 'condition_based' : 'inspection', priority: h.state === 'critical' ? 'urgent' : h.state === 'warning' ? 'high' : 'normal', alertId: open.find((x) => x.type === 'equipment')?.id ?? null, source: open.some((x) => x.type === 'equipment') ? 'alert' : 'manual' })

  return (
    <div className="page flex flex-col gap-4">
      <Band>
        <div><Button small kind="plain" className="-ml-2.5" onClick={() => go('maintenance')}><ArrowLeft size={14} />All machines</Button></div>
        <div className="grid items-center gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex flex-wrap items-center gap-6"><Ring value={h.health / 100} color={stateColor[h.state]} size={132} label={`Health score ${num(h.health)} of 100`}><span className="wide text-[32px] leading-9 font-semibold">{num(h.health)}</span><span className="text-xs text-mute">health of 100</span></Ring>
            <div className="flex-1 basis-60"><StateBadge state={h.state} /><h1 className="wide mt-2 text-[32px] leading-9 font-semibold max-sm:text-2xl">{m.id}<span className="block">{m.name}</span></h1><p className="mt-1.5 text-mute">{m.kind} on {line.name}, installed {m.installed}. {h.status}.</p>{can('workorders:manage') && <Button kind="solid" className="mt-4" onClick={newOrder}><Plus size={16} />Create work order</Button>}</div></div>
          <MachineStage key={m.id} id={m.id} className="h-[340px] w-full max-sm:h-64" />
        </div>
        <StatRow cols={5}>
          <Stat label="Failure risk" value={pct(h.risk, 0)} note={`Within ${card.horizonHours} operating h`} />
          <Stat label="Remaining life" value={h.capped ? '400+ h' : `${num(h.rul)} h`} note={h.capped ? 'No developing fault visible' : `Likely ${h.rulLow} to ${h.rulHigh} h`} />
          <Stat label="Last maintenance" value={h.lastMaintenance ? fmtDay(new Date(`${h.lastMaintenance}:00Z`)) : '–'} note={`${num(h.since)} operating h since service`} />
          <Stat label="Next recommended" value={h.next.at ? fmtDay(new Date(`${h.next.at}:00Z`)) : h.next.label} note={h.next.reason} /><Stat label="MTBF" value={rel.mtbfHours ? `${num(rel.mtbfHours)} h` : '–'} note={`${rel.events} breakdowns, MTTR ${num(rel.mttrMinutes)} min`} />
        </StatRow>
      </Band>
      {h.risk >= 0.25 && <section className={cx('rounded-lg px-4 py-3', h.state === 'critical' ? 'bg-crit-wash' : 'bg-warn-wash')}><p className="font-semibold">{h.next.label === 'Within 24 h' ? 'Inspect within 24 hours' : `Inspect before ${stamp(h.next.at)}`}</p><p className="mt-0.5 max-w-4xl">Failure risk is {pct(h.risk, 0)} within {card.horizonHours} operating hours{h.mode && <>, and the sensor pattern matches {h.mode.label.toLowerCase()} (similarity {num(h.mode.match, 2)} of 1)</>}. {h.mode?.action} An average major failure here would cost about {sek(cost.total)}.</p></section>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Failure risk over time" sub="Scored at the end of each day" table={{ cols: ['Day', 'Risk', 'Health', 'Remaining life (h)'], rows: p.prob.map((x, i) => [fmtDay(dayDate(ix, i)), pct(x), num(p.health[i]), num(p.rul[i])]) }}><TimeChart label={`Failure risk of ${m.id}`} domain={[0, 100]} height={280} format={(v) => `${num(v)}%`} refs={[{ y: 60, label: 'Critical 60%' }, { y: 25, label: 'Warning 25%' }]} data={p.prob.map((x, i) => ({ label: fmtDay(dayDate(ix, i)), risk: x * 100 }))} series={[{ key: 'risk', name: 'Failure risk', color: 'var(--s1)', kind: 'area' }]} /></Panel>
        <Panel title="Why the risk is at this level" sub="Contribution of each reading to the score, against the fleet average">
          <ul className="flex flex-col gap-2">{drivers.map((d) => <li key={d.f.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 text-xs"><span>{d.f.label}<span className="num block text-mute">{d.v > 0 ? '+' : ''}{num(d.v, d.f.unit === 'h' ? 0 : 1)} {d.f.unit}</span></span><span className="relative h-4"><span className="absolute inset-y-0 left-1/2 border-l border-line-strong" /><span className="absolute inset-y-0.5" title={`${num(d.w, 2)} log-odds`} style={{ [d.w >= 0 ? 'left' : 'right']: '50%', width: `${(Math.abs(d.w) / top) * 48}%`, background: d.w >= 0 ? 'var(--s2)' : 'var(--s1)', borderRadius: d.w >= 0 ? '0 3px 3px 0' : '3px 0 0 3px' }} /></span></li>)}</ul>
          <p className="mt-2 flex justify-between text-xs text-mute"><span className="flex-1" /><span className="flex flex-1 justify-between"><span>Lowers risk</span><span>Raises risk</span></span></p>
        </Panel>
      </div>
      <Panel title="Sensor trends" sub="Average of the hours the machine was running. Dashed lines mark the healthy baseline and the alarm limit." actions={<Segmented label="Time span" value={span} onChange={setSpan} items={[{ id: '72', label: '72 h' }, { id: '168', label: '7 days' }, { id: '720', label: '30 days' }, { id: '2184', label: '13 weeks' }]} />}>
        <div className="grid gap-x-6 gap-y-5 lg:grid-cols-2">{over.map((x) => <div key={x.k}><h3 className="mb-1 font-semibold">{x.name} <span className="font-normal text-mute">{x.unit}</span></h3><TimeChart label={`${x.name} of ${m.id}`} height={170} data={series} domain={x.k === 'vib' ? [0, 'auto'] : ['auto', 'auto']} format={(v) => num(v, x.k === 'vib' ? 1 : v < 20 ? 1 : 0)} tooltipTitle={(r) => String(r.full)} refs={[{ y: m.limits[x.k]!, label: `${x.k === 'pres' ? 'Low limit' : 'Limit'} ${num(m.limits[x.k], 1)}` }, { y: m.baseline[x.k]!, label: `Baseline ${num(m.baseline[x.k], 1)}` }]} series={[{ key: x.k, name: x.name, color: 'var(--s1)', kind: x.k === 'vib' ? 'area' : 'line' }]} /></div>)}</div>
        {m.baseline.pres === null && <Note>This machine has no pressurised circuit, so it has no pressure sensor.</Note>}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Failure patterns" sub="All breakdowns in 13 weeks">{patterns.length ? <SimpleTable cols={['Cause', 'Times', 'Total', 'Last seen']} rows={patterns.map((x) => [x.c, num(x.n), hours(x.min), stamp(x.last)])} /> : <Empty title="No breakdowns recorded" />}</Panel>
        <Panel title="Open work and alerts">{mine.length + open.length ? <ul className="flex flex-col gap-2">{mine.map((o) => <li key={o.id}><span className="num font-semibold">{o.id}</span> {o.title}<span className="num block text-xs text-mute">{cap(o.status.replace('_', ' '))}, due {stamp(o.dueAt)}{o.assignee ? `, ${o.assignee}` : ''}</span></li>)}{open.map((x) => <li key={x.id}><span className="num font-semibold">{x.id}</span> {x.title}<span className="num block text-xs text-mute">{cap(x.status)}, raised {stamp(x.at)}</span></li>)}</ul> : <Empty title="Nothing open for this machine" />}</Panel>
        <Panel title="Maintenance history" sub="13 weeks" table={{ cols: ['Date', 'Type', 'Finding', 'Technician', 'Cost'], rows: records.map((r) => [stamp(r.at), r.type, r.finding, r.technician, sek(r.labourHours * a.labourSekPerHour + r.partsCost)]) }}>{records.length ? <SimpleTable max={280} cols={['Date', 'Finding', 'Cost']} rows={records.map((r) => [stamp(r.at), r.finding, sek(r.labourHours * a.labourSekPerHour + r.partsCost)])} /> : <Empty title="No maintenance recorded" />}</Panel>
        <Panel title="Stops in the selected period" sub={`${hours(k.unplannedMinutes)} unplanned. ${kwh(k.energyKwh)} used, ${kwh(k.idleKwh)} of it while closed.`}>{stops.length ? <SimpleTable max={280} cols={['Start', 'Category', 'Cause', 'Length']} rows={stops.map((g) => [stamp(g.event.at), categoryLabel(g.event.category), g.event.cause, `${num(g.event.minutes)} min`])} /> : <Empty title="No stops in this period" />}</Panel>
      </div>
    </div>
  )
}
