import { useMemo, type ReactNode } from 'react'
import { byLine, kpis, machinesIn, previous, trend } from '../lib/analytics'
import { financials } from '../lib/business'
import { kwh, num, pct, plural, sek, signed } from '../lib/format'
import { machineHealth } from '../lib/health'
import { change, KPIS, ROLE_VIEW, type Block, type KpiId } from '../lib/kpiSpecs'
import { periodLabel, recommendations } from '../lib/recommend'
import { ROLES, useStore } from '../store'
import { LINE_COLORS, TimeChart } from '../ui/charts'
import { Band, Button, cx, Delta, Empty, Meter, PageHead, Panel, Ring, Spark, Stat, StatRow, StateBadge, stateColor } from '../ui/kit'
import { Twin } from '../ui/Twin'
import { AlertRow, Measures, RecList } from '../ui/shared'

export function Overview() {
  const { ix, scope, a, user, alerts, go } = useStore()
  const m = useMemo(() => {
    const p = previous(ix, scope), k = kpis(ix, scope, a)
    return { p, k, was: p && kpis(ix, p, a), days: trend(ix, scope, a), recs: recommendations(ix, scope, a), lines: byLine(ix, { ...scope, machine: null }, a), fin: financials(ix, scope, a) }
  }, [ix, scope, a])
  const { k, was, days, recs } = m
  const healths = useMemo(() => machinesIn(ix, scope).map((x) => machineHealth(ix, x)).sort((x, y) => y.risk - x.risk), [ix, scope])
  const view = ROLE_VIEW[user.role], crit = healths.filter((h) => h.state === 'critical')
  const open = alerts.filter((x) => x.factory === scope.factory && x.status !== 'resolved' && (!scope.line || x.line === scope.line) && (!scope.machine || x.machine === scope.machine)).sort((x, y) => Number(y.severity === 'critical') - Number(x.severity === 'critical') || y.at.localeCompare(x.at))
  const plant = ix.ds.factories.find((f) => f.id === scope.factory)!
  const dOee = k.oee !== null && was?.oee ? k.oee - was.oee : null
  const idle = `${plant.short}: no scheduled production in this selection`, standard = k.oee === null ? idle : `${plant.short} is at ${pct(k.oee)} OEE${dOee !== null && Math.abs(dOee) >= 0.001 ? `, ${dOee < 0 ? 'down' : 'up'} ${num(Math.abs(dOee) * 100, 1)} points` : ''}`
  /** The headline answers the first question of whoever is looking. */
  const title = {
    plant_manager: standard, analyst: standard,
    executive: `Unplanned stops cost ${plant.short} ${sek(m.fin.downtime)}`,
    manufacturing_director: k.oee === null ? idle : `${pct(k.oee)} OEE, and ${sek(m.fin.downtime)} lost to unplanned stops`,
    production_manager: k.target ? `${num(k.output)} good units, ${pct(k.attainment, 0)} of target` : idle,
    maintenance_engineer: crit.length ? `${plural(crit.length, 'machine')} at critical risk: ${crit.map((h) => h.machine.id).join(', ')}` : 'No machine is at critical risk',
    energy_manager: `${kwh(k.energyKwh)} used, at a cost of ${sek(k.energyCostSek)}`,
  }[user.role]
  const lead = `${periodLabel(ix, scope)}${m.p ? `, compared with ${periodLabel(ix, m.p)}` : ''}. ${crit.length && user.role !== 'maintenance_engineer' ? `${crit.map((h) => h.machine.id).join(', ')} ${crit.length === 1 ? 'is' : 'are'} at critical risk. ` : ''}${ROLES[user.role].label} view: ${ROLES[user.role].focus.toLowerCase()}.`
  const wide = days.map((d) => ({ ...d, oeeP: d.oee === null ? null : d.oee * 100, aP: d.availability === null ? null : d.availability * 100, pP: d.performance === null ? null : d.performance * 100, planned: d.plannedMinutes / 60, unplanned: d.unplannedMinutes / 60, out: d.target ? d.output : null, tgt: d.target || null }))

  const perLine = useMemo(() => (scope.machine ? [] : m.lines).map((l) => ({ id: l.line.id, name: l.line.name, v: trend(ix, { ...scope, line: l.line.id }, a) })).concat(scope.machine ? [{ id: ix.machine.get(scope.machine)!.line, name: scope.machine, v: days }] : []), [ix, scope, a, m, days])
  const energyDays = days.map((d, i) => ({ label: d.label, ...Object.fromEntries(perLine.map((l) => [l.id, l.v[i]!.energyKwh])) }))

  const blocks: Record<Block, { span: 1 | 2; node: ReactNode }> = {
    insights: { span: 2, node: <Panel title="Recommended actions" sub="Found by fixed rules in the selected data. Values are modelled."><RecList items={recs} limit={3} /></Panel> },
    oee: { span: 1, node: <Panel title="OEE by day" sub="Closed days are bridged" table={{ cols: ['Day', 'OEE', 'Availability', 'Performance', 'Quality'], rows: days.map((d) => [d.label, pct(d.oee), pct(d.availability), pct(d.performance), pct(d.quality)]) }}><TimeChart label="OEE, availability and performance by day" data={wide} format={(v) => `${num(v)}%`} domain={[40, 100]} series={[{ key: 'oeeP', name: 'OEE', color: 'var(--s1)', kind: 'area' }, { key: 'aP', name: 'Availability', color: 'var(--s2)' }, { key: 'pP', name: 'Performance', color: 'var(--s3)' }]} /></Panel> },
    output: { span: 1, node: <Panel title="Output against target" sub="Good units per day" table={{ cols: ['Day', 'Good units', 'Target'], rows: days.map((d) => [d.label, num(d.output), num(d.target)]) }}><TimeChart label="Good units and target by day" data={wide} series={[{ key: 'out', name: 'Good units', color: 'var(--s1)', kind: 'bar' }, { key: 'tgt', name: 'Target', color: 'var(--ink)', kind: 'dash' }]} /></Panel> },
    energy: { span: 1, node: <Panel title="Energy by line" sub={`${kwh(k.energyKwh)} in the period`} table={{ cols: ['Line', 'Energy (kWh)', 'Per unit', 'While closed (kWh)'], rows: m.lines.map((l) => [l.line.name, num(l.k.energyKwh), num(l.k.kwhPerUnit, 2), num(l.k.idleKwh)]) }}><TimeChart label="Energy by line and day" data={energyDays} format={(v) => num(v)} series={perLine.map((l) => ({ key: l.id, name: l.name, color: LINE_COLORS[l.id]!, kind: 'bar' as const, stack: 'e' }))} /></Panel> },
    downtime: { span: 1, node: <Panel title="Planned and unplanned downtime" sub="Machine hours per day" table={{ cols: ['Day', 'Planned (h)', 'Unplanned (h)'], rows: days.map((d) => [d.label, num(d.plannedMinutes / 60, 1), num(d.unplannedMinutes / 60, 1)]) }}><TimeChart label="Planned and unplanned downtime by day" data={wide} format={(v) => `${num(v, 0)} h`} series={[{ key: 'unplanned', name: 'Unplanned', color: 'var(--s2)', kind: 'bar', stack: 'd' }, { key: 'planned', name: 'Planned', color: 'var(--s1)', kind: 'bar', stack: 'd' }]} /></Panel> },
    health: { span: 1, node: (
      <Panel title="Equipment health" sub={`${healths.filter((h) => h.state === 'healthy').length} of ${plural(healths.length, 'machine')} healthy`} actions={<Button small kind="plain" onClick={() => go('maintenance')}>All machines</Button>}>
        <ul className="divide-y divide-line">{healths.slice(0, 6).map((h) => <li key={h.machine.id}><button type="button" onClick={() => go(`machine-${h.machine.id.toLowerCase()}`)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2 text-left hover:bg-raise sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_132px]"><span><span className="num font-semibold">{h.machine.id}</span> {h.machine.name}</span><span className="num hidden items-center gap-2 text-xs sm:flex"><Meter value={h.risk} color={stateColor[h.state]} label={`Failure risk ${pct(h.risk, 0)}`} /><span className="w-9 text-right">{pct(h.risk, 0)}</span></span><span className="justify-self-end"><StateBadge state={h.state} /></span></button></li>)}</ul>
      </Panel>) },
    alerts: { span: 1, node: <Panel title="Alerts" sub={`${open.length} not resolved`} actions={<Button small kind="plain" onClick={() => go('alerts')}>All alerts</Button>}>{open.length ? <ul className="divide-y divide-line">{open.slice(0, 4).map((x) => <AlertRow key={x.id} alert={x} compact />)}</ul> : <Empty title="No open alerts" />}</Panel> },
    money: { span: 2, node: (
      <StatRow cols={4}>
        <Stat label="Unplanned downtime cost" value={sek(m.fin.downtime)} note="Lost margin plus idle labour, modelled" />
        <Stat label="Energy and maintenance spend" value={sek(k.energyCostSek + k.maintenanceCostSek)} note={`${sek(k.maintenanceCostSek)} of it is maintenance`} />
        <Stat label="Value of early fault repair" value={`${sek(m.fin.annual.preventable)} a year`} note="Modelled from failures with sensor warnings" />
        <Stat label="Return on programme cost" value={m.fin.roi === null ? '–' : signed(m.fin.roi, (x) => pct(x, 0))} note={<button type="button" className="text-accent hover:underline" onClick={() => go('business-case')}>See the calculation</button>} />
      </StatRow>) },
  }

  const part = (label: string, v: number | null, color: string) => <div><div className="flex justify-between text-xs"><span className="text-mute">{label}</span><span className="num font-semibold">{pct(v)}</span></div><div className="mt-1"><Meter value={v ?? 0} color={color} label={`${label} ${pct(v)}`} /></div></div>
  const spec = (id: KpiId) => KPIS.find((x) => x.id === id)!, oeeChange = change(spec('oee'), k, was), rest = view.kpis.filter((id) => !['oee', 'availability', 'efficiency', 'output'].includes(id)), out = change(spec('output'), k, was)

  const row = (ids: Block[]) => ids.length > 0 && <div className="grid gap-4 lg:grid-cols-2">{ids.map((b) => <div key={b} id={b === 'insights' ? 'actions' : undefined} className={cx('grid scroll-mt-4', blocks[b].span === 2 && 'lg:col-span-2')}>{blocks[b].node}</div>)}</div>

  return (
    <div className="page flex flex-col gap-4">
      <Band><Twin head={<PageHead title={title} lead={lead} />} /></Band>
      {row(view.top)}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)]">
        <section aria-label="OEE" className="card flex flex-col rounded-lg border border-line bg-panel p-5">
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-base font-semibold" title={spec('oee').definition}>Equipment effectiveness</h2><Delta value={oeeChange.value} text={oeeChange.text} good="up" /></div>
          <div className="my-auto flex flex-wrap items-center justify-center gap-x-6 gap-y-4 py-4"><Ring value={k.oee ?? 0} color="var(--s1)" size={148} width={11} label={`OEE ${pct(k.oee)}`}><span className="wide text-[30px] leading-9 font-semibold">{pct(k.oee)}</span><span className="text-xs text-mute">OEE</span></Ring><div className="flex min-w-36 flex-1 flex-col gap-3.5">{part('Availability', k.availability, 'var(--s1)')}{part('Performance', k.performance, 'var(--s3)')}{part('Quality', k.quality, 'var(--s4)')}</div></div>
          <Button small kind="plain" className="-mb-1 -ml-2.5 self-start" onClick={() => go('production')}>See where time is lost</Button>
        </section>
        <div className="card grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4">
          <button type="button" onClick={() => go('production')} title={spec('output').definition} className="col-span-2 flex flex-col bg-panel text-left hover:bg-raise">
            <span className="flex w-full items-start justify-between gap-3 px-4 pt-3.5"><span className="text-xs text-mute">Production output<span className="wide mt-0.5 block text-[28px] leading-9 font-semibold text-ink">{num(k.output)}</span></span><Delta value={out.value} text={out.text} good="up" /></span>
            <span className="mt-1 block w-full px-4"><Meter value={k.attainment ?? 0} color="var(--s1)" label={`${pct(k.attainment)} of target`} /><span className="num mt-1.5 block text-xs text-mute">{pct(k.attainment)} of the {num(k.target)} target</span></span><span className="mt-auto w-full pt-2"><Spark values={days.map((d) => (d.target ? d.output : null))} /></span>
          </button>
          {rest.map((id) => { const s = spec(id), c = change(s, k, was); return (
            <button key={id} type="button" onClick={() => go(s.hash)} title={s.definition} className="flex flex-col bg-panel text-left hover:bg-raise">
              <span className="w-full px-4 pt-3.5 text-xs text-mute">{s.label}</span><span className="wide px-4 text-[21px] leading-8 font-semibold">{s.show(s.get(k))}</span>
              <span className="flex w-full flex-wrap items-center gap-x-2 px-4"><Delta value={c.value} text={c.text} good={s.good} /><span className="num text-xs text-mute">{s.note?.(k)}</span></span><span className="mt-auto w-full pt-2"><Spark values={days.map((d) => (d.target || s.id.startsWith('energy') || s.id === 'carbon' ? s.get(d) : null))} /></span>
            </button>) })}
        </div>
      </div>
      <Measures quiet />
      {row(view.blocks)}
      <p className="text-xs text-mute">Hover over a figure for its definition. All definitions are listed in Settings.</p>
    </div>
  )
}
