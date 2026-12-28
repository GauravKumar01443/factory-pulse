import { useMemo, useState } from 'react'
import { byLine, CATEGORIES, categoryLabel, dayDate, downtimeCost, kpis, linesIn, losses, previous, reliability, segmentsIn, stopCost, trend } from '../lib/analytics'
import { fmtDayLong, hours, num, pct, plural, sek, signed, stamp } from '../lib/format'
import { periodPhrase } from '../lib/recommend'
import type { Category } from '../lib/types'
import { useStore } from '../store'
import { HBars, Key, Pareto, TimeChart } from '../ui/charts'
import { Band, Button, Delta, Empty, Note, PageHead, Panel, Segmented, Select, SimpleTable, Stat, StatRow } from '../ui/kit'

const COLOR: Record<Category, string> = { breakdown: 'var(--s2)', changeover: 'var(--s1)', material_shortage: 'var(--s4)', operator: 'var(--s3)', maintenance_delay: 'var(--crit)', planned_maintenance: 'var(--quiet)' }

export function Downtime() {
  const { ix, scope, a, go } = useStore()
  const [unit, setUnit] = useState<'minutes' | 'cost' | 'events'>('minutes'), [cat, setCat] = useState<Category | null>(null), [group, setGroup] = useState<'cause' | 'machine' | 'line'>('cause'), [day, setDay] = useState(scope.to), [limit, setLimit] = useState(20)
  const m = useMemo(() => { const p = previous(ix, scope); return { k: kpis(ix, scope, a), was: p && kpis(ix, p, a), p, cats: losses(ix, scope, a, 'category'), rel: reliability(ix, scope), relWas: p && reliability(ix, p), days: trend(ix, scope, a), cost: downtimeCost(ix, scope, a), costWas: p && downtimeCost(ix, p, a), segs: segmentsIn(ix, scope) } }, [ix, scope, a])
  const lineRel = useMemo(() => byLine(ix, { ...scope, machine: null }, a).map((l) => ({ l, r: reliability(ix, { ...scope, machine: null, line: l.line.id }) })), [ix, scope, a])
  const { k, was, cats, rel } = m
  const fmt = unit === 'minutes' ? (v: number) => hours(v) : unit === 'cost' ? sek : (v: number) => num(v)
  const drill = useMemo(() => {
    const out = new Map<string, { key: string; label: string; minutes: number; cost: number; events: number }>()
    for (const g of m.segs) {
      const e = g.event
      if (cat && e.category !== cat) continue
      const [key, label] = group === 'cause' ? [e.cause, e.cause] : group === 'line' ? [e.line, ix.line.get(e.line)!.name] : e.machine ? [e.machine, `${e.machine} ${ix.machine.get(e.machine)!.name}`] : [e.line, `${ix.line.get(e.line)!.name}, whole line`]
      const r = out.get(key) ?? { key, label, minutes: 0, cost: 0, events: 0 }
      r.minutes += g.minutes * (scope.machine ? 1 : e.machines); r.cost += stopCost(ix, g, a).total; r.events += g.first ? 1 : 0
      out.set(key, r)
    }
    return [...out.values()].sort((x, y) => y[unit] - x[unit])
  }, [m, cat, group, unit, ix, a, scope.machine])
  const units = m.segs.filter((g) => !['planned_maintenance', 'changeover'].includes(g.event.category)).reduce((n, g) => n + stopCost(ix, g, a).units, 0)
  const events = m.segs.filter((g) => g.first && (!cat || g.event.category === cat)).map((g) => g.event).sort((x, y) => y.startMin - x.startMin)
  const theDay = Math.min(Math.max(day, scope.from), scope.to), daySegs = m.segs.filter((g) => g.day === theDay && (!cat || g.event.category === cat))
  const sorted = [...cats].sort((x, y) => y[unit] - x[unit]), eighty = (() => { let run = 0; const t = sorted.reduce((n, c) => n + c[unit], 0), out: string[] = []; for (const c of sorted) { if (run / t >= 0.8) break; run += c[unit]; out.push(c.label.toLowerCase()) } return out })()
  if (!cats.length) return <Empty title="No downtime in this selection">Widen the date range or clear the filters.</Empty>
  const r = (x: number, y?: number | null) => (y ? x / y - 1 : null), D = ({ x, y, good }: { x: number; y?: number | null; good: 'up' | 'down' }) => { const v = r(x, y); return <Delta value={v} text={v === null ? '' : signed(v, (n) => pct(n))} good={good} /> }

  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Downtime and root causes" lead={`${hours(k.unplannedMinutes, 0)} of unplanned machine downtime ${periodPhrase(ix, scope)}, worth about ${sek(m.cost)}. ${eighty.length === 1 ? 'One category explains' : `${num(eighty.length)} categories explain`} 80% of all lost ${unit === 'cost' ? 'value' : unit === 'events' ? 'events' : 'time'}: ${eighty.join(', ')}.`} />
      <StatRow cols={6}>
        <Stat label="Unplanned downtime" value={hours(k.unplannedMinutes, 0)}><D x={k.unplannedMinutes} y={was?.unplannedMinutes} good="down" /></Stat><Stat label="Planned downtime" value={hours(k.plannedMinutes, 0)} note="Changeovers and planned maintenance" />
        <Stat label="MTBF" value={rel.mtbfHours ? `${num(rel.mtbfHours, 1)} h` : '–'}><D x={rel.mtbfHours ?? 0} y={m.relWas?.mtbfHours} good="up" /></Stat><Stat label="MTTR" value={rel.mttrMinutes ? `${num(rel.mttrMinutes)} min` : '–'}><D x={rel.mttrMinutes ?? 0} y={m.relWas?.mttrMinutes} good="down" /></Stat>
        <Stat label="Lost units (modelled)" value={num(units)} note="From unplanned stops" /><Stat label="Cost (modelled)" value={sek(m.cost)}><D x={m.cost} y={m.costWas} good="down" /></Stat>
      </StatRow>
      </Band>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Pareto of losses" sub="Select a bar to filter everything below" actions={<Segmented label="Measure" value={unit} onChange={setUnit} items={[{ id: 'minutes', label: 'Time' }, { id: 'cost', label: 'Cost' }, { id: 'events', label: 'Events' }]} />} table={{ cols: ['Category', 'Machine hours', 'Events', 'Lost units', 'Cost'], rows: cats.map((c) => [c.label, num(c.minutes / 60, 1), num(c.events), num(c.units), sek(c.cost)]) }}><Pareto data={sorted.map((c) => ({ key: c.key, label: c.label, value: c[unit] }))} format={fmt} picked={cat} onPick={(x) => setCat(cat === x ? null : (x as Category))} /></Panel>
        <Panel title={cat ? `${categoryLabel(cat)}: what is behind it` : 'What is behind it'} actions={<><Segmented label="Group by" value={group} onChange={setGroup} items={[{ id: 'cause', label: 'Cause' }, { id: 'machine', label: 'Machine' }, { id: 'line', label: 'Line' }]} />{cat && <Button small kind="plain" onClick={() => setCat(null)}>Clear</Button>}</>} table={{ cols: ['Name', 'Machine hours', 'Events', 'Cost'], rows: drill.map((x) => [x.label, num(x.minutes / 60, 1), num(x.events), sek(x.cost)]) }}><div className="max-h-[300px] overflow-y-auto pr-2"><HBars rows={drill.slice(0, 12).map((x) => ({ key: x.key, label: x.label, value: x[unit], note: [unit !== 'events' && plural(x.events, 'event'), unit !== 'minutes' && hours(x.minutes), unit !== 'cost' && sek(x.cost)].filter(Boolean).join(', ') }))} format={fmt} color={cat ? COLOR[cat] : undefined} onPick={group === 'machine' ? (id) => { if (id.startsWith('M-')) go(`machine-${id.toLowerCase()}`); else setGroup('line') } : undefined} /></div></Panel>
      </div>
      <Panel title="Event timeline" sub={`${fmtDayLong(dayDate(ix, theDay))}, from 06:00 to 06:00. ${plural(daySegs.filter((g) => g.first).length, 'stop')}.`} actions={<><Button small onClick={() => setDay(theDay - 1)} disabled={theDay <= scope.from}>Earlier day</Button><Button small onClick={() => setDay(theDay + 1)} disabled={theDay >= scope.to}>Later day</Button></>}>
        <Key items={CATEGORIES.filter((c) => !cat || c.key === cat).map((c) => ({ name: c.label, color: COLOR[c.key] }))} />
        <div className="overflow-x-auto"><div className="min-w-[640px]">
          {linesIn(ix, scope).flatMap((l) => { const rows = [...new Set(daySegs.filter((g) => g.event.line === l.id).map((g) => g.event.machine ?? l.id))].sort((x, y) => (x === l.id ? -1 : y === l.id ? 1 : x.localeCompare(y))); return rows.map((id) => <div key={l.id + id} className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-2 border-b border-line py-0.5 text-xs"><span className="truncate" title={id === l.id ? `${l.name}, whole line` : ix.machine.get(id)!.name}>{id === l.id ? <strong>{l.name}</strong> : <a className="num hover:underline" href={`#machine-${id.toLowerCase()}`}>{id} {ix.machine.get(id)!.name}</a>}</span><span className="relative h-5 bg-raise">{daySegs.filter((g) => g.event.line === l.id && (g.event.machine ?? l.id) === id).map((g, i) => { const from = g.first ? g.event.startMin % 1440 : g.shift * 480; return <span key={i} title={`${categoryLabel(g.event.category)}: ${g.event.cause}. ${stamp(g.event.at)}, ${g.event.minutes} min`} className="absolute inset-y-0.5 min-w-[3px] rounded-[2px]" style={{ left: `${(from / 1440) * 100}%`, width: `${(g.minutes / 1440) * 100}%`, background: COLOR[g.event.category] }} /> })}</span></div>) })}
          {!daySegs.length && <Empty title="No stops on this day" />}
          <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-2 pt-1 text-xs text-mute"><span /><span className="num flex justify-between">{['06:00', '10:00', '14:00', '18:00', '22:00', '02:00', '06:00'].map((t, i) => <span key={i}>{t}</span>)}</span></div>
        </div></div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Unplanned downtime by day" sub="Machine hours" table={{ cols: ['Day', 'Unplanned (h)', 'Planned (h)'], rows: m.days.map((d) => [d.label, num(d.unplannedMinutes / 60, 1), num(d.plannedMinutes / 60, 1)]) }}><TimeChart label="Unplanned downtime by day" data={m.days.map((d) => ({ label: d.label, h: (cat ? d.byCategory[cat] : d.unplannedMinutes) / 60 }))} format={(v) => `${num(v, 0)} h`} series={[{ key: 'h', name: cat ? categoryLabel(cat) : 'Unplanned', color: cat ? COLOR[cat] : 'var(--s2)', kind: 'bar' }]} /></Panel>
        <Panel title="Reliability by line"><SimpleTable cols={['Line', 'Breakdowns', 'MTBF', 'MTTR', 'Unplanned']} rows={lineRel.map(({ l, r: x }) => [l.line.name, num(x.events), x.mtbfHours ? `${num(x.mtbfHours, 1)} h` : '–', x.mttrMinutes ? `${num(x.mttrMinutes)} min` : '–', hours(l.k.unplannedMinutes, 0)])} /><div className="mt-3"><Note>MTBF is running machine hours ÷ breakdowns. MTTR is the mean breakdown length. Short stops such as jams are included, which keeps both figures low.</Note></div></Panel>
      </div>
      <Panel title={cat ? `Events: ${categoryLabel(cat).toLowerCase()}` : 'Events'} sub={`${plural(events.length, 'event')}, newest first`} actions={<Select aria-label="Category" className="h-8 text-xs" value={cat ?? ''} onChange={(e) => setCat((e.target.value || null) as Category | null)}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select>} table={{ cols: ['Id', 'Start', 'Where', 'Category', 'Cause', 'Minutes', 'Cost'], rows: events.map((e) => [e.id, e.at, e.machine ?? e.line, categoryLabel(e.category), e.cause, String(e.minutes), sek(stopCost(ix, { event: e, minutes: e.minutes }, a).total)]) }}>
        <SimpleTable cols={['Start', 'Where', 'Category', 'Cause', 'Length', 'Cost']} rows={events.slice(0, limit).map((e) => [stamp(e.at), e.machine ? `${e.machine} ${ix.machine.get(e.machine)!.name}` : `${ix.line.get(e.line)!.name}, whole line`, categoryLabel(e.category), e.cause, `${num(e.minutes)} min`, sek(stopCost(ix, { event: e, minutes: e.minutes }, a).total)])} />
        {events.length > limit && <Button small kind="plain" className="mt-2 -ml-2" onClick={() => setLimit(limit + 40)}>Show more</Button>}
      </Panel>
      <Note>Cost is lost contribution margin plus idle labour. Whole-line stops count in full. For a single machine, {pct(a.passThrough, 0)} of the stop is assumed to reach the end of the line. Change this under Reports, Financial impact.</Note>
    </div>
  )
}
