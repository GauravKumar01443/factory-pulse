/**
 * The single place KPIs are defined. Every page, report, alert summary and assistant answer calls these
 * functions, so a number shown in two places is the same number. backend/app/kpi.py mirrors `kpis`.
 */
import type { Assumptions, Category, Dataset, Downtime, Line, Machine, Scope } from './types'
import { plantDate } from './format'

export const CATEGORIES: { key: Category; label: string; planned: boolean }[] = [
  { key: 'breakdown', label: 'Machine breakdown', planned: false },
  { key: 'changeover', label: 'Changeover', planned: true },
  { key: 'material_shortage', label: 'Material shortage', planned: false },
  { key: 'operator', label: 'Operator-related stop', planned: false },
  { key: 'maintenance_delay', label: 'Maintenance delay', planned: false },
  { key: 'planned_maintenance', label: 'Planned maintenance', planned: true },
]
export const categoryLabel = (k: Category) => CATEGORIES.find((c) => c.key === k)!.label
const isPlanned = (k: Category) => k === 'planned_maintenance' || k === 'changeover'

type ProdRow = {
  day: number; shift: number; m: number; scheduled: number; run: number; count: number; rejects: number; scrap: number
} & Record<Category, number>

/** A downtime event cut at shift boundaries, so shift and day filters add up exactly. */
export type Segment = { event: Downtime; day: number; shift: number; minutes: number; first: boolean }

export type Index = {
  ds: Dataset
  prod: ProdRow[]
  segments: Segment[]
  machine: Map<string, Machine>
  line: Map<string, Line>
  /** Slowest ideal cycle on each line, seconds. It caps what the line can make. */
  lineCycle: Map<string, number>
  /** Planned good units per scheduled minute on each line. */
  plannedRate: Map<string, number>
  start: Date
}

export function buildIndex(ds: Dataset): Index {
  const col = Object.fromEntries(ds.production.columns.map((c, i) => [c, i]))
  const at = (r: number[], c: string) => r[col[c]!]!
  const prod = ds.production.rows.map((r) => ({
    day: at(r, 'day'), shift: at(r, 'shift'), m: at(r, 'machine'), scheduled: at(r, 'scheduled'), run: at(r, 'run'),
    count: at(r, 'count'), rejects: at(r, 'rejects'), scrap: at(r, 'scrap'), planned_maintenance: at(r, 'planned_maintenance'),
    changeover: at(r, 'changeover'), breakdown: at(r, 'breakdown'), material_shortage: at(r, 'material_shortage'),
    operator: at(r, 'operator'), maintenance_delay: at(r, 'maintenance_delay'),
  }))
  const segments: Segment[] = []
  for (const event of ds.downtime) {
    let a = event.startMin
    const end = a + event.minutes
    while (a < end) {
      const b = Math.min(end, (Math.floor(a / 480) + 1) * 480)
      segments.push({ event, day: Math.floor(a / 1440), shift: Math.floor((a % 1440) / 480), minutes: b - a, first: a === event.startMin })
      a = b
    }
  }
  const lineCycle = new Map(ds.lines.map((l) => [l.id, Math.max(...ds.machines.filter((m) => m.line === l.id && m.cycle).map((m) => m.cycle!))]))
  const plannedRate = new Map(ds.lines.map((l) => [l.id, ds.targets.rows.find((t) => t[2] === l.id)![3] / 480]))
  return {
    ds, prod, segments, lineCycle, plannedRate, start: plantDate(ds.meta.start),
    machine: new Map(ds.machines.map((m) => [m.id, m])), line: new Map(ds.lines.map((l) => [l.id, l])),
  }
}

export const dayDate = (ix: Index, day: number) => new Date(ix.start.getTime() + day * 864e5)
export const linesIn = (ix: Index, s: Pick<Scope, 'factory' | 'line'>) => ix.ds.lines.filter((l) => l.factory === s.factory && (!s.line || l.id === s.line))
export const machinesIn = (ix: Index, s: Pick<Scope, 'factory' | 'line' | 'machine'>) => {
  const lines = new Set(linesIn(ix, s).map((l) => l.id))
  return ix.ds.machines.filter((m) => lines.has(m.line) && (!s.machine || m.id === s.machine))
}
/** The equally long period before. A day still in progress has no fair comparison. */
export const previous = (ix: Index, s: Scope): Scope | null => {
  if (s.to >= ix.ds.meta.days) return null
  const n = s.to - s.from + 1
  return s.from - n >= 0 ? { ...s, from: s.from - n, to: s.from - 1 } : null
}
const inTime = (s: Scope, day: number, shift: number) => day >= s.from && day <= s.to && (s.shift === null || s.shift === shift)

