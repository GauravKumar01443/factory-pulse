/**
 * What the platform does with each hour of plant data: store it, move the clock, score every machine, and raise
 * or close alerts. The hosted demo runs this in the browser. backend/app/pipeline.py does the same on the server.
 */
import { plantDate, toIso } from './format'
import { features, score } from './scoring'
import type { Alert, Dataset, Downtime, MaintenanceRecord, OrderStatus, SensorKind } from './types'

export type HourReport = {
  hour: number
  readings: Record<string, Record<SensorKind, number | null> & { kw: number }>
  /** Running totals for the current shift; later reports replace earlier ones. */
  production: number[][]; targets: [number, number, string, number, number, number][]
  defects: [number, number, number, string, number][]
  downtime: Downtime[]
  maintenance: (MaintenanceRecord & { restores: boolean })[]
  orders: { id: string; status: OrderStatus }[]
  underMaintenance: string[]
}
export const at = (ds: Dataset, minute: number) => toIso(new Date(plantDate(ds.meta.start).getTime() + minute * 6e4))
export const isScheduled = (day: number, shift: number) => { const d = day % 7; return d === 0 ? shift === 0 : d !== 1 }
export const hourScheduled = (h: number) => isScheduled(Math.floor(h / 24), Math.floor((h % 24) / 8))
const STAFF: Record<Alert['type'], string> = { equipment: 'Maja Holm', maintenance: 'Maja Holm', energy: 'Johan Nyberg', production: 'Erik Sandberg', downtime: 'Erik Sandberg' }

/** Hour in which the machine last came back from service, counted back in scheduled hours. */
function serviceHour(end: number, since: number) {
  let h = end - 1, left = since
  while (h > 0 && !hourScheduled(h)) h--
  while (h > 0 && left > 0) { h--; if (hourScheduled(h)) left-- }
  return h
}
const upsert = <T,>(rows: T[], next: T[], same: (a: T, b: T) => boolean, look: number) => {
  for (const n of next) {
    let i = rows.length - 1
    const stop = Math.max(0, rows.length - look)
    while (i >= stop && !same(rows[i]!, n)) i--
    if (i >= stop) rows[i] = n
    else rows.push(n)
  }
}

/** Applies one hour and returns a new dataset. Long series grow in place, because copying them every hour is slow. */
export function ingestHour(before: Dataset, r: HourReport): Dataset {
  const ds = { ...before, predictions: { ...before.predictions } }
  if (r.hour !== ds.meta.hours) throw new Error(`Expected hour ${ds.meta.hours}, got ${r.hour}`)
  const now = (r.hour + 1) * 60, meta = { ...ds.meta, hours: r.hour + 1, days: Math.floor((r.hour + 1) / 24), clock: at(ds, now), scheduled: ds.meta.scheduled }
  while (meta.scheduled.length <= meta.days) meta.scheduled = [...meta.scheduled, [0, 1, 2].map((s) => Number(isScheduled(meta.scheduled.length, s)))]
  ds.meta = meta
  for (const [id, v] of Object.entries(r.readings)) for (const k of ['vib', 'temp', 'pres', 'cur', 'kw'] as const) if (v[k] !== null) ds.telemetry[id]![k]!.push(Math.round(v[k]! * meta.scale[k]))
  upsert(ds.production.rows, r.production, (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2], 60)
  upsert(ds.targets.rows, r.targets, (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2], 12)
  ds.defects.rows.push(...r.defects)
  upsert(ds.downtime, r.downtime, (a, b) => a.id === b.id, 120)
  ds.maintenance.push(...r.maintenance.map(({ restores: _, ...m }) => m))
  ds.machines = ds.machines.map((m) => ({ ...m, underMaintenance: r.underMaintenance.includes(m.id) }))
  ds.workOrders = ds.workOrders.map((o) => { const u = r.orders.find((x) => x.id === o.id); return u ? { ...o, status: u.status, completedAt: u.status === 'done' ? meta.clock : null } : o })

  const restored = new Set(r.maintenance.filter((m) => m.restores).map((m) => m.machine)), day = Math.floor(r.hour / 24)
  for (const m of ds.machines) {
    const p = ds.predictions[m.id]!, since = restored.has(m.id) ? 0 : p.operatingHoursSinceService + (hourScheduled(r.hour) ? 1 : 0)
    // Right after a repair there are no running hours to judge yet, so the machine starts from its baseline.
    const s = score(features(ds, m, restored.has(m.id) ? r.hour + 1 : serviceHour(r.hour + 1, since), r.hour + 1, since), m, ds)
    const put = (a: number[], v: number) => { const c = a.slice(); c[day] = v; return c }
    ds.predictions[m.id] = { ...s, prob: put(p.prob, s.prob), health: put(p.health, s.health), rul: put(p.rul, s.rul), operatingHoursSinceService: since }
  }
  ds.alerts = alertsAfter(ds, r, restored)
  return ds
}

