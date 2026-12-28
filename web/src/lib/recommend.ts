/** Recommendation engine. Each rule reads the scoped data, states its evidence and prices the effect. */
import { annualFactor, bottleneck, dayDate, energy, kpis, linesIn, losses, machinesIn, previous, stopCost, type Index } from './analytics'
import { fmtDay, hours, kwh, num, pct } from './format'
import { machineHealth, RISK_WARNING } from './health'
import type { Assumptions, Scope } from './types'

export type Area = 'maintenance' | 'energy' | 'production'
export type Evidence = { label: string; value: string }
export type Recommendation = {
  key: string; area: Area; title: string; finding: string; action: string; evidence: Evidence[]
  /** One-off exposure for equipment, yearly saving for the rest. */
  valueSek: number; valueLabel: string; kwhPerYear?: number; method: string; line: string | null; machine: string | null; urgent: boolean
}

/** What a failure would cost: lost output while the machine is down plus the premium of an unplanned repair. */
export function failureCost(ix: Index, machineId: string, a: Assumptions) {
  const m = ix.machine.get(machineId)!
  const major = ix.ds.downtime.filter((e) => e.category === 'breakdown' && e.mode)
  const minutes = major.reduce((n, e) => n + e.minutes, 0) / major.length
  const stop = m.cycle ? stopCost(ix, { event: { ...major[0]!, line: m.line, scope: 'machine' }, minutes }, a).total : 0
  const mode = ix.ds.predictions[machineId]!.mode
  const repair = mode ? ix.ds.failureModes[mode.key]!.typicalRepairCost : 20000
  return { minutes, stop, repairPremium: repair * 0.65, total: stop + repair * 0.65 }
}

/** Load a well-managed machine of the plant draws while closed, as a share of its rated load. */
const REFERENCE_CLOSED_SHARE = 0.18