function rowsIn(ix: Index, s: Scope) {
  const ok = new Set(machinesIn(ix, s).map((m) => ix.ds.machines.indexOf(m)))
  return ix.prod.filter((r) => ok.has(r.m) && inTime(s, r.day, r.shift))
}
export function segmentsIn(ix: Index, s: Scope) {
  const lines = new Set(linesIn(ix, s).map((l) => l.id))
  const line = s.machine ? ix.machine.get(s.machine)!.line : null
  const makes = s.machine ? ix.machine.get(s.machine)!.cycle !== null : true
  return ix.segments.filter((g) => {
    if (!inTime(s, g.day, g.shift) || !lines.has(g.event.line)) return false
    if (!s.machine) return true
    return g.event.machine === s.machine || (g.event.scope === 'line' && g.event.line === line && makes)
  })
}
/** Machine-minutes stopped: a whole-line stop counts once for each machine on the line. */
export const machineMinutes = (g: Segment, s: Scope) => g.minutes * (s.machine ? 1 : g.event.machines)

export type Oee = { ppt: number; run: number; ideal: number; idealGood: number; oee: number | null; availability: number | null; performance: number | null; quality: number | null }
function oeeOf(ix: Index, rows: ProdRow[]): Oee {
  let ppt = 0, run = 0, ideal = 0, idealGood = 0
  for (const r of rows) {
    const cycle = ix.ds.machines[r.m]!.cycle
    if (!cycle) continue
    ppt += r.scheduled - r.planned_maintenance
    run += r.run
    ideal += (cycle * r.count) / 60
    idealGood += (cycle * (r.count - r.rejects)) / 60
  }
  const q = (a: number, b: number) => (b > 0 ? a / b : null)
  return { ppt, run, ideal, idealGood, oee: q(idealGood, ppt), availability: q(run, ppt), performance: q(ideal, run), quality: q(idealGood, ideal) }
}

export type Kpis = Oee & {
  output: number; target: number; started: number; attainment: number | null
  plannedMinutes: number; unplannedMinutes: number; scheduledMinutes: number; runMinutes: number; utilisation: number | null
  rejects: number; scrap: number; defectRate: number | null; scrapRate: number | null
  energyKwh: number; idleKwh: number; peakKw: number; peakHour: number; energyCostSek: number; kwhPerUnit: number | null; co2Kg: number
  maintenanceCostSek: number; byCategory: Record<Category, number>
}

export function kpis(ix: Index, s: Scope, a: Assumptions): Kpis {
  const rows = rowsIn(ix, s)
  const byCategory = { planned_maintenance: 0, changeover: 0, breakdown: 0, material_shortage: 0, operator: 0, maintenance_delay: 0 }
  let scheduledMinutes = 0, runMinutes = 0, rejects = 0, scrap = 0
  for (const r of rows) {
    scheduledMinutes += r.scheduled
    runMinutes += r.run
    rejects += r.rejects
    scrap += r.scrap
    for (const c of CATEGORIES) byCategory[c.key] += r[c.key]
  }
  const lines = new Set(s.machine ? [ix.machine.get(s.machine)!.line] : linesIn(ix, s).map((l) => l.id))
  let target = 0, started = 0, output = 0
  for (const t of ix.ds.targets.rows) if (lines.has(t[2]) && inTime(s, t[0], t[1])) { target += t[3]; started += t[4]; output += t[5] }
  const e = energy(ix, s)
  const maintenanceCostSek = maintenanceIn(ix, s).reduce((n, r) => n + r.labourHours * a.labourSekPerHour + r.partsCost, 0)
  const plannedMinutes = byCategory.planned_maintenance + byCategory.changeover
  return {
    ...oeeOf(ix, rows), output, target, started, attainment: target ? output / target : null,
    plannedMinutes, unplannedMinutes: scheduledMinutes - runMinutes - plannedMinutes, scheduledMinutes, runMinutes,
    utilisation: scheduledMinutes ? runMinutes / scheduledMinutes : null,
    rejects, scrap, defectRate: started ? rejects / started : null, scrapRate: started ? scrap / started : null,
    energyKwh: e.total, idleKwh: e.idle, peakKw: e.peak, peakHour: e.peakHour, energyCostSek: e.total * a.energyPriceSekPerKwh,
    kwhPerUnit: output ? e.total / output : null, co2Kg: e.total * a.gridKgCo2ePerKwh, maintenanceCostSek, byCategory,
  }
}