function alertsAfter(ds: Dataset, r: HourReport, restored: Set<string>): Alert[] {
  const clock = ds.meta.clock, line = (id: string) => ds.lines.find((l) => l.id === id)!, added: Alert[] = []
  const list = ds.alerts.map((x) => (x.status !== 'resolved' && x.machine && restored.has(x.machine) && (x.type === 'equipment' || x.type === 'maintenance') ? { ...x, status: 'resolved' as const, assignee: x.assignee ?? STAFF[x.type], acknowledgedAt: x.acknowledgedAt ?? clock, resolvedAt: clock } : x))
  let id = Math.max(...list.map((x) => Number(x.id.slice(2))))
  const add = (x: Pick<Alert, 'type' | 'severity' | 'title' | 'detail' | 'line' | 'machine' | 'rule'>) => added.unshift({ ...x, id: `A-${++id}`, at: clock, factory: line(x.line!).factory, status: 'open', assignee: null, acknowledgedAt: null, resolvedAt: null })
  const dayAgo = at(ds, ds.meta.hours * 60 - 1440)
  /** Quiet while an equal alert is open, and for a day after someone closes one by hand. */
  const quiet = (machine: string, type: Alert['type'], sev?: Alert['severity']) => list.some((x) => x.machine === machine && x.type === type && (!sev || x.severity === sev || x.severity === 'critical') && (x.status !== 'resolved' || (x.resolvedAt! > dayAgo && !restored.has(machine))))
  for (const m of ds.machines) {
    if (m.underMaintenance || restored.has(m.id)) continue
    const p = ds.predictions[m.id]!, risk = p.prob.at(-1)!, sev = risk >= 0.6 ? 'critical' : risk >= 0.25 ? 'warning' : null
    if (sev && !quiet(m.id, 'equipment', sev)) add({ type: 'equipment', severity: sev, title: `${m.id} failure risk reached ${Math.round(risk * 100)}%`, detail: `${m.name}: the model puts the chance of failure within ${ds.modelCard.horizonHours} operating hours at ${Math.round(risk * 100)}%.`, line: m.line, machine: m.id, rule: `Failure risk at or above ${sev === 'critical' ? 60 : 25}%` })
    if (p.operatingHoursSinceService > ds.meta.serviceIntervalHours && !quiet(m.id, 'maintenance', 'warning')) add({ type: 'maintenance', severity: 'warning', title: `${m.id} service overdue`, detail: `${m.name} has run ${p.operatingHoursSinceService} operating hours since its last service. The service interval is ${ds.meta.serviceIntervalHours} hours.`, line: m.line, machine: m.id, rule: `Service interval ${ds.meta.serviceIntervalHours} operating hours` })
  }
  for (const e of r.downtime) {
    const planned = e.category === 'planned_maintenance' || e.category === 'changeover', limit = e.scope === 'line' ? 80 : 110, before = e.minutes - Math.min(e.minutes, (r.hour + 1) * 60 - Math.max(e.startMin, r.hour * 60))
    if (planned || e.minutes < limit || before >= limit) continue // raised once, in the hour the limit is passed
    const where = e.machine ?? line(e.line).name
    add({ type: 'downtime', severity: e.minutes >= 240 ? 'critical' : 'warning', title: `${where} stopped for more than ${limit} min`, detail: `${e.cause}. Logged as ${e.category.replace('_', ' ')}.`, line: e.line, machine: e.machine, rule: 'Unplanned stop of 110 min or more (80 min for a whole line)' })
  }
  if ((r.hour + 1) % 8 === 0) for (const [, s, l, target, , good] of r.targets) if (good < target * 0.55) add({ type: 'production', severity: 'warning', title: `${line(l).name} output ${Math.round((1 - good / target) * 100)}% below target`, detail: `${ds.meta.shifts[s]!.name} shift made ${good} good units against a target of ${target}.`, line: l, machine: null, rule: 'Shift output below 55% of target' })
  if ((r.hour + 1) % 168 === 48) for (const m of ds.machines) { // Monday 06:00: judge the weekend that just ended
    const w = Math.floor(r.hour / 168), kw = ds.telemetry[m.id]!.kw
    const mean = (k: number) => { let n = 0; for (let h = k * 168 + 8; h < k * 168 + 48; h++) n += kw[h]! / ds.meta.scale.kw; return n / 40 }
    const past = [1, 2, 3, 4, 5, 6].map((k) => mean(w - k)).sort((a, b) => a - b), ref = (past[2]! + past[3]!) / 2, v = mean(w)
    if (v > ref * 1.25 && v - ref > 3 && !quiet(m.id, 'energy')) add({ type: 'energy', severity: 'warning', title: `${m.id} closed-hours load ${Math.round((v / ref - 1) * 100)}% above normal`, detail: `${m.name} averaged ${Math.round(v)} kW while the plant was closed. The previous weeks' median was ${Math.round(ref)} kW.`, line: m.line, machine: m.id, rule: 'Closed-hours load more than 25% above the six-week median' })
  }
  return [...added, ...list]
}