export function recommendations(ix: Index, s: Scope, a: Assumptions): Recommendation[] {
  const out: Recommendation[] = [], year = annualFactor(s, a), ms = machinesIn(ix, s)

  for (const m of ms) {
    const h = machineHealth(ix, m)
    if (h.risk < RISK_WARNING || h.state === 'maintenance') continue
    const c = failureCost(ix, m.id, a), card = ix.ds.modelCard, p = ix.ds.predictions[m.id]!
    const top = card.features.map((f, i) => ({ f, v: p.features[i]!, c: p.contributions[i]! })).sort((x, y) => y.c - x.c).slice(0, 2)
    out.push({
      key: `risk-${m.id}`, area: 'maintenance', line: m.line, machine: m.id, urgent: h.state === 'critical',
      title: `Inspect ${m.id} ${h.next.label === 'Within 24 h' ? 'within 24 hours' : 'before the estimated failure window'}`,
      finding: `${m.name} has a ${pct(h.risk, 0)} modelled chance of failing within ${card.horizonHours} operating hours.${h.mode ? ` The sensor pattern matches ${h.mode.label.toLowerCase()}.` : ''}`,
      action: h.mode?.action ?? 'Inspect the machine and confirm the sensor readings.',
      evidence: [
        ...top.map(({ f, v }) => ({ label: f.label, value: `${v > 0 ? '+' : ''}${num(v, f.unit === 'h' ? 0 : 1)} ${f.unit}` })),
        { label: 'Remaining life estimate', value: `${h.rul} operating h (${h.rulLow} to ${h.rulHigh})` },
      ],
      valueSek: h.risk * c.total, valueLabel: 'expected cost of waiting',
      method: `Failure risk × (lost output during an average ${num(c.minutes)}-minute major repair + 65% of the typical repair cost as the premium for an unplanned job).`,
    })
  }

  const closedHours = Array.from({ length: (s.to - s.from + 1) * 24 }, (_, i) => s.from * 24 + i).filter((h) => !ix.ds.meta.scheduled[Math.floor(h / 24)]![Math.floor((h % 24) / 8)])
  if (closedHours.length >= 24) {
    const waste = ms.filter((m) => m.kind !== 'Air compressor').map((m) => { // compressors have their own rule below
      const kw = ix.ds.telemetry[m.id]!.kw
      const mean = closedHours.reduce((n, h) => n + kw[h]! / ix.ds.meta.scale.kw, 0) / closedHours.length
      return { m, mean, excess: Math.max(0, mean - m.ratedKw * REFERENCE_CLOSED_SHARE) }
    }).filter((w) => w.excess > 0.5).sort((x, y) => y.excess - x.excess)
    const top = waste.slice(0, 5), excess = top.reduce((n, w) => n + w.excess, 0) * closedHours.length
    if (excess > 200) {
      const y = excess * year
      out.push({
        key: `idle-${s.line ?? s.factory}`, area: 'energy', line: s.line, machine: null, urgent: false,
        title: `Switch off ${top.length === 1 ? top[0]!.m.id : `${top.length} machines`} when the plant is closed`,
        finding: `${top.map((w) => w.m.id).join(', ')} keep drawing power outside scheduled shifts. Together they used ${kwh(excess)} more than a well-managed standby level in this period.`,
        action: 'Add automatic standby at shift end, starting with the largest load, and include it in the closing checklist.',
        evidence: top.slice(0, 3).map((w) => ({ label: `${w.m.id} average load while closed`, value: `${num(w.mean, 1)} kW (${pct(w.mean / w.m.ratedKw, 0)} of running load)` })),
        valueSek: y * a.energyPriceSekPerKwh, valueLabel: 'potential saving per year', kwhPerYear: y,
        method: `Closed-hours load above ${pct(REFERENCE_CLOSED_SHARE, 0)} of running load, scaled to ${a.operatingWeeksPerYear} weeks.`,
      })
    }
  }

  for (const m of ms.filter((x) => x.kind === 'Air compressor')) {
    const kw = ix.ds.telemetry[m.id]!.kw, scale = ix.ds.meta.scale.kw
    const closedMean = (from: number, to: number) => {
      const v: number[] = []
      for (let h = from * 24; h < to * 24; h++) if (!ix.ds.meta.scheduled[Math.floor(h / 24)]![Math.floor((h % 24) / 8)]) v.push(kw[h]! / scale)
      return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0
    }
    const now = closedMean(s.to - 6, s.to + 1), ref = closedMean(Math.max(0, s.to - 62), Math.max(7, s.to - 34))
    if (s.to > 62 && now > ref * 1.15) {
      const y = (now - ref) * 8760 * (a.operatingWeeksPerYear / 52)
      out.push({
        key: `air-${m.id}`, area: 'energy', line: m.line, machine: m.id, urgent: false, title: `Survey the compressed-air network fed by ${m.id}`,
        finding: `${m.name} now draws ${num(now, 1)} kW while nothing is running, up from ${num(ref, 1)} kW five to nine weeks earlier. Demand with no production points to leakage.`,
        action: 'Run an ultrasonic leak survey during a closed weekend and repair the largest leaks first.',
        evidence: [{ label: 'Closed-hours load, last 7 days', value: `${num(now, 1)} kW` }, { label: 'Closed-hours load, 5 to 9 weeks earlier', value: `${num(ref, 1)} kW` }],
        valueSek: y * a.energyPriceSekPerKwh, valueLabel: 'potential saving per year', kwhPerYear: y, method: 'Extra closed-hours load, assumed constant around the clock in operating weeks.',
      })
    }
  }

  const e = energy(ix, s)
  if (e.series.length >= 24 * 7) {
    const sorted = [...e.series].sort((x, y) => y - x), cut = sorted[Math.floor(sorted.length * 0.05)]!, over = e.series.filter((v) => v > cut).length
    const y = (e.peak - cut) * a.peakChargeSekPerKwMonth * 12
    if (y > 5000) out.push({
      key: `peak-${s.line ?? s.factory}`, area: 'energy', line: s.line, machine: null, urgent: false, title: `Hold the hourly peak at ${num(cut)} kW`,
      finding: `The highest hour reached ${num(e.peak)} kW, but load is above ${num(cut)} kW in only ${over} of ${e.series.length} hours.`,
      action: 'Stagger furnace and press start-ups at shift change so they do not coincide.',
      evidence: [{ label: 'Peak hour', value: `${num(e.peak)} kW` }, { label: 'Exceeded in 5% of hours', value: `${num(cut)} kW` }],
      valueSek: y, valueLabel: 'potential saving per year', method: 'Peak reduction × monthly demand charge × 12.',
    })
  }

  for (const line of linesIn(ix, s)) {
    if (s.machine) break
    const scoped = { ...s, line: line.id }
    const changes = ix.segments.filter((g) => g.first && g.event.line === line.id && g.event.category === 'changeover')
    const mean = (v: typeof changes) => (v.length ? v.reduce((n, g) => n + g.event.minutes, 0) / v.length : 0)
    const now = changes.filter((g) => g.day >= s.from && g.day <= s.to), early = changes.filter((g) => g.day < Math.min(s.from, 49))
    if (now.length >= 5 && early.length >= 8 && mean(now) > mean(early) * 1.15) {
      const minutes = (mean(now) - mean(early)) * now.length
      const v = stopCost(ix, { event: now[0]!.event, minutes }, a).total * year
      out.push({
        key: `changeover-${line.id}`, area: 'production', line: line.id, machine: null, urgent: false, title: `Bring ${line.name} changeovers back to ${num(mean(early))} minutes`,
        finding: `Changeovers on ${line.name} average ${num(mean(now))} minutes, up from ${num(mean(early))} earlier in the data. ${now.length} changeovers in this period cost ${hours(minutes)} of extra line time.`,
        action: 'Film two changeovers, move setup work outside the stop, and check the new die set for fit.',
        evidence: [{ label: 'Average now', value: `${num(mean(now))} min` }, { label: 'Average in the first seven weeks', value: `${num(mean(early))} min` }, { label: 'Changeovers in period', value: num(now.length) }],
        valueSek: v, valueLabel: 'potential gain per year', method: 'Extra line minutes × (planned output rate × contribution margin + idle labour), scaled to a year.',
      })
    }

    const mat = losses(ix, scoped, a, 'category').find((l) => l.key === 'material_shortage')
    const before = previous(scoped), matBefore = before ? losses(ix, before, a, 'category').find((l) => l.key === 'material_shortage') : undefined
    if (mat && mat.events >= 3 && mat.events > (matBefore?.events ?? 0) * 1.5 && mat.minutes > (matBefore?.minutes ?? 0) * 1.1) {
      const cause = losses(ix, scoped, a, 'cause').filter((l) => ['Raw material not staged', 'Supplier delivery late', 'Wrong material delivered'].includes(l.key))[0]!
      out.push({
        key: `material-${line.id}`, area: 'production', line: line.id, machine: null, urgent: false, title: `Secure material supply to ${line.name}`,
        finding: `${line.name} stopped ${mat.events} times for missing material, ${before ? `against ${matBefore?.events ?? 0} in the period before` : 'in this period'}. The main reason logged is "${cause.label.toLowerCase()}".`,
        action: 'Hold one shift of safety stock at the line until deliveries are reliable, and review the supplier.',
        evidence: [{ label: 'Material stops', value: num(mat.events) }, { label: 'Lost units (modelled)', value: num(mat.units) }],
        valueSek: mat.cost, valueLabel: 'cost in this period', method: 'Whole-line stop minutes × (planned output rate × contribution margin + idle labour). Not scaled to a year, because the cause looks temporary.',
      })
    }

    const b = bottleneck(ix, scoped, line.id), gain = Math.min(b.next.capacity / b.worst.capacity - 1, 0.1)
    if (gain > 0.012) {
      const k = kpis(ix, scoped, a), units = k.output * gain * year
      out.push({
        key: `bottleneck-${line.id}`, area: 'production', line: line.id, machine: b.worst.machine.id, urgent: false, title: `Relieve the bottleneck at ${b.worst.machine.id}`,
        finding: `${b.worst.machine.name} sets the pace of ${line.name}. It can make ${num(b.worst.capacity, 1)} units per hour after stops; the next slowest station can make ${num(b.next.capacity, 1)}.`,
        action: 'Protect this station first: staff it through breaks, prioritise its repairs, and trim its cycle time.',
        evidence: [{ label: `${b.worst.machine.id} capacity after stops`, value: `${num(b.worst.capacity, 1)} units/h` }, { label: `${b.next.machine.id} capacity after stops`, value: `${num(b.next.capacity, 1)} units/h` }],
        valueSek: units * line.marginSek, valueLabel: 'potential gain per year', method: 'Output gained if this station matched the next slowest, × contribution margin. Assumes the extra units can be sold.',
      })
    }
  }
  // Across a whole plant, only the most valuable bottleneck is worth a manager's attention at a time.
  const bottlenecks = out.filter((r) => r.key.startsWith('bottleneck')).sort((x, y) => y.valueSek - x.valueSek)
  return out.filter((r) => !bottlenecks.slice(1).includes(r)).sort((x, y) => Number(y.urgent) - Number(x.urgent) || y.valueSek - x.valueSek)
}