export const maintenanceIn = (ix: Index, s: Scope) => {
  const ok = new Set(machinesIn(ix, s).map((m) => m.id))
  return ix.ds.maintenance.filter((r) => ok.has(r.machine) && inTime(s, Math.floor(r.startMin / 1440), Math.floor((r.startMin % 1440) / 480)))
}

/** Hours in scope, as positions in the telemetry arrays. */
export function hoursIn(ix: Index, s: Scope): number[] {
  const out: number[] = []
  for (let h = s.from * 24; h < Math.min((s.to + 1) * 24, ix.ds.meta.hours); h++) if (s.shift === null || Math.floor((h % 24) / 8) === s.shift) out.push(h)
  return out
}
const scheduledHour = (ix: Index, h: number) => ix.ds.meta.scheduled[Math.floor(h / 24)]![Math.floor((h % 24) / 8)] === 1

/** Metered electricity. `idle` is what machines draw while the plant is closed. */
export function energy(ix: Index, s: Scope) {
  const ms = machinesIn(ix, s), scale = ix.ds.meta.scale.kw, hrs = hoursIn(ix, s)
  const series = hrs.map(() => 0)
  let idle = 0
  for (const m of ms) {
    const kw = ix.ds.telemetry[m.id]!.kw
    for (let i = 0; i < hrs.length; i++) series[i]! += kw[hrs[i]!]! / scale
  }
  let total = 0, peak = 0, peakHour = hrs[0] ?? 0
  series.forEach((v, i) => {
    total += v
    if (!scheduledHour(ix, hrs[i]!)) idle += v
    if (v > peak) { peak = v; peakHour = hrs[i]! }
  })
  return { total, idle, peak, peakHour, series, hours: hrs }
}

/** Average load by weekday and hour of day. Rows start on Monday. */
export function heatmap(ix: Index, s: Scope): (number | null)[][] {
  const e = energy(ix, s)
  const sum = Array.from({ length: 7 }, () => Array<number>(24).fill(0)), n = sum.map((r) => r.map(() => 0))
  e.hours.forEach((h, i) => {
    const t = new Date(ix.start.getTime() + h * 36e5)
    const d = (t.getUTCDay() + 6) % 7
    sum[d]![t.getUTCHours()]! += e.series[i]!
    n[d]![t.getUTCHours()]! += 1
  })
  return sum.map((r, d) => r.map((v, h) => (n[d]![h] ? v / n[d]![h]! : null)))
}

export type Point = Kpis & { day: number; date: Date; label: string }
/** One point per day, or per week when the range is long. */
export function trend(ix: Index, s: Scope, a: Assumptions, bucket: 1 | 7 = 1): Point[] {
  const out: Point[] = []
  for (let d = bucket === 7 ? s.to - Math.floor((s.to - s.from + 1) / 7) * 7 + 1 : s.from; d <= s.to; d += bucket) {
    const k = kpis(ix, { ...s, from: d, to: Math.min(d + bucket - 1, s.to) }, a)
    const date = dayDate(ix, d)
    out.push({ ...k, day: d, date, label: date.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }) })
  }
  return out
}

export const byLine = (ix: Index, s: Scope, a: Assumptions) => linesIn(ix, s).map((line) => ({ line, k: kpis(ix, { ...s, line: line.id }, a) }))
export const byMachine = (ix: Index, s: Scope, a: Assumptions) => machinesIn(ix, s).map((machine) => ({ machine, k: kpis(ix, { ...s, line: machine.line, machine: machine.id }, a) }))
export const byShift = (ix: Index, s: Scope, a: Assumptions) =>
  ix.ds.meta.shifts.filter((x) => s.shift === null || x.id === s.shift).map((shift) => ({ shift, k: kpis(ix, { ...s, shift: shift.id }, a) }))

