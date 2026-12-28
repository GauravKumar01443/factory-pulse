/**
 * The simulated plant itself: machines wear, stop, get repaired and make parts, one hour at a time. It stands in
 * for the real factory and only produces an hourly report. It reads two things from the platform, as a real plant
 * would: work orders and accepted measures. Repairing a machine really does remove its fault.
 */
import { at, hourScheduled, type HourReport } from './pipeline'
import type { Category, Dataset, Downtime, Machine, MaintenanceRecord } from './types'

type Unit = {
  d: number; progress: number; length: number; mode: string | null; modes: string[]; closedShare: number; stoppedShare: number; leak: number
  wait: number; load: number; drift: number; temp: number
  stop: (Downtime & { left: number }) | null; delay: number; service: { order: string; left: number; event: Downtime | null; hours: number } | null
}
export type PlantState = { rng: number; units: Record<string, Unit>; lineStop: Record<string, (Downtime & { left: number }) | null>; shift: Record<string, number[]>; made: Record<string, [number, number]>; nextStop: number; nextRecord: number; handled: string[] }

const CATS: Category[] = ['planned_maintenance', 'changeover', 'breakdown', 'material_shortage', 'operator', 'maintenance_delay']
const SUDDEN = [['Sensor or limit switch fault', 0.34], ['Part jam', 0.36], ['Drive trip', 0.18], ['Control system fault', 0.12]] as const
const OPERATOR = [['No operator at station', 0.42], ['Setup adjustment', 0.36], ['Waiting for quality release', 0.22]] as const
const MATERIAL = [['Raw material not staged', 0.45], ['Supplier delivery late', 0.3], ['Wrong material delivered', 0.25]] as const
const CHANGEOVER: Record<string, number> = { L1: 0.42, L2: 0.62, L3: 0.36, L4: 0.3, L5: 0.58, L6: 0.34 }