/** Faults caught at a planned service, and what the average major breakdown would have cost instead. */
export function avoidedStops(ix: Index, s: Scope, a: Assumptions) {
  const ids = new Set(machinesIn(ix, s).map((m) => m.id))
  const caught = ix.ds.maintenance.filter((r) => r.type === 'condition_based' && ids.has(r.machine) && r.startMin >= s.from * 1440 && r.startMin < (s.to + 1) * 1440)
  const value = caught.reduce((n, r) => {
    const c = failureCost(ix, r.machine, a), m = ix.machine.get(r.machine)!
    const planned = m.cycle ? stopCost(ix, { event: { ...ix.ds.downtime[0]!, line: m.line, scope: 'machine' }, minutes: r.minutes }, a).total : 0
    return n + Math.max(0, c.total - planned)
  }, 0)
  return { caught, value }
}

/** The period inside a sentence: "on 18 Dec" or "from 12 Dec to 18 Dec". */
export const periodPhrase = (ix: Index, s: Scope) => (s.from === s.to ? `on ${periodLabel(ix, s)}` : `from ${periodLabel(ix, s)}`)
export const periodLabel = (ix: Index, s: Scope) => (s.from === s.to ? fmtDay(dayDate(ix, s.from)) : `${fmtDay(dayDate(ix, s.from))} to ${fmtDay(dayDate(ix, s.to))}`)