/** The station with the least effective capacity sets the pace of the line. */
export function bottleneck(ix: Index, s: Scope, lineId: string) {
  const stations = ix.ds.machines.filter((m) => m.line === lineId && m.cycle).map((machine) => {
    const o = oeeOf(ix, rowsIn(ix, { ...s, line: lineId, machine: machine.id }))
    const capacity = o.ppt ? (o.run * 60) / machine.cycle! / (o.ppt / 60) : 0
    return { machine, capacity, availability: o.availability, load: o.run ? o.ideal / o.run : 0 }
  })
  const sorted = [...stations].sort((a, b) => a.capacity - b.capacity)
  return { stations, worst: sorted[0]!, next: sorted[1]! }
}

// ---- downtime ----------------------------------------------------------------------------------

/** Line-minutes of lost output. Whole-line stops count in full, single-machine stops pass through buffers. */
export const lostLineMinutes = (g: { event: Downtime; minutes: number }, a: Assumptions) => {
  return g.event.scope === 'line' ? g.minutes : g.minutes * a.passThrough
}
export function stopCost(ix: Index, g: { event: Downtime; minutes: number }, a: Assumptions) {
  const lost = lostLineMinutes(g, a), units = lost * ix.plannedRate.get(g.event.line)!
  // The margin is after direct labour. People stay on the payroll during a stop, so idle labour is added.
  const margin = units * ix.line.get(g.event.line)!.marginSek, labour = (lost / 60) * a.operatorsPerLine * a.labourSekPerHour
  return { units, margin, labour, total: margin + labour }
}
export type Loss = { key: string; label: string; minutes: number; events: number; units: number; cost: number; planned: boolean }
export function losses(ix: Index, s: Scope, a: Assumptions, by: 'category' | 'cause' | 'machine' | 'line'): Loss[] {
  const out = new Map<string, Loss>()
  for (const g of segmentsIn(ix, s)) {
    const e = g.event
    const [key, label] =
      by === 'category' ? [e.category, categoryLabel(e.category)] : by === 'cause' ? [e.cause, e.cause]
        : by === 'machine' ? (e.machine ? [e.machine, `${e.machine} ${ix.machine.get(e.machine)!.name}`] : [e.line, `${ix.line.get(e.line)!.name}, whole line`])
          : [e.line, ix.line.get(e.line)!.name]
    const row = out.get(key) ?? { key, label, minutes: 0, events: 0, units: 0, cost: 0, planned: isPlanned(e.category) }
    const c = stopCost(ix, g, a)
    row.minutes += machineMinutes(g, s)
    row.events += g.first ? 1 : 0
    row.units += c.units
    row.cost += c.total
    out.set(key, row)
  }
  return [...out.values()].sort((x, y) => y.minutes - x.minutes)
}
export const downtimeCost = (ix: Index, s: Scope, a: Assumptions, unplannedOnly = true) =>
  segmentsIn(ix, s).reduce((n, g) => (unplannedOnly && isPlanned(g.event.category) ? n : n + stopCost(ix, g, a).total), 0)

/** MTBF = running hours / breakdowns. MTTR = mean breakdown duration. Short stops count as breakdowns. */
export function reliability(ix: Index, s: Scope) {
  const run = rowsIn(ix, s).reduce((n, r) => n + r.run, 0)
  const stops = segmentsIn(ix, s).filter((g) => g.event.category === 'breakdown')
  const events = stops.filter((g) => g.first).length
  const minutes = stops.reduce((n, g) => n + g.minutes, 0)
  return { events, mtbfHours: events ? run / 60 / events : null, mttrMinutes: events ? minutes / events : null }
}

