import type { Index } from './analytics'
import { toIso } from './format'
import type { Machine } from './types'

export type HealthState = 'healthy' | 'warning' | 'critical' | 'maintenance'
export const HEALTH_LABEL: Record<HealthState, string> = { healthy: 'Healthy', warning: 'Warning', critical: 'Critical', maintenance: 'Under maintenance' }
export const RISK_WARNING = 0.25
export const RISK_CRITICAL = 0.6
/** Past this point the remaining-life model only knows "no fault visible yet". */
export const RUL_DISPLAY_LIMIT = 400

/** Critical: risk at or above 60%, or health under 40. Warning: risk at or above 25%, or health under 70. */
export const healthState = (risk: number, health: number, underMaintenance: boolean): HealthState =>
  underMaintenance ? 'maintenance' : risk >= RISK_CRITICAL || health < 40 ? 'critical' : risk >= RISK_WARNING || health < 70 ? 'warning' : 'healthy'

export type MachineHealth = {
  machine: Machine; state: HealthState; status: 'Running' | 'Stopped' | 'In maintenance' | 'Idle'; health: number; risk: number; rul: number; rulLow: number; rulHigh: number; capped: boolean
  lastMaintenance: string | null; next: { at: string | null; label: string; reason: string }; since: number; mode: { key: string; label: string; action: string; match: number } | null
}

const isOpen = (dow: number, shift: number) => (dow === 6 ? shift === 0 : dow !== 0)
/** Turns operating hours from the demo clock into a calendar time, following the shift calendar. */
export function addOperatingHours(ix: Index, hours: number): string {
  const t = new Date(ix.start.getTime() + ix.ds.meta.hours * 36e5)
  let left = Math.max(0, Math.round(hours))
  while (left > 0) {
    const shifted = new Date(t.getTime() - 6 * 36e5) // the production day starts at 06:00
    if (isOpen(shifted.getUTCDay(), Math.floor(shifted.getUTCHours() / 8))) left--
    t.setTime(t.getTime() + 36e5)
  }
  return toIso(t)
}

export function machineHealth(ix: Index, m: Machine): MachineHealth {
  const { ds } = ix, p = ds.predictions[m.id]!
  const last = <T,>(a: T[]) => a[a.length - 1]!
  const risk = last(p.prob), health = last(p.health), rul = last(p.rul)
  const state = healthState(risk, health, m.underMaintenance)
  const serviced = ds.maintenance.filter((r) => r.machine === m.id)
  const end = ds.meta.hours * 60
  const open = ds.meta.scheduled[Math.floor((ds.meta.hours - 1) / 24)]![Math.floor(((ds.meta.hours - 1) % 24) / 8)] === 1
  const stopped = ds.downtime.slice(-250).some((e) => (e.machine === m.id || (e.scope === 'line' && e.line === m.line && m.cycle)) && e.startMin + e.minutes >= end)
  const dueIn = ds.meta.serviceIntervalHours - p.operatingHoursSinceService
  const next = m.underMaintenance ? { at: null, label: 'In progress', reason: 'Planned service under way' }
    : risk >= RISK_CRITICAL ? { at: toIso(new Date(ix.start.getTime() + end * 6e4 + 864e5)), label: 'Within 24 h', reason: 'Failure risk at or above 60%' }
      : risk >= RISK_WARNING ? { at: addOperatingHours(ix, Math.min(p.rulLow, Math.max(dueIn, 24))), label: '', reason: 'Before the low end of the remaining-life estimate' }
        : dueIn <= 0 ? { at: addOperatingHours(ix, 24), label: 'Overdue', reason: `${-dueIn} operating hours past the service interval` }
          : { at: addOperatingHours(ix, dueIn), label: '', reason: `Service interval of ${ds.meta.serviceIntervalHours} operating hours` }
  const mode = p.mode ? { key: p.mode.key, match: p.mode.match, label: ds.failureModes[p.mode.key]!.label, action: ds.failureModes[p.mode.key]!.action } : null
  return {
    machine: m, state, status: m.underMaintenance ? 'In maintenance' : !open ? 'Idle' : stopped ? 'Stopped' : 'Running', health, risk, rul, rulLow: p.rulLow, rulHigh: p.rulHigh,
    capped: rul >= RUL_DISPLAY_LIMIT, lastMaintenance: serviced.length ? last(serviced).at : null, next, since: p.operatingHoursSinceService, mode,
  }
}
