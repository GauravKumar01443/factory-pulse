import { Download, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { kpis, previous, trend } from '../lib/analytics'
import { financials, NO_LEVERS, simulate, type Levers } from '../lib/business'
import { hours, kwh, num, pct, sek, signed } from '../lib/format'
import { periodLabel } from '../lib/recommend'
import { buildReport, reportCsv, reportPdf, REPORTS, type ReportId } from '../lib/report'
import { saveFile } from '../lib/save'
import type { AssumptionKey } from '../lib/types'
import { useStore } from '../store'
import { TimeChart } from '../ui/charts'
import { Band, Button, cx, Delta, Empty, Field, Note, PageHead, Panel, SimpleTable, Stat, StatRow, Tabs } from '../ui/kit'
import { Measures } from '../ui/shared'

const TABS = [{ id: 'reports', label: 'Reports' }, { id: 'business-case', label: 'Financial impact' }, { id: 'simulator', label: 'Scenario simulator' }] as const
export function ReportsArea({ tab }: { tab: (typeof TABS)[number]['id'] }) {
  const { go } = useStore()
  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Reports and business intelligence" lead={{ reports: 'Generate a report for the current filters, then export it.', 'business-case': 'What losses cost, and what acting on them is worth.', simulator: 'Try an improvement and see the estimated effect. Nothing here changes measured data.' }[tab]} />
      <div className="-mb-6"><Tabs label="Report views" items={[...TABS]} value={tab} onChange={go} /></div>
      </Band>
      {tab === 'reports' ? <Reports /> : tab === 'business-case' ? <Business /> : <Simulator />}
    </div>
  )
}

function Reports() {
  const { ix, scope, a, can, toast } = useStore()
  const [id, setId] = useState<ReportId>('weekly'), [busy, setBusy] = useState(false)
  const r = useMemo(() => buildReport(id, scope, ix, a), [id, scope, ix, a])
  const m = useMemo(() => { const p = previous(ix, scope), k = kpis(ix, scope, a); return { p, k, was: p && kpis(ix, p, a), f: financials(ix, scope, a), fw: p && financials(ix, p, a) } }, [ix, scope, a])
  const save = async (kind: 'csv' | 'pdf') => {
    setBusy(true)
    try {
      const name = `factory-pulse-${id}-${r.period.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${kind}`
      const out = await saveFile(name, kind === 'csv' ? reportCsv(r) : await reportPdf(r))
      toast(out === 'saved' ? `${name} is ready` : out === 'declined' ? 'Download cancelled' : 'Downloads are not available in this view', out === 'saved' ? 'ok' : 'error')
    } catch { toast('The report could not be created. Try again.', 'error') }
    setBusy(false)
  }
  const { f, fw, k, was, p } = m, days = p ? p.to - p.from + 1 : 0
  const down = fw ? fw.downtime - f.downtime : null, en = was ? (was.kwhPerUnit! - k.kwhPerUnit!) * k.output * a.energyPriceSekPerKwh : null, mt = was ? was.maintenanceCostSek - k.maintenanceCostSek : null
  const S = (v: number | null) => (v === null ? '–' : signed(v, sek))
  return (
    <>
      <Panel title="Savings against the previous period" sub={p ? `${periodLabel(ix, scope)} against the ${days} days before. A minus sign means costs went up.` : 'Choose 45 days or fewer to compare with an earlier period'}>
        <div className="-mx-4 -mb-4 grid grid-cols-2 gap-px border-t border-line bg-line md:grid-cols-3 xl:grid-cols-5 [&>*]:bg-panel">
          <Stat label="Total operational savings" value={S(down === null ? null : down + en! + mt!)} note="Sum of the next three" /><Stat label="Lower downtime cost" value={S(down)} note="Modelled cost of unplanned stops" /><Stat label="Lower energy cost" value={S(en)} note="At this period's output" />
          <Stat label="Lower maintenance cost" value={S(mt)} note={`${sek(k.maintenanceCostSek)} spent`} /><Stat label="OEE change" value={k.oee !== null && was?.oee ? signed(k.oee - was.oee, (x) => `${num(x * 100, 1)} pts`) : '–'} note={`Avoided stops: ${f.avoided.caught.length} faults caught early, about ${sek(f.avoided.value)}`} />
        </div>
      </Panel>
      <Measures />
      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
        <ul className="flex flex-col gap-1 self-start max-lg:grid max-lg:grid-cols-2">{REPORTS.map((x) => <li key={x.id}><button type="button" aria-pressed={x.id === id} onClick={() => setId(x.id)} className={cx('h-full w-full rounded-md border px-3 py-2 text-left', x.id === id ? 'border-ink bg-panel' : 'border-transparent hover:bg-panel')}><span className="font-semibold">{x.name}</span><span className="block text-xs text-mute">{x.about}</span></button></li>)}</ul>
        <article className="rounded-lg border border-line bg-panel px-5 py-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="narrow text-xl leading-7 font-semibold">{r.title}</h2><p className="text-mute">{r.plant}. {r.period}. Demo data.</p></div>{can('reports:export') ? <div className="flex gap-2"><Button disabled={busy} onClick={() => void save('csv')}><Download size={15} />CSV</Button><Button kind="solid" disabled={busy} onClick={() => void save('pdf')}><Download size={15} />{busy ? 'Preparing…' : 'PDF'}</Button></div> : <p className="text-xs text-mute">Your role can't export</p>}</div>
          <p className="mt-3 max-w-prose">{r.summary}</p>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-3 md:grid-cols-4">{r.figures.map((x) => <div key={x.label}><dt className="text-xs text-mute">{x.label}</dt><dd className="narrow text-lg font-semibold">{x.value}</dd>{x.change && <dd className="num text-xs text-mute">{x.change} against previous</dd>}</div>)}</dl>
          {r.sections.map((s) => <section key={s.title} className="mt-5"><h3 className="mb-1.5 font-semibold">{s.title}</h3>{s.text && <p className="mb-2 max-w-prose text-mute">{s.text}</p>}{s.chart && <TimeChart label={s.title} height={170} data={s.chart.points} x="x" format={(v) => num(v)} series={[{ key: 'y', name: `${s.chart.label}, ${s.chart.unit}`, color: 'var(--s1)', kind: 'bar' }]} />}{s.table && (s.table.rows.length ? <SimpleTable {...s.table} /> : <p className="text-mute">Nothing to list.</p>)}</section>)}
        </article>
      </div>
    </>
  )
}