export function defects(ix: Index, s: Scope, by: 'type' | 'machine') {
  const ms = new Set(machinesIn(ix, s).map((m) => ix.ds.machines.indexOf(m))), out = new Map<string, number>()
  for (const [day, shift, m, type, qty] of ix.ds.defects.rows) {
    if (!ms.has(m) || !inTime(s, day, shift)) continue
    const key = by === 'type' ? type : ix.ds.machines[m]!.id
    out.set(key, (out.get(key) ?? 0) + qty)
  }
  return [...out].map(([key, qty]) => ({ key, qty })).sort((a, b) => b.qty - a.qty)
}

/** Splits scheduled time into good output and each kind of loss. All values are machine-minutes. */
export function lossTree(k: Kpis) {
  const makerDown = k.ppt - k.run
  return [
    { key: 'good', label: 'Good output', minutes: k.idealGood },
    { key: 'quality', label: 'Quality loss', minutes: k.ideal - k.idealGood },
    { key: 'speed', label: 'Speed and waiting loss', minutes: k.run - k.ideal },
    { key: 'stops', label: 'Stops and changeovers', minutes: makerDown },
  ]
}

/** Explains a change in OEE. Log shares split the change exactly between the three factors. */
export function explainOee(now: Oee, before: Oee) {
  if (!now.oee || !before.oee) return null
  const delta = now.oee - before.oee, total = Math.log(now.oee / before.oee)
  const share = (a: number | null, b: number | null) => (Math.abs(total) < 1e-9 ? 0 : (Math.log(a! / b!) / total) * delta)
  return {
    delta,
    availability: share(now.availability, before.availability),
    performance: share(now.performance, before.performance),
    quality: share(now.quality, before.quality),
  }
}

export function pearson(xs: number[], ys: number[]) {
  const n = xs.length
  if (n < 3) return null
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
  let xy = 0, xx = 0, yy = 0
  xs.forEach((x, i) => { xy += (x - mx) * (ys[i]! - my); xx += (x - mx) ** 2; yy += (ys[i]! - my) ** 2 })
  if (!xx || !yy) return null
  return { r: xy / Math.sqrt(xx * yy), slope: xy / xx, intercept: my - (xy / xx) * mx }
}

/** Weeks of production in scope, for scaling a measured period to a year. */
export const annualFactor = (s: Scope, a: Assumptions) => a.operatingWeeksPerYear / ((s.to - s.from + 1) / 7)

/**
 * Energy forecast: the mean of the last four same weekdays, moved by the week-on-week trend.
 * The band is the 80% range of errors when the same method predicts the last four weeks.
 */
export function forecastEnergy(ix: Index, s: Scope, days = 28) {
  const daily = (d: number) => energy(ix, { ...s, from: d, to: d }).total
  const last = ix.ds.meta.days - 1, first = Math.max(0, last - 55)
  const v = Array.from({ length: last - first + 1 }, (_, i) => daily(first + i))
  const predict = (hist: number[], ahead: number) => {
    const n = hist.length, same = [1, 2, 3, 4].map((w) => hist[n - w * 7 + ((ahead - 1) % 7)]!)
    const wk = [0, 1, 2, 3].map((w) => hist.slice(n - (w + 1) * 7, n - w * 7).reduce((x, y) => x + y, 0))
    const slope = Math.max(-0.02, Math.min(0.02, (wk[0]! + wk[1]!) / (wk[2]! + wk[3]!) / 2 - 0.5)) // capped at 2% a week
    return (same.reduce((x, y) => x + y, 0) / 4) * (1 + slope * (Math.ceil(ahead / 7) + 1))
  }
  const errors: number[] = [], apes: number[] = []
  for (let i = 28; i < v.length; i++) {
    const p = predict(v.slice(0, i), 1)
    errors.push(v[i]! - p)
    if (v[i]! > 0) apes.push(Math.abs(v[i]! - p) / v[i]!)
  }
  const sorted = [...errors].sort((x, y) => x - y), lo = sorted[Math.floor(sorted.length * 0.1)] ?? 0, hi = sorted[Math.floor(sorted.length * 0.9)] ?? 0
  return {
    mape: apes.reduce((x, y) => x + y, 0) / apes.length,
    points: Array.from({ length: days }, (_, i) => { const p = predict(v, i + 1); return { day: last + 1 + i, kwh: p, low: Math.max(0, p + lo), high: p + hi } }),
    recent: v.slice(-28).map((kwh, i) => ({ day: last - 27 + i, kwh })),
  }
}