export class Plant {
  s: PlantState
  constructor(ds: Dataset, saved?: PlantState) {
    this.s = saved ?? {
      rng: ds.meta.seed, lineStop: Object.fromEntries(ds.lines.map((l) => [l.id, null])), shift: {}, made: {}, nextStop: next(ds.downtime), nextRecord: next(ds.maintenance),
      handled: ds.workOrders.filter((o) => o.status === 'done' || o.status === 'cancelled').map((o) => o.id),
      units: Object.fromEntries(ds.machines.map((m) => { const t = ds.telemetry[m.id]!.temp!; return [m.id, { ...ds.plantState[m.id]!, wait: 0, load: 1, drift: 0, temp: t[t.length - 1]! / ds.meta.scale.temp, stop: null, delay: 0, service: null }] })),
    }
    if (!saved) for (const u of Object.values(this.s.units)) if (u.progress <= 0) u.wait = this.exp(1500)
  }
  private rand() { // mulberry32: small, fast, and its state is one number that can be saved
    let t = (this.s.rng = (this.s.rng + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  private norm(mean: number, sd: number) { return mean + sd * Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(2 * Math.PI * this.rand()) }
  private exp(mean: number) { return -mean * Math.log(1 - this.rand()) }
  private logn(median: number, sigma: number, lo: number, hi: number) { return Math.round(Math.min(hi, Math.max(lo, median * Math.exp(this.norm(0, sigma))))) }
  private pick(o: readonly (readonly [string, number])[]) { let r = this.rand(); for (const [n, w] of o) if ((r -= w) <= 0) return n; return o[0]![0] }
  private count(n: number, p: number) { let k = 0; for (let i = 0; i < n; i++) if (this.rand() < p) k++; return k }
  private renew(u: Unit) { u.d = 0; u.progress = 0; u.mode = null; u.wait = this.exp(1500) }

  step(ds: Dataset): HourReport {
    const hour = ds.meta.hours, open = hourScheduled(hour), openNext = hourScheduled(hour + 1), day = Math.floor(hour / 24), shift = Math.floor((hour % 24) / 8), start = hour * 60, S = this.s
    const r: HourReport = { hour, readings: {}, production: [], targets: [], defects: [], downtime: [], maintenance: [], orders: [], underMaintenance: [] }
    const measure = (key: string) => (ds.decisions[key]?.status === 'accepted' ? ds.decisions[key] : null)
    const standby = new Set(Object.entries(ds.decisions).filter(([k, d]) => k.startsWith('idle-') && d.status === 'accepted').flatMap(([, d]) => d.targets))
    const guarded = new Set(Object.entries(ds.decisions).filter(([k, d]) => k.startsWith('bottleneck-') && d.status === 'accepted').flatMap(([, d]) => d.targets))
    if (hour % 8 === 0) { S.shift = {}; S.made = {} }
    const lost: Record<string, Record<Category, number>> = Object.fromEntries(ds.machines.map((m) => [m.id, { planned_maintenance: 0, changeover: 0, breakdown: 0, material_shortage: 0, operator: 0, maintenance_delay: 0 }]))
    const used = (id: string) => CATS.reduce((n, c) => n + lost[id]![c], 0)
    const event = (m: Machine | null, line: string, machines: number, offset: number, category: Category, cause: string, mode: string | null = null): Downtime => ({ id: `D-${S.nextStop++}`, machine: m?.id ?? null, line, scope: m ? 'machine' : 'line', machines, startMin: start + offset, minutes: 0, category, cause, mode, at: at(ds, start + offset) })
    const log = ({ ...e }: Downtime & { left?: number }) => { delete e.left; r.downtime = [...r.downtime.filter((x) => x.id !== e.id), e] }
    const record = (m: Machine, type: MaintenanceRecord['type'], finding: string, minutes: number, partsCost: number, restores: boolean, who: string | null = null) => {
      const begin = Math.max(0, start + 60 - minutes)
      r.maintenance.push({ id: `R-${S.nextRecord++}`, machine: m.id, startMin: begin, type, finding, minutes, labourHours: Math.round((minutes / 60) * (type === 'corrective' ? 2.2 : 1.5) * 10) / 10, partsCost: Math.round(partsCost / 100) * 100, technician: who ?? ds.technicians[Math.floor(this.rand() * ds.technicians.length)]!, at: at(ds, begin), restores })
    }

    // Crews: an assigned order starts when it falls due, and finishing it restores the machine.
    for (const o of ds.workOrders) {
      if (S.handled.includes(o.id)) continue
      const m = ds.machines.find((x) => x.id === o.machine)!, u = S.units[m.id]!, mine = u.service?.order === o.id
      if (o.status === 'cancelled') { if (mine) u.service = null; S.handled.push(o.id) }
      else if (o.status === 'done') { if (!mine) u.service = { order: o.id, left: 0, event: null, hours: 2 }; else u.service!.left = 0 }
      else if (!u.service && !u.stop && (o.status === 'in_progress' || (o.assignee && o.dueAt && o.dueAt <= ds.meta.clock))) {
        const due = o.status === 'in_progress' && o.dueAt ? Math.round((Date.parse(`${o.dueAt}:00Z`) - Date.parse(`${ds.meta.clock}:00Z`)) / 36e5) : 0
        u.service = { order: o.id, left: due > 0 && due <= 12 ? due : o.type === 'inspection' ? 2 : 3, event: null, hours: 0 }
        if (o.status === 'open') r.orders.push({ id: o.id, status: 'in_progress' })
      }
    }
    for (const m of ds.machines) {
      const u = S.units[m.id]!, v = u.service
      if (!v) continue
      if (v.left > 0) {
        v.left--; v.hours++
        r.underMaintenance.push(m.id)
        if (open) { v.event ??= event(m, m.line, 1, 0, 'planned_maintenance', 'Planned service'); v.event.minutes += 60; lost[m.id]!.planned_maintenance = 60; log(v.event) } else v.event = null
      }
      if (v.left <= 0) {
        const o = ds.workOrders.find((x) => x.id === v.order)!, found = u.d > 0.12 && u.mode ? `${ds.failureModes[u.mode]!.label} found early and repaired` : null, leak = u.leak > 0 ? 'air leaks located and sealed' : null
        const text = [found, leak].filter(Boolean).join('; ') || 'Routine service, no fault found'
        record(m, found || leak ? 'condition_based' : 'preventive', text.charAt(0).toUpperCase() + text.slice(1), Math.max(v.hours, 1) * 60, found ? ds.failureModes[u.mode!]!.typicalRepairCost * 0.32 : leak ? 4800 : 2600, true, o.assignee)
        this.renew(u); u.leak = 0; u.service = null
        S.handled.push(o.id)
        if (o.status !== 'done') r.orders.push({ id: o.id, status: 'done' })
        r.underMaintenance = r.underMaintenance.filter((x) => x !== m.id)
      }
    }

    // Stops. At most one new stop per machine and hour; long ones carry over until the plant closes.
    const run = (e: Downtime & { left: number }, ids: string[], from: number) => { const n = Math.min(e.left, 60 - from); e.minutes += n; e.left -= n; for (const id of ids) lost[id]![e.category] += n; log(e); return e.left > 0 && openNext }
    if (open) for (const l of ds.lines) {
      const all = ds.machines.filter((m) => m.line === l.id), makers = all.filter((m) => m.cycle), ids = makers.map((m) => m.id)
      let hold = S.lineStop[l.id]!
      if (!hold && ids.every((id) => used(id) === 0 && !S.units[id]!.stop)) {
        const slow = l.id === 'L2' && !measure('changeover-L2') ? 1.45 : 1, short = l.id === 'L3' && !measure('material-L3') ? 0.3 : measure(`material-${l.id}`) ? 0.03 : 0.085, x = this.rand(), o = Math.floor(this.rand() * 45)
        if (x < CHANGEOVER[l.id]! / 8) hold = { ...event(null, l.id, ids.length, o, 'changeover', 'Product changeover'), left: Math.max(8, Math.round(this.norm(32, 7) * slow)) }
        else if (x > 1 - short / 8) hold = { ...event(null, l.id, ids.length, o, 'material_shortage', this.pick(MATERIAL)), left: this.logn(44, 0.5, 12, 150) }
      }
      if (hold) S.lineStop[l.id] = run(hold, ids, Math.max(0, hold.startMin - start)) ? hold : null
      for (const m of all) {
        const u = S.units[m.id]!
        if (lost[m.id]!.planned_maintenance) continue
        // Wear only grows while the machine is working.
        if (u.progress > 0 || (u.wait -= 1) <= 0) { if (u.progress <= 0) { u.mode = u.modes[Math.floor(this.rand() * u.modes.length)]!; u.length = this.logn(330, 0.45, 120, 900) } if (!u.stop) u.progress += 1 / u.length; u.d = Math.min(1, u.progress) ** 1.8 }
        if (!u.stop && used(m.id) === 0) {
          const o = Math.floor(this.rand() * 45), x = this.rand(), make = (minutes: number, c: Category, cause: string, mode: string | null = null) => { u.stop = { ...event(m, m.line, 1, o, c, cause, mode), left: minutes } }
          if (u.progress >= 1) make(this.logn(215, 0.4, 90, 460), 'breakdown', ds.failureModes[u.mode!]!.label, u.mode)
          else if (x < 1 / 5200) make(this.logn(215, 0.4, 90, 460), 'breakdown', ds.failureModes.electrical!.label, 'electrical')
          else if (x < 1 / 5200 + 1 / 48) make(this.logn(34, 0.62, 6, 160), 'breakdown', this.pick(SUDDEN))
          else if (m.cycle && !guarded.has(m.id) && x > 1 - (shift === 2 ? 0.34 : 0.22) / 8) make(this.logn(19, 0.5, 5, 70), 'operator', this.pick(OPERATOR))
        }
        const stop = u.stop
        if (stop && used(m.id) < 60) {
          const more = run(stop, [m.id], Math.max(used(m.id), stop.startMin - start))
          if (!more) {
            if (stop.category === 'breakdown' && stop.mode) { record(m, 'corrective', `${stop.cause}: component failed in service`, stop.minutes, ds.failureModes[stop.mode]!.typicalRepairCost * (0.8 + this.rand() * 0.55), stop.mode !== 'electrical'); if (stop.mode !== 'electrical') this.renew(u) }
            else if (stop.category === 'breakdown' && stop.minutes > 30) record(m, 'corrective', stop.cause, stop.minutes, 400 + this.rand() * 3800, false)
            u.stop = null
          }
        }
      }
    }

    // Output: the slowest station so far this shift limits the line, as buffers even out short stops.
    if (open) for (const l of ds.lines) {
      const all = ds.machines.filter((m) => m.line === l.id), makers = all.filter((m) => m.cycle), slowest = Math.max(...makers.map((m) => m.cycle!)), done = (S.made[l.id] ??= [0, 0]), cap: number[] = []
      for (const m of all) {
        const row = (S.shift[m.id] ??= [day, shift, ds.machines.indexOf(m), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), u = S.units[m.id]!
        row[3]! += 60
        CATS.forEach((c, i) => { row[4 + i]! += lost[m.id]![c] })
        row[10]! += 60 - used(m.id)
        if (m.cycle) { row[14]! += ((60 - used(m.id)) * 60 / m.cycle) * Math.min(0.995, this.norm(0.935, 0.02) - 0.09 * u.d - (shift === 2 ? 0.02 : 0) + (guarded.has(m.id) ? 0.03 : 0)); cap.push(row[14]!) }
      }
      let units = Math.max(0, Math.floor(Math.min(...cap)) - done[0])
      done[0] += units
      for (const m of makers) {
        const row = S.shift[m.id]!, u = S.units[m.id]!, rejects = this.count(units, 0.0048 + 0.024 * u.d + (shift === 2 ? 0.0015 : 0)), scrap = this.count(rejects, 0.62)
        row[11]! += units; row[12]! += rejects; row[13]! += scrap; units -= scrap
        const types = ds.defectTypes[m.kind]!
        for (let i = 0; i < rejects; i++) { const t = this.pick(types), e = r.defects.find((x) => x[2] === row[2] && x[3] === t); if (e) e[4]++; else r.defects.push([day, shift, row[2]!, t, 1]) }
      }
      done[1] += units
      for (const m of all) r.production.push(S.shift[m.id]!.slice(0, 14))
      r.targets.push([day, shift, l.id, Math.round((Math.trunc(480 * 60 / slowest * 0.8) * ((hour % 8) + 1)) / 8), done[0], done[1]])
    }
    if (!openNext) for (const l of ds.lines) S.lineStop[l.id] = null

    for (const m of ds.machines) {
      const u = S.units[m.id]!, b = m.baseline, f = open ? (60 - used(m.id)) / 60 : 0, eff = u.mode ? ds.failureModes[u.mode]!.effect : { vib: 0, temp: 0, pres: 0, cur: 0 }
      if (hour % 8 === 0) u.load = this.norm(1, 0.022)
      u.drift = u.drift * 0.98 + this.norm(0, 0.05)
      const aim = open && f > 0.3 ? b.temp! + eff.temp * u.d + u.drift + (u.load - 1) * 40 + this.norm(0, 0.8) : 21.5
      u.temp = Math.abs(aim - u.temp) < 2.5 && f > 0.3 ? aim : u.temp + (aim - u.temp) * (aim > u.temp ? 0.75 : 0.28)
      const closedShare = standby.has(m.id) ? Math.min(u.closedShare, 0.16) : u.closedShare
      r.readings[m.id] = {
        vib: b.vib! * (1 + eff.vib * u.d) * u.load * this.norm(1, 0.055) * f + 0.12 * (1 - f), temp: u.temp,
        pres: b.pres === null ? null : open ? b.pres * (1 + eff.pres * u.d) * this.norm(1, 0.01) : b.pres * 0.35 * this.norm(1, 0.01), cur: b.cur! * ((1 + eff.cur * u.d) * u.load * this.norm(1, 0.012) * f + 0.08 * (1 - f)),
        kw: m.ratedKw * ((1 + 0.1 * u.d + 0.16 * u.leak) * u.load * f + (open ? u.stoppedShare : closedShare * (1 + 0.55 * u.leak)) * (1 - f)) * this.norm(1, 0.018),
      }
    }
    return r
  }
}
const next = (rows: { id: string }[]) => Math.max(...rows.map((x) => Number(x.id.slice(2)))) + 1
