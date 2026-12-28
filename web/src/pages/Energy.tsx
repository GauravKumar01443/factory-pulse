import { useMemo } from 'react'
import { byLine, byMachine, dayDate, energy, forecastEnergy, heatmap, kpis, pearson, previous, trend } from '../lib/analytics'
import { fmtDay, fmtDayLong, kwh, num, pct, sek, signed, stamp } from '../lib/format'
import { periodPhrase, recommendations } from '../lib/recommend'
import { useStore } from '../store'
import { BandChart, Dots, HBars, Heatmap, LINE_COLORS, TimeChart } from '../ui/charts'
import { Band, Delta, Empty, Note, PageHead, Panel, SimpleTable, Stat, StatRow } from '../ui/kit'
import { RecList } from '../ui/shared'

export function Energy() {
  const { ix, scope, a, go, setScope } = useStore()
  const m = useMemo(() => {
    const p = previous(ix, scope), k = kpis(ix, scope, a), whole = { ...scope, machine: null }, last = ix.ds.meta.days - 1
    const recent = energy(ix, { ...scope, from: last - 1, to: last, shift: null })
    return { k, was: p && kpis(ix, p, a), p, days: trend(ix, scope, a), lines: byLine(ix, whole, a), linesWas: p && byLine(ix, { ...p, machine: null }, a), machines: byMachine(ix, scope, a).sort((x, y) => y.k.energyKwh - x.k.energyKwh), heat: heatmap(ix, scope), recent, fc: forecastEnergy(ix, { ...scope, shift: null }), recs: recommendations(ix, scope, a).filter((r) => r.area === 'energy') }
  }, [ix, scope, a])
  const { k, was, days, recent, fc } = m, rel = (x: number, y?: number) => (y ? x / y - 1 : null)
  const plantAvg = kpis(ix, { ...scope, line: null, machine: null }, a).kwhPerUnit ?? 0
  const worked = days.filter((d) => d.output > 0), fit = pearson(worked.map((d) => d.output), worked.map((d) => d.energyKwh))
  const live = recent.series.at(-1)!, saving = m.recs.reduce((n, r) => n + r.valueSek, 0), savingKwh = m.recs.reduce((n, r) => n + (r.kwhPerYear ?? 0), 0), next = fc.points.reduce((n, p) => n + p.kwh, 0)
  const fcData = [...fc.recent.map((d) => ({ label: fmtDay(dayDate(ix, d.day)), actual: d.kwh * a.energyPriceSekPerKwh })), ...fc.points.map((d) => ({ label: fmtDay(dayDate(ix, d.day)), forecast: d.kwh * a.energyPriceSekPerKwh, band: [d.low * a.energyPriceSekPerKwh, d.high * a.energyPriceSekPerKwh] }))]
  const top = [...m.lines].filter((l) => l.k.kwhPerUnit).map((l) => ({ l, now: l.k.kwhPerUnit!, was: m.linesWas?.find((x) => x.line.id === l.line.id)?.k.kwhPerUnit ?? null })).map((x) => ({ ...x, d: x.was ? x.now / x.was - 1 : 0 })).sort((x, y) => y.d - x.d)[0]
  const at = (h: number) => new Date(ix.start.getTime() + h * 36e5)
  const D = ({ x, y }: { x: number; y?: number }) => { const v = rel(x, y); return <Delta value={v} text={v === null ? '' : signed(v, (n) => pct(n))} good="down" /> }

  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Energy intelligence" lead={`${kwh(k.energyKwh)} used ${periodPhrase(ix, scope)}, ${pct(k.idleKwh / k.energyKwh, 0)} of it while the plant was closed.${top && top.d > 0.02 ? ` ${top.l.line.name} now needs ${pct(top.d, 0)} more electricity per unit than in the period before.` : ''}`} />
      <StatRow cols={6}>
        <Stat label="Consumption" value={kwh(k.energyKwh)}><D x={k.energyKwh} y={was?.energyKwh} /></Stat>
        <Stat label="Per good unit" value={`${num(k.kwhPerUnit, 2)} kWh`}><D x={k.kwhPerUnit ?? 0} y={was?.kwhPerUnit ?? undefined} /></Stat>
        <Stat label="Electricity cost" value={sek(k.energyCostSek)} note={`${num(a.energyPriceSekPerKwh, 2)} SEK/kWh`} />
        <Stat label="Peak hourly load" value={`${num(k.peakKw)} kW`} note={`${fmtDayLong(at(k.peakHour))}, ${String(at(k.peakHour).getUTCHours()).padStart(2, '0')}:00`} />
        <Stat label="Carbon" value={`${num(k.co2Kg / 1000, 2)} t`} note={`${num(a.gridKgCo2ePerKwh, 3)} kg CO2e/kWh, editable`} />
        <Stat label="Used while closed" value={kwh(k.idleKwh)} note={`${sek(k.idleKwh * a.energyPriceSekPerKwh)} in this period`} />
      </StatRow>
      </Band>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Latest 48 hours" sub={`${num(live)} kW in the last metered hour, ending ${stamp(ix.ds.meta.clock)} (demo clock)`} table={{ cols: ['Hour', 'Load (kW)'], rows: recent.hours.map((h, i) => [stamp(at(h).toISOString().slice(0, 16)), num(recent.series[i])]) }}><TimeChart label="Hourly load over the latest 48 hours" height={210} format={(v) => `${num(v)}`} data={recent.hours.map((h, i) => ({ label: `${String(at(h).getUTCHours()).padStart(2, '0')}:00`, full: stamp(at(h).toISOString().slice(0, 16)), kw: recent.series[i] }))} tooltipTitle={(r) => String(r.full)} refs={[{ y: k.peakKw, label: `Period peak ${num(k.peakKw)} kW` }]} series={[{ key: 'kw', name: 'Load, kW', color: 'var(--s1)', kind: 'area' }]} /></Panel>
        <Panel title="Consumption by day" sub="kWh" table={{ cols: ['Day', 'Energy (kWh)', 'Per unit (kWh)'], rows: days.map((d) => [d.label, num(d.energyKwh), num(d.kwhPerUnit, 2)]) }}><TimeChart label="Energy by day" height={210} data={days.map((d) => ({ label: d.label, e: d.energyKwh }))} series={[{ key: 'e', name: 'Energy', color: 'var(--s1)', kind: 'bar' }]} format={num} /></Panel>
      </div>
      <Panel title="Savings found" sub={m.recs.length ? `About ${sek(saving)} and ${kwh(savingKwh)} a year, modelled from this period` : undefined}><RecList items={m.recs} /></Panel>
      <Panel title="Average load by weekday and hour" sub="Dark cells outside shift hours point to equipment left running" table={{ cols: ['Day', ...Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`)], rows: m.heat.map((r, i) => [['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]!, ...r.map((v) => num(v))]) }}><Heatmap grid={m.heat} unit="kW" rowNames={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']} colNames={Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`)} /></Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Lines compared" sub="Energy per good unit. Products differ, so a line's own trend matters more than its rank." table={{ cols: ['Line', 'kWh per unit', 'Against plant average', 'Energy (kWh)', 'While closed (kWh)'], rows: m.lines.map((l) => [l.line.name, num(l.k.kwhPerUnit, 2), l.k.kwhPerUnit ? signed(l.k.kwhPerUnit / plantAvg - 1, (x) => pct(x, 0)) : '–', num(l.k.energyKwh), num(l.k.idleKwh)]) }}>
          <HBars format={(v) => `${num(v, 2)} kWh`} mark={{ value: plantAvg, label: 'Plant average' }} onPick={(id) => setScope({ line: id })} rows={m.lines.filter((l) => l.k.kwhPerUnit).map((l) => { const w = m.linesWas?.find((x) => x.line.id === l.line.id)?.k.kwhPerUnit; return { key: l.line.id, label: l.line.name, value: l.k.kwhPerUnit!, color: LINE_COLORS[l.line.id], note: `${signed(l.k.kwhPerUnit! / plantAvg - 1, (x) => pct(x, 0))} against the plant average${w ? `, ${signed(l.k.kwhPerUnit! / w - 1, (x) => pct(x, 1))} against its own previous period` : ''}` } })} />
        </Panel>
        <Panel title="Production and energy" sub={fit ? `Each dot is a working day. Correlation ${num(fit.r, 2)}. About ${kwh(Math.max(0, fit.intercept))} a day does not depend on output.` : 'Choose at least three working days'} table={{ cols: ['Day', 'Good units', 'Energy (kWh)'], rows: worked.map((d) => [d.label, num(d.output), num(d.energyKwh)]) }}>{fit ? <Dots label="Daily output against energy" data={worked.map((d) => ({ x: d.output, y: d.energyKwh, name: fmtDayLong(d.date) }))} fit={fit} xName="Good units per day" yName="Energy, kWh" xf={num} yf={num} /> : <Empty title="Not enough days" />}</Panel>
        <Panel title="Cost forecast, next four weeks" sub={`About ${sek(next * a.energyPriceSekPerKwh)}. On past days the method was off by ${pct(fc.mape, 1)} on average.`} table={{ cols: ['Day', 'Forecast (SEK)', 'Low', 'High'], rows: fc.points.map((d) => [fmtDay(dayDate(ix, d.day)), num(d.kwh * a.energyPriceSekPerKwh), num(d.low * a.energyPriceSekPerKwh), num(d.high * a.energyPriceSekPerKwh)]) }}><BandChart label="Energy cost forecast" format={(v) => num(v)} data={fcData} /><Note>Mean of the last four matching weekdays, moved by the recent trend. It assumes the normal shift calendar, so it does not know about holidays.</Note></Panel>
        <Panel title="Machines" sub="Select one to open it" table={{ cols: ['Machine', 'Energy (kWh)', 'While closed (kWh)', 'Cost'], rows: m.machines.map((x) => [`${x.machine.id} ${x.machine.name}`, num(x.k.energyKwh), num(x.k.idleKwh), sek(x.k.energyCostSek)]) }}><SimpleTable max={330} cols={['Machine', 'Energy', 'Share', 'While closed']} rows={m.machines.map((x) => [`${x.machine.id} ${x.machine.name}`, kwh(x.k.energyKwh), pct(x.k.energyKwh / k.energyKwh, 0), kwh(x.k.idleKwh)])} onRow={(i) => go(`machine-${m.machines[i]!.machine.id.toLowerCase()}`)} /></Panel>
      </div>
    </div>
  )
}
