import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildIndex, CATEGORIES, kpis, losses, previous } from '../src/lib/analytics'
import { machineHealth } from '../src/lib/health'
import { ingestHour, type HourReport } from '../src/lib/pipeline'
import { Plant } from '../src/lib/plant'
import { measureResults, recommendations } from '../src/lib/recommend'
import type { Assumptions, Dataset, WorkOrder } from '../src/lib/types'

const raw = readFileSync('../backend/artifacts/dataset.json', 'utf8')
const fresh = () => JSON.parse(raw) as Dataset
const A = (ds: Dataset) => Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions
function run(ds: Dataset, hours: number, each?: (ds: Dataset, r: HourReport) => void) {
  const plant = new Plant(ds)
  for (let i = 0; i < hours; i++) { const r = plant.step(ds); ds = ingestHour(ds, r); each?.(ds, r) }
  return ds
}
const order = (ds: Dataset, machine: string, x: Partial<WorkOrder> = {}): WorkOrder => ({ id: 'WO-9001', machine, title: 'Test', type: 'condition_based', priority: 'urgent', status: 'open', assignee: 'Maja Holm', createdAt: ds.meta.clock, dueAt: ds.meta.clock, completedAt: null, source: 'manual', alertId: null, notes: '', ...x })

describe('live plant', () => {
  const start = fresh(), n0 = start.downtime.length, ds = run(start, 24 * 14), ix = buildIndex(ds), a = A(ds)
  const s = { factory: 'F1', line: null, machine: null, shift: null, from: 91, to: 104 }, k = kpis(ix, s, a)
  it('moves the clock and keeps the books balanced', () => {
    expect([ds.meta.days, ds.meta.hours, ds.meta.clock]).toEqual([105, 105 * 24, '2027-01-02T06:00'])
    for (const r of ds.production.rows) { expect(r.slice(4, 11).reduce((x, y) => x + y, 0)).toBe(r[3]); expect(((ds.machines[r[2]!]!.cycle ?? 0) * r[11]!) / 60).toBeLessThanOrEqual(r[10]! + 1e-9) }
    const l = losses(ix, s, a, 'category')
    for (const c of CATEGORIES) expect(l.find((x) => x.key === c.key)?.minutes ?? 0).toBe(k.byCategory[c.key])
    expect(ds.defects.rows.filter((d) => d[0] >= 91).reduce((n, d) => n + d[4], 0)).toBe(kpis(ix, s, a).rejects + kpis(ix, { ...s, factory: 'F2' }, a).rejects)
    for (const m of ds.machines) expect(ds.telemetry[m.id]!.kw).toHaveLength(ds.meta.hours)
  })
  it('behaves like the history it continues', () => {
    const b = kpis(ix, previous(ix, s)!, a)
    expect(Math.abs(k.oee! - b.oee!)).toBeLessThan(0.05)
    expect(Math.abs(k.energyKwh / b.energyKwh - 1)).toBeLessThan(0.06)
    expect(k.attainment!).toBeGreaterThan(0.85)
    expect(ds.downtime.length - n0).toBeGreaterThan(300)
  })
  it('leaves the previous hour readable, so changes can be noticed', () => { const d = fresh(), n = ingestHour(d, new Plant(d).step(d)); expect([d.meta.hours, n.meta.hours]).toEqual([2184, 2185]) })
  it('raises new alerts with unique ids', () => { expect(new Set(ds.alerts.map((x) => x.id)).size).toBe(ds.alerts.length); expect(ds.alerts.length).toBeGreaterThan(start.alerts.length) })
})

describe('actions change the plant', () => {
  const fails = (ds: Dataset) => ds.downtime.some((e) => e.machine === 'M-104' && e.startMin >= 91 * 1440 && e.mode === 'bearing_wear')
  it('lets M-104 fail when nobody acts', () => expect(fails(run(fresh(), 24 * 6))).toBe(true))
  it('prevents the failure when the work order is carried out', () => {
    let ds = fresh()
    ds.workOrders.push(order(ds, 'M-104'))
    ds = run(ds, 24 * 6)
    const o = ds.workOrders.at(-1)!
    expect(o.status).toBe('done')
    expect(fails(ds)).toBe(false)
    expect(machineHealth(buildIndex(ds), ds.machines.find((m) => m.id === 'M-104')!).state).toBe('healthy')
    expect(ds.maintenance.some((r) => r.machine === 'M-104' && r.finding.startsWith('Bearing wear found early'))).toBe(true)
    expect(ds.alerts.filter((x) => x.machine === 'M-104' && x.type === 'equipment' && x.status !== 'resolved')).toHaveLength(0)
  })
  it('leaves an unassigned order waiting', () => { let ds = fresh(); ds.workOrders.push(order(ds, 'M-203', { assignee: null })); ds = run(ds, 12); expect(ds.workOrders.at(-1)!.status).toBe('open') })
  it('repairs at once when someone marks the order done', () => { let ds = fresh(); ds.workOrders.push(order(ds, 'M-203', { assignee: null })); ds = run(ds, 6, (d) => { if (d.meta.hours === 2185) d.workOrders = d.workOrders.map((o) => (o.id === 'WO-9001' ? { ...o, status: 'done' as const, completedAt: d.meta.clock } : o)) }); expect(ds.predictions['M-203']!.prob.at(-1)!).toBeLessThan(0.1) })
  it('measures accepted recommendations before and after', () => {
    let ds = fresh()
    const a = A(ds), all = recommendations(buildIndex(ds), { factory: 'F1', line: null, machine: null, shift: null, from: 61, to: 90 }, a)
    for (const key of ['idle-F1', 'changeover-L2', 'material-L3']) { const r = all.find((x) => x.key === key)!; ds.decisions[key] = { status: 'accepted', title: r.title, at: ds.meta.clock, targets: r.targets } }
    ds = run(ds, 24 * 14)
    const res = measureResults(buildIndex(ds), a, 'F1')
    expect(res).toHaveLength(3)
    for (const r of res) { expect(r.after!, r.key).toBeLessThan(r.before! * 0.85); expect(r.savedSek).toBeGreaterThan(0) }
    expect(recommendations(buildIndex(ds), { factory: 'F1', line: null, machine: null, shift: null, from: 75, to: 104 }, a).some((r) => ds.decisions[r.key])).toBe(false)
  })
})

const ref = '../backend/artifacts/live_reference.json'
it.skipIf(!existsSync(ref))('scores and alerts exactly like the server', () => {
  const want = JSON.parse(readFileSync(ref, 'utf8')) as { hours: number; predictions: Dataset['predictions']; alerts: Dataset['alerts'] }
  const reports = JSON.parse(readFileSync('../backend/artifacts/live_reports.json', 'utf8')) as HourReport[]
  let ds = fresh()
  for (const r of reports) ds = ingestHour(ds, r)
  expect(ds.meta.hours).toBe(want.hours)
  for (const [id, p] of Object.entries(want.predictions)) { const q = ds.predictions[id]!; expect(Math.abs(q.prob.at(-1)! - p.prob.at(-1)!), id).toBeLessThan(2e-4); expect(Math.abs(q.health.at(-1)! - p.health.at(-1)!)).toBeLessThan(0.11); expect(q.operatingHoursSinceService).toBe(p.operatingHoursSinceService) }
  const open = (l: Dataset['alerts']) => l.filter((x) => x.status !== 'resolved').map((x) => `${x.id} ${x.title}`).sort()
  expect(open(ds.alerts)).toEqual(open(want.alerts))
})