const FIN: AssumptionKey[] = ['energyPriceSekPerKwh', 'peakChargeSekPerKwMonth', 'gridKgCo2ePerKwh', 'labourSekPerHour', 'operatorsPerLine', 'passThrough', 'preventableShare', 'programmeCostSekPerYear', 'operatingWeeksPerYear']
function AssumptionEditor({ keys }: { keys: AssumptionKey[] }) {
  const { ds, a, setAssumptions, can } = useStore(), [errors, setErrors] = useState<Partial<Record<AssumptionKey, string>>>({}), may = can('assumptions:edit')
  const commit = (k: AssumptionKey, raw: string) => {
    const s = ds.assumptions[k], v = Number(raw.replace(',', '.'))
    if (raw.trim() === '' || !Number.isFinite(v) || v < s.min || v > s.max) return setErrors((e) => ({ ...e, [k]: `Enter ${num(s.min, 0)} to ${num(s.max, s.max < 2 ? 1 : 0)}` }))
    setErrors((e) => ({ ...e, [k]: undefined }))
    if (v !== a[k]) void setAssumptions({ [k]: v })
  }
  const changed = keys.filter((k) => a[k] !== ds.assumptions[k].default)
  return (
    <div>
      <ul className="divide-y divide-line">{keys.map((k) => { const s = ds.assumptions[k]; return <li key={k} className="grid grid-cols-[minmax(0,1fr)_132px] items-start gap-x-4 py-2.5 first:pt-0"><label htmlFor={`as-${k}`}><span className="font-medium">{s.label}</span><span className="block text-xs text-mute">{s.note}</span></label><div><input key={a[k]} id={`as-${k}`} inputMode="decimal" className={cx(Field, 'num text-right')} disabled={!may} defaultValue={a[k]} onBlur={(e) => commit(k, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /><p className={cx('mt-0.5 text-right text-xs', errors[k] ? 'text-crit-ink' : 'text-mute')}>{errors[k] ?? s.unit}</p></div></li> })}</ul>
      {!may ? <Note>Your role can view assumptions but not change them.</Note> : changed.length > 0 && <Button small className="mt-2" onClick={() => void setAssumptions(Object.fromEntries(changed.map((k) => [k, ds.assumptions[k].default])))}><RotateCcw size={13} />Restore {changed.length} default{changed.length > 1 ? 's' : ''}</Button>}
    </div>
  )
}

function Business() {
  const { ix, scope, a } = useStore()
  const f = useMemo(() => financials(ix, scope, a), [ix, scope, a]), weeks = useMemo(() => trend(ix, scope, a, 7), [ix, scope, a])
  const row = (x: string, period: number, year: number, how: string) => [x, sek(period), sek(year), how]
  return (
    <>
      <StatRow cols={4}>
        <Stat label="Cost of unplanned downtime" value={`${sek(f.annual.downtime)} a year`} note={`${sek(f.downtime)} in this period`} /><Stat label="Potential annual savings" value={sek(f.annual.benefit)} note="Early fault repair plus closed-hours energy" />
        <Stat label="Return on programme cost" value={f.roi === null ? '–' : signed(f.roi, (x) => pct(x, 0))} note={`(Benefit − ${sek(a.programmeCostSekPerYear)}) ÷ cost`} /><Stat label="Payback" value={f.paybackMonths === null ? '–' : `${num(f.paybackMonths, 1)} months`} note="Yearly cost ÷ monthly benefit" />
      </StatRow>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Panel title="How the figures are built" sub={`${periodLabel(ix, scope)}, scaled to ${num(a.operatingWeeksPerYear)} operating weeks`}><SimpleTable cols={['Item', 'Period', 'Per year', 'Calculation']} rows={[
            row('Unplanned downtime', f.downtime, f.annual.downtime, 'Lost line minutes × (planned rate × margin + idle labour)'), row('Of which breakdowns and repair delays', f.breakdown, f.annual.breakdown, 'Same method, breakdown and maintenance-delay stops only'),
            row('Maintenance expenditure', f.k.maintenanceCostSek, f.annual.maintenance, 'Labour hours × rate + parts'), row('Energy drawn while closed', f.waste, f.annual.waste, 'Closed-hours kWh × price'), row('Peak demand charge', f.peakCharge, f.peakCharge * f.year, 'Highest hour × monthly charge'),
            row('Benefit: faults repaired early', f.foreseeable * a.preventableShare, f.annual.preventable, `${f.foreseeableStops} failures with a sensor warning × ${pct(a.preventableShare, 0)} avoidable`), row('Benefit: closed-hours energy', f.waste * 0.4, f.annual.wasteSaving, '40% of the closed-hours load removed')]} /><div className="mt-3 flex flex-col gap-1.5"><Note>Only component failures that sensors can see count as avoidable. Jams, trips and sudden electrical faults are left out.</Note><Note>These are estimates from demo data. A short period scaled to a year can swing widely, so use 30 days or more.</Note></div></Panel>
          <Panel title="Maintenance and energy cost by week" table={{ cols: ['Week from', 'Maintenance (SEK)', 'Energy (SEK)'], rows: weeks.map((w) => [w.label, num(w.maintenanceCostSek), num(w.energyCostSek)]) }}>{weeks.length ? <TimeChart label="Weekly maintenance and energy cost" data={weeks.map((w) => ({ label: w.label, m: w.maintenanceCostSek / 1000, e: w.energyCostSek / 1000 }))} format={(v) => `${num(v)}k`} series={[{ key: 'm', name: 'Maintenance, SEK thousand', color: 'var(--s1)', kind: 'bar' }, { key: 'e', name: 'Energy, SEK thousand', color: 'var(--s2)', kind: 'bar' }]} /> : <Empty title="Choose at least seven days" />}</Panel>
        </div>
        <Panel title="Assumptions" sub="Changes apply everywhere in the app"><AssumptionEditor keys={FIN} /></Panel>
      </div>
    </>
  )
}

const LEVERS: { k: keyof Levers; label: string; note: string }[] = [
  { k: 'unplanned', label: 'Less unplanned downtime', note: 'Breakdowns, shortages, operator stops and repair delays' }, { k: 'changeover', label: 'Shorter changeovers', note: 'Same number, less time each' }, { k: 'speed', label: 'Less speed and waiting loss', note: 'Share of the gap to ideal speed that is closed' }, { k: 'rejects', label: 'Fewer rejects', note: 'Share of rejected units avoided' }, { k: 'closedLoad', label: 'Less energy while closed', note: 'Share of the closed-hours load removed' },
]
const PRESETS: { name: string; v: Partial<Levers> }[] = [{ name: '15% less downtime', v: { unplanned: 0.15 } }, { name: 'Faster changeovers', v: { changeover: 0.3 } }, { name: 'Energy drive', v: { closedLoad: 0.5 } }, { name: 'Broad programme', v: { unplanned: 0.2, changeover: 0.2, speed: 0.1, rejects: 0.15, closedLoad: 0.3 } }]
function Simulator() {
  const { ix, scope, a } = useStore(), [v, setV] = useState<Levers>({ ...NO_LEVERS, unplanned: 0.15 })
  const r = useMemo(() => simulate(ix, scope, a, v), [ix, scope, a, v])
  if (kpis(ix, scope, a).oee === null) return <Empty title="Nothing to simulate in this selection">Choose a period and machines with scheduled production.</Empty>
  const { now, then } = r, pts = (x: number) => signed(x, (n) => `${num(n * 100, 1)} pts`), rel = (x: number, y: number) => signed(y / x - 1, (n) => pct(n, 1))
  const cards = [
    { l: 'OEE', a: pct(now.oee), b: pct(then.oee), d: then.oee - now.oee, t: pts(then.oee - now.oee), g: 'up' as const }, { l: 'Good units', a: num(now.output), b: num(then.output), d: then.output - now.output, t: rel(now.output, then.output), g: 'up' as const },
    { l: 'Operating cost', a: sek(now.operatingCost), b: sek(then.operatingCost), d: then.operatingCost - now.operatingCost, t: rel(now.operatingCost, then.operatingCost), g: 'down' as const }, { l: 'Revenue potential', a: sek(now.revenue), b: sek(then.revenue), d: then.revenue - now.revenue, t: rel(now.revenue, then.revenue), g: 'up' as const },
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel title="What if…" sub={`Applied to ${periodLabel(ix, scope)}`} actions={<Button small onClick={() => setV(NO_LEVERS)}><RotateCcw size={13} />Reset</Button>} className="self-start">
        <div className="mb-4 flex flex-wrap gap-1.5">{PRESETS.map((p) => <Button small key={p.name} onClick={() => setV({ ...NO_LEVERS, ...p.v })}>{p.name}</Button>)}</div>
        <ul className="flex flex-col gap-4">{LEVERS.map((l) => <li key={l.k}><label htmlFor={`lv-${l.k}`} className="flex justify-between gap-3 font-medium">{l.label}<span className="num">{pct(v[l.k], 0)}</span></label><input id={`lv-${l.k}`} type="range" min={0} max={0.5} step={0.01} value={v[l.k]} onChange={(e) => setV({ ...v, [l.k]: Number(e.target.value) })} className="my-1 h-6 w-full accent-ink" /><p className="text-xs text-mute">{l.note}</p></li>)}</ul>
      </Panel>
      <div className="flex flex-col gap-4">
        <section className="overflow-hidden rounded-lg border-2 border-dashed border-line-strong bg-panel">
          <p className="border-b border-line px-4 py-2 font-medium">Simulated result. Measured values are shown for comparison.</p>
          <div className="grid gap-px bg-line sm:grid-cols-2 [&>*]:bg-panel">{cards.map((c) => <div key={c.l} className="px-4 py-3"><p className="text-xs text-mute">{c.l}</p><p className="narrow text-[28px] leading-9 font-semibold">{c.b}</p><p className="flex flex-wrap items-center gap-x-2"><Delta value={c.d} text={c.t} good={c.g} /><span className="num text-xs text-mute">measured {c.a}</span></p></div>)}</div>
        </section>
        <Panel title="Detail" sub={`Yearly figures assume ${num(a.operatingWeeksPerYear)} operating weeks`}><SimpleTable cols={['Measure', 'Measured', 'Simulated', 'Difference']} rows={[['Availability', pct(now.availability), pct(then.availability), pts(then.availability - now.availability)], ['Performance', pct(now.performance), pct(then.performance), pts(then.performance - now.performance)], ['Quality', pct(now.quality, 2), pct(then.quality, 2), pts(then.quality - now.quality)], ['Energy', kwh(now.energyKwh), kwh(then.energyKwh), signed(then.energyKwh - now.energyKwh, kwh)]]} />
          <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-3"><div><dt className="text-xs text-mute">Extra margin a year</dt><dd className="narrow text-lg font-semibold">{sek(r.marginPerYear)}</dd></div><div><dt className="text-xs text-mute">Extra revenue a year</dt><dd className="narrow text-lg font-semibold">{sek(r.revenuePerYear)}</dd></div><div><dt className="text-xs text-mute">Operating cost change a year</dt><dd className="narrow text-lg font-semibold">{signed(r.costPerYear, sek)}</dd></div></dl></Panel>
        <div className="flex flex-col gap-1.5"><Note>Whole-line stops give their time back in full. For single machines, {pct(a.passThrough, 0)} of the recovered time reaches line output. Extra running time also uses extra electricity.</Note><Note>Operating cost is energy, maintenance and wages paid during unplanned stops ({hours(kpis(ix, scope, a).unplannedMinutes, 0)} of machine time). Revenue assumes every extra unit can be sold.</Note></div>
      </div>
    </div>
  )
}
