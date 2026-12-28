import { useMemo, useState } from 'react'
import { bottleneck, byLine, byMachine, byShift, defects, explainOee, kpis, linesIn, losses, lossTree, previous, trend } from '../lib/analytics'
import { hours, num, pct, sek, signed } from '../lib/format'
import { periodLabel, periodPhrase, recommendations } from '../lib/recommend'
import { useStore } from '../store'
import { GroupBars, HBars, TimeChart } from '../ui/charts'
import { Band, cx, Delta, Empty, PageHead, Panel, Segmented, SimpleTable, Stat, StatRow } from '../ui/kit'
import { RecList } from '../ui/shared'

export function Production() {
  const { ix, scope, a, setScope, go } = useStore()
  const [by, setBy] = useState<'line' | 'machine'>('line'), [loss, setLoss] = useState('stops'), [def, setDef] = useState<'type' | 'machine'>('type')
  const m = useMemo(() => {
    const p = previous(ix, scope), k = kpis(ix, scope, a), was = p && kpis(ix, p, a)
    return { k, was, p, days: trend(ix, scope, a), weeks: trend(ix, scope, a, 7), lines: byLine(ix, { ...scope, machine: null }, a), machines: byMachine(ix, scope, a).filter((x) => x.machine.cycle), shifts: byShift(ix, scope, a), tree: lossTree(k), why: was && explainOee(k, was), recs: recommendations(ix, scope, a).filter((r) => r.area === 'production') }
  }, [ix, scope, a])
  const { k, was, days, shifts, tree } = m
  if (k.oee === null) return <Empty title="Nothing was scheduled in this selection">Support equipment makes no units, and Sundays are closed. Change the filters to see production.</Empty>
  const pts = (x: number) => `${num(x * 100, 1)} pts`, D = ({ x, y, good = 'up' }: { x: number | null; y: number | null | undefined; good?: 'up' | 'down' }) => { const v = x !== null && y != null ? x - y : null; return <Delta value={v} text={v === null ? '' : signed(v, pts)} good={good} /> }
  const lineId = scope.line ?? (scope.machine ? ix.machine.get(scope.machine)!.line : null)
  const takt = (id: string) => { const l = m.lines.find((x) => x.line.id === id)!; const min = ix.ds.targets.rows.filter((t) => t[2] === id && t[0] >= scope.from && t[0] <= scope.to && (scope.shift === null || t[1] === scope.shift)).length * 480; return { ideal: ix.lineCycle.get(id)!, takt: l.k.target ? (min * 60) / l.k.target : null, actual: l.k.output ? (min * 60) / l.k.output : null } }
  const causes = losses(ix, scope, a, 'cause'), stations = linesIn(ix, scope).filter((l) => !lineId || l.id === lineId).map((l) => ({ l, b: bottleneck(ix, { ...scope, machine: null }, l.id) }))
  const slow = [...m.machines].sort((x, y) => (y.k.run - y.k.ideal) - (x.k.run - x.k.ideal)), d = defects(ix, scope, def)
  const detail: Record<string, { title: string; rows: { key: string; label: string; value: number; note?: string }[]; f: (v: number) => string; note: string }> = {
    stops: { title: 'Stops and changeovers by cause', f: (v) => hours(v), rows: causes.filter((c) => c.key !== 'Preventive service').slice(0, 8).map((c) => ({ key: c.key, label: c.label, value: c.minutes, note: `${num(c.events)} events, ${sek(c.cost)}` })), note: 'Machine hours. A whole-line stop counts once per machine.' },
    speed: { title: 'Speed and waiting loss by station', f: (v) => hours(v), rows: slow.slice(0, 8).map((x) => ({ key: x.machine.id, label: `${x.machine.id} ${x.machine.name}`, value: x.k.run - x.k.ideal, note: `Performance ${pct(x.k.performance)}` })), note: 'Time a station ran slower than its ideal cycle or waited for the bottleneck.' },
    quality: { title: 'Rejected units by station', f: (v) => num(v), rows: defects(ix, scope, 'machine').slice(0, 8).map((x) => ({ key: x.key, label: `${x.key} ${ix.machine.get(x.key)!.name}`, value: x.qty })), note: 'Units rejected at inspection, before rework.' },
  }
  const cur = detail[loss]!, total = tree.reduce((n, t) => n + t.minutes, 0), colors: Record<string, string> = { good: 'var(--s1)', stops: 'var(--s2)', speed: 'var(--s3)', quality: 'var(--s4)' }

  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Production analytics" lead={`${num(k.output)} good units ${periodPhrase(ix, scope)}, ${pct(k.attainment)} of target.${m.why && m.p ? ` Against ${periodLabel(ix, m.p)}, availability moved OEE by ${signed(m.why.availability, pts)}, performance by ${signed(m.why.performance, pts)} and quality by ${signed(m.why.quality, pts)}.` : ''}`} />
      <section className="grid items-stretch gap-px overflow-hidden card rounded-lg border border-line bg-line md:grid-cols-[1.2fr_repeat(3,1fr)] [&>*]:bg-panel">
        <Stat label="OEE" value={<span className="text-[34px] leading-10">{pct(k.oee)}</span>}><D x={k.oee} y={was?.oee} /></Stat>
        {([['Availability', k.availability, was?.availability, 'Run time ÷ planned production time'], ['Performance', k.performance, was?.performance, 'Ideal time for units made ÷ run time'], ['Quality', k.quality, was?.quality, 'Good units ÷ units made, per station']] as const).map(([l, x, y, n], i) => <Stat key={l} label={`${i ? '×' : '='} ${l}`} value={pct(x)} note={n}><D x={x} y={y} /></Stat>)}
      </section>
      <StatRow cols={5}>
        <Stat label="Output against target" value={`${num(k.output)} of ${num(k.target)}`} note={`${num(k.started)} units started`} /><Stat label="Machine utilization" value={pct(k.utilisation)} note="Run time ÷ scheduled time" />
        <Stat label="Rejection rate" value={pct(k.defectRate, 2)}><D x={k.defectRate} y={was?.defectRate} good="down" /></Stat><Stat label="Scrap rate" value={pct(k.scrapRate, 2)} note={`${num(k.scrap)} units scrapped`} /><Stat label="Unplanned downtime" value={hours(k.unplannedMinutes, 0)} note={`${hours(k.plannedMinutes, 0)} planned`} />
      </StatRow>
      </Band>
      <Panel title="Where production time went" sub="Select a loss to see what is behind it. Machine hours, planned maintenance excluded." table={{ cols: ['Use of time', 'Machine hours', 'Share'], rows: tree.map((t) => [t.label, num(t.minutes / 60, 1), pct(t.minutes / total)]) }}>
        <div className="flex h-9 w-full gap-0.5">{tree.map((t) => <button key={t.key} type="button" disabled={t.key === 'good'} onClick={() => setLoss(t.key)} title={`${t.label}: ${hours(t.minutes)}, ${pct(t.minutes / total)}`} aria-label={`${t.label} ${pct(t.minutes / total)}`} className={cx('min-w-1.5 rounded-sm text-left disabled:cursor-default disabled:opacity-100', loss === t.key && 'outline-2 outline-offset-2 outline-ink')} style={{ flex: `${t.minutes} 1 0`, background: colors[t.key] }} />)}</div>
        <div className="mt-3 grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <ul className="flex flex-col">{tree.map((t) => <li key={t.key}><button type="button" disabled={t.key === 'good'} aria-pressed={loss === t.key} onClick={() => setLoss(t.key)} className={cx('num flex w-full items-center gap-2 rounded-md px-2 py-2 text-left enabled:hover:bg-raise disabled:cursor-default disabled:opacity-100', loss === t.key && 'bg-raise font-semibold')}><span className="size-2.5 rounded-[2px]" style={{ background: colors[t.key] }} /><span className="flex-1">{t.label}</span>{pct(t.minutes / total)}</button></li>)}</ul>
          <div><h3 className="font-semibold">{cur.title}</h3><p className="mb-1 text-xs text-mute">{cur.note}</p><div className="[&_ul]:gap-x-8 [&_ul]:sm:grid [&_ul]:sm:grid-cols-2"><HBars rows={cur.rows} format={cur.f} color={colors[loss]} onPick={loss === 'stops' ? undefined : (id) => go(`machine-${id.toLowerCase()}`)} /></div></div>
        </div>
      </Panel>
      {m.recs.length > 0 && <Panel title="Improvements to consider"><RecList items={m.recs} limit={3} /></Panel>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Output against target" sub={days.length > 45 ? 'Good units per week' : 'Good units per day'} table={{ cols: ['Day', 'Good units', 'Target', 'Attainment'], rows: days.map((x) => [x.label, num(x.output), num(x.target), pct(x.attainment)]) }}><TimeChart label="Output against target" data={(days.length > 45 ? m.weeks : days).map((x) => ({ label: x.label, out: x.target ? x.output : null, tgt: x.target || null }))} series={[{ key: 'out', name: 'Good units', color: 'var(--s1)', kind: 'bar' }, { key: 'tgt', name: 'Target', color: 'var(--ink)', kind: 'dash' }]} /></Panel>
        <Panel title="Shifts compared" sub="Rates, so the extra Saturday morning shift does not distort them" table={{ cols: ['Shift', 'OEE', 'Availability', 'Performance', 'Good units', 'Rejection rate'], rows: shifts.map((x) => [x.shift.name, pct(x.k.oee), pct(x.k.availability), pct(x.k.performance), num(x.k.output), pct(x.k.defectRate, 2)]) }}><GroupBars label="OEE, availability and performance by shift" format={(v) => `${num(v)}%`} data={shifts.map((x) => ({ label: x.shift.name, o: x.k.oee! * 100, a: x.k.availability! * 100, p: x.k.performance! * 100 }))} series={[{ key: 'o', name: 'OEE', color: 'var(--s1)' }, { key: 'a', name: 'Availability', color: 'var(--s2)' }, { key: 'p', name: 'Performance', color: 'var(--s3)' }]} /></Panel>
        <Panel title="OEE comparison" actions={<Segmented label="Compare by" value={by} onChange={setBy} items={[{ id: 'line', label: 'Lines' }, { id: 'machine', label: 'Machines' }]} />} table={{ cols: ['Name', 'OEE', 'Availability', 'Performance', 'Quality'], rows: (by === 'line' ? m.lines.map((l) => ({ n: l.line.name, k: l.k })) : m.machines.map((x) => ({ n: `${x.machine.id} ${x.machine.name}`, k: x.k }))).map((r) => [r.n, pct(r.k.oee), pct(r.k.availability), pct(r.k.performance), pct(r.k.quality)]) }}>
          <div className="max-h-80 overflow-y-auto pr-2"><HBars max={1} format={(v) => pct(v)} onPick={(id) => (by === 'line' ? setScope({ line: id }) : go(`machine-${id.toLowerCase()}`))} rows={by === 'line' ? m.lines.map((l) => ({ key: l.line.id, label: l.line.name, value: l.k.oee ?? 0, note: `Goal ${pct(l.line.targetOee, 0)}. ${l.line.product}` })) : [...m.machines].sort((x, y) => (x.k.oee ?? 0) - (y.k.oee ?? 0)).map((x) => ({ key: x.machine.id, label: `${x.machine.id} ${x.machine.name}`, value: x.k.oee ?? 0 }))} /></div>
        </Panel>
        <Panel title="Defects" actions={<Segmented label="Group defects by" value={def} onChange={setDef} items={[{ id: 'type', label: 'Type' }, { id: 'machine', label: 'Station' }]} />} table={{ cols: ['Defect', 'Units', 'Share'], rows: d.map((x) => [x.key, num(x.qty), pct(x.qty / k.rejects, 0)]) }}><HBars rows={d.slice(0, 8).map((x) => ({ key: x.key, label: def === 'type' ? x.key : `${x.key} ${ix.machine.get(x.key)!.name}`, value: x.qty }))} format={num} /></Panel>
      </div>
      <Panel title="Pace and bottlenecks" sub="Takt is the pace the target asks for. Capacity is what each station can make per scheduled hour after its stops.">
        <SimpleTable cols={['Line', 'Ideal cycle', 'Takt time', 'Actual pace', 'Bottleneck', 'Its capacity', 'Next slowest']} rows={stations.map(({ l, b }) => { const t = takt(l.id); return [l.name, `${num(t.ideal)} s`, `${num(t.takt, 1)} s`, `${num(t.actual, 1)} s`, `${b.worst.machine.id} ${b.worst.machine.name}`, `${num(b.worst.capacity, 1)} units/h`, `${num(b.next.capacity, 1)} units/h (${b.next.machine.id})`] })} />
        {stations.length === 1 && <div className="mt-4"><h3 className="mb-1 font-semibold">Station capacity on {stations[0]!.l.name}</h3><HBars rows={stations[0]!.b.stations.map((x) => ({ key: x.machine.id, label: `${x.machine.id} ${x.machine.name}`, value: x.capacity, color: x === stations[0]!.b.worst ? 'var(--s2)' : undefined, note: x === stations[0]!.b.worst ? 'Bottleneck' : undefined }))} format={(v) => `${num(v, 1)} units/h`} /></div>}
      </Panel>
    </div>
  )
}
