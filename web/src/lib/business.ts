/** Financial impact and what-if simulation. Outputs are estimates built on the editable assumptions. */
import { annualFactor, downtimeCost, energy, kpis, linesIn, segmentsIn, stopCost, type Index } from './analytics'
import { avoidedStops } from './recommend'
import type { Assumptions, Scope } from './types'

/** Wages paid while unplanned stops hold up a line. Kept apart from lost margin so the two are never added twice. */
export const idleLabour = (ix: Index, s: Scope, a: Assumptions) =>
  segmentsIn(ix, s).filter((g) => g.event.category !== 'planned_maintenance' && g.event.category !== 'changeover').reduce((n, g) => n + stopCost(ix, g, a).labour, 0)

export function financials(ix: Index, s: Scope, a: Assumptions) {
  const k = kpis(ix, s, a), year = annualFactor(s, a), months = ((s.to - s.from + 1) / 365) * 12
  const downtime = downtimeCost(ix, s, a)
  const stops = segmentsIn(ix, s).filter((g) => g.event.category === 'breakdown' || g.event.category === 'maintenance_delay')
  const breakdown = stops.reduce((n, g) => n + stopCost(ix, g, a).total, 0)
  // Only component failures that show up in the sensors first can be planned away. Jams and trips can't.
  const warned = stops.filter((g) => g.event.mode && g.event.mode !== 'electrical')
  const foreseeable = warned.reduce((n, g) => n + stopCost(ix, g, a).total + (g.first && g.event.category === 'breakdown' ? ix.ds.failureModes[g.event.mode!]!.typicalRepairCost * 0.65 : 0), 0)
  const waste = k.idleKwh * a.energyPriceSekPerKwh
  const preventable = foreseeable * a.preventableShare * year
  const wasteSaving = waste * 0.4 * year
  const benefit = preventable + wasteSaving
  return {
    k, year, downtime, breakdown, foreseeable, foreseeableStops: warned.filter((g) => g.first && g.event.category === 'breakdown').length, waste, peakCharge: k.peakKw * a.peakChargeSekPerKwMonth * months,
    operatingCost: k.energyCostSek + k.maintenanceCostSek + idleLabour(ix, s, a),
    annual: { downtime: downtime * year, breakdown: breakdown * year, waste: waste * year, maintenance: k.maintenanceCostSek * year, preventable, wasteSaving, benefit },
    roi: a.programmeCostSekPerYear > 0 ? (benefit - a.programmeCostSekPerYear) / a.programmeCostSekPerYear : null,
    paybackMonths: benefit > 0 ? (a.programmeCostSekPerYear / benefit) * 12 : null,
    avoided: avoidedStops(ix, s, a),
  }
}

/** Each lever is the share of today's loss that is removed, 0 to 1. */
export type Levers = { unplanned: number; changeover: number; speed: number; rejects: number; closedLoad: number }
export const NO_LEVERS: Levers = { unplanned: 0, changeover: 0, speed: 0, rejects: 0, closedLoad: 0 }
export type Outcome = { oee: number; availability: number; performance: number; quality: number; output: number; energyKwh: number; operatingCost: number; revenue: number }

export function simulate(ix: Index, s: Scope, a: Assumptions, v: Levers) {
  const k = kpis(ix, s, a), year = annualFactor(s, a), segs = segmentsIn(ix, s)
  let recovered = 0, units = 0, revenueUp = 0, marginUp = 0, labourSaved = 0
  const makes = (id: string | null) => id === null || ix.machine.get(id)!.cycle !== null
  for (const g of segs) {
    const cut = g.event.category === 'changeover' ? v.changeover : g.event.category === 'planned_maintenance' ? 0 : v.unplanned
    if (!cut) continue
    const c = stopCost(ix, g, a), line = ix.line.get(g.event.line)!
    if (makes(g.event.machine)) recovered += g.minutes * (s.machine ? 1 : g.event.machines) * cut
    units += c.units * cut
    revenueUp += c.units * cut * line.priceSek
    marginUp += c.units * cut * line.marginSek
    if (g.event.category !== 'changeover') labourSaved += c.labour * cut
  }
  const availability = (k.run + recovered) / k.ppt
  const performance = Math.min(1, k.performance! + (1 - k.performance!) * v.speed)
  const quality = Math.min(1, k.quality! + (1 - k.quality!) * v.rejects)
  for (const line of linesIn(ix, s)) {
    if (s.machine && ix.machine.get(s.machine)!.line !== line.id) continue
    const lk = kpis(ix, { ...s, line: line.id }, a)
    const extra = lk.output * (performance / k.performance! - 1) + lk.scrap * v.rejects
    units += extra
    revenueUp += extra * line.priceSek
    marginUp += extra * line.marginSek
  }
  // Running longer uses more electricity: price recovered time at the average load of a running hour.
  const e = energy(ix, s), runKwh = e.total - e.idle, extraKwh = k.runMinutes ? (runKwh / k.runMinutes) * recovered * 0.75 : 0
  const energyKwh = k.energyKwh + extraKwh - k.idleKwh * v.closedLoad
  const lineRevenue = linesIn(ix, s).reduce((n, l) => n + (s.machine && ix.machine.get(s.machine)!.line !== l.id ? 0 : kpis(ix, { ...s, line: l.id }, a).output * l.priceSek), 0)
  const labour = idleLabour(ix, s, a)
  const now: Outcome = { oee: k.oee!, availability: k.availability!, performance: k.performance!, quality: k.quality!, output: k.output, energyKwh: k.energyKwh, operatingCost: k.energyCostSek + k.maintenanceCostSek + idleLabour(ix, s, a), revenue: lineRevenue }
  const then: Outcome = {
    availability, performance, quality, oee: availability * performance * quality, output: k.output + units, energyKwh,
    operatingCost: energyKwh * a.energyPriceSekPerKwh + k.maintenanceCostSek + labour - labourSaved, revenue: lineRevenue + revenueUp,
  }
  return { now, then, year, extraUnits: units, marginPerYear: marginUp * year, revenuePerYear: revenueUp * year, costPerYear: (then.operatingCost - now.operatingCost) * year }
}
