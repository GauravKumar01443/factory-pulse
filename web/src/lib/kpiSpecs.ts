import type { Kpis, Point } from './analytics'
import { hours, kwh, num, pct, sek, signed } from './format'
import type { Role } from './types'

export type KpiId = 'oee' | 'output' | 'availability' | 'unplanned' | 'energy' | 'energyCost' | 'maintenance' | 'efficiency' | 'defects' | 'carbon'
export type KpiSpec = { id: KpiId; label: string; unit: string; definition: string; good: 'up' | 'down'; hash: string; get: (k: Kpis | Point) => number | null; show: (v: number | null) => string; note?: (k: Kpis) => string; change: 'points' | 'ratio' }
const p = (v: number | null) => pct(v)
export const KPIS: KpiSpec[] = [
  { id: 'oee', label: 'OEE', unit: '%', definition: 'Availability × performance × quality. The share of planned production time spent making good units at the ideal speed, weighted by machine time.', good: 'up', hash: 'production', get: (k) => k.oee, show: p, change: 'points' },
  { id: 'output', label: 'Production output', unit: 'good units', definition: 'Good units that left the last station of each line. Units in progress are not counted.', good: 'up', hash: 'production', get: (k) => k.output, show: (v) => num(v), note: (k) => `${pct(k.attainment)} of target`, change: 'ratio' },
  { id: 'availability', label: 'Equipment availability', unit: '%', definition: 'Run time ÷ planned production time. Planned production time is scheduled time minus planned maintenance. Changeovers and all unplanned stops reduce it.', good: 'up', hash: 'downtime', get: (k) => k.availability, show: p, change: 'points' },
  { id: 'unplanned', label: 'Unplanned downtime', unit: 'machine hours', definition: 'Hours lost to breakdowns, material shortages, operator-related stops and maintenance delays, summed over machines. Planned downtime is planned maintenance plus changeovers.', good: 'down', hash: 'downtime', get: (k) => k.unplannedMinutes, show: (v) => hours(v, 0), note: (k) => `${hours(k.plannedMinutes, 0)} planned`, change: 'ratio' },
  { id: 'energy', label: 'Energy consumption', unit: 'kWh', definition: 'Metered electricity of all machines in scope, including the hours when the plant is closed.', good: 'down', hash: 'energy', get: (k) => k.energyKwh, show: kwh, note: (k) => `${num(k.kwhPerUnit, 2)} kWh per unit`, change: 'ratio' },
  { id: 'energyCost', label: 'Energy cost', unit: 'SEK', definition: 'Energy consumption × the electricity price under Reports, Financial impact. The monthly demand charge is shown separately.', good: 'down', hash: 'energy', get: (k) => k.energyCostSek, show: sek, change: 'ratio' },
  { id: 'maintenance', label: 'Maintenance expenditure', unit: 'SEK', definition: 'Labour hours × labour rate, plus parts, for all maintenance started in the period.', good: 'down', hash: 'maintenance', get: (k) => k.maintenanceCostSek, show: sek, change: 'ratio' },
  { id: 'efficiency', label: 'Production efficiency', unit: '%', definition: 'The performance part of OEE: ideal cycle time × units made ÷ run time. Speed losses and waiting for the bottleneck reduce it.', good: 'up', hash: 'production', get: (k) => k.performance, show: p, change: 'points' },
  { id: 'defects', label: 'Defect rate', unit: '%', definition: 'Units rejected at any station ÷ units started. Some are reworked; the scrap rate counts only units thrown away.', good: 'down', hash: 'production', get: (k) => k.defectRate, show: (v) => pct(v, 2), note: (k) => `${pct(k.scrapRate, 2)} scrapped`, change: 'points' },
  { id: 'carbon', label: 'Carbon emissions', unit: 'tonnes CO2e', definition: 'Energy consumption × the grid emission factor under Reports, Financial impact. Covers purchased electricity only.', good: 'down', hash: 'energy', get: (k) => k.co2Kg, show: (v) => (v === null ? '–' : `${num(v / 1000, v < 100 ? 3 : 1)} t`), change: 'ratio' },
]
export const change = (s: KpiSpec, now: Kpis, was: Kpis | null) => {
  const a = s.get(now), b = was && s.get(was)
  if (a === null || b == null || (s.change === 'ratio' && !b)) return { value: null, text: '' }
  const value = s.change === 'points' ? a - b : a / b - 1
  return { value, text: s.change === 'points' ? signed(value, (x) => `${num(x * 100, s.id === 'defects' ? 2 : 1)} pts`) : signed(value, (x) => pct(x)) }
}

export type Block = 'floor' | 'insights' | 'oee' | 'output' | 'energy' | 'downtime' | 'health' | 'alerts' | 'money'
/** What each role sees first. Everyone can reach everything; only the order and emphasis differ. */
export const ROLE_VIEW: Record<Role, { kpis: KpiId[]; blocks: Block[] }> = {
  plant_manager: { kpis: ['oee', 'output', 'availability', 'unplanned', 'defects', 'efficiency', 'energy', 'energyCost', 'maintenance', 'carbon'], blocks: ['floor', 'insights', 'oee', 'output', 'downtime', 'energy', 'health', 'alerts'] },
  production_manager: { kpis: ['output', 'oee', 'efficiency', 'defects', 'unplanned', 'availability', 'energy', 'energyCost', 'maintenance', 'carbon'], blocks: ['floor', 'insights', 'output', 'oee', 'downtime', 'alerts', 'health', 'energy'] },
  maintenance_engineer: { kpis: ['availability', 'unplanned', 'maintenance', 'oee', 'output', 'efficiency', 'defects', 'energy', 'energyCost', 'carbon'], blocks: ['floor', 'health', 'alerts', 'downtime', 'insights', 'oee', 'output', 'energy'] },
  energy_manager: { kpis: ['energy', 'energyCost', 'carbon', 'output', 'oee', 'availability', 'efficiency', 'unplanned', 'maintenance', 'defects'], blocks: ['energy', 'insights', 'floor', 'output', 'alerts', 'oee', 'downtime', 'health'] },
  analyst: { kpis: ['oee', 'availability', 'efficiency', 'defects', 'output', 'unplanned', 'energy', 'energyCost', 'maintenance', 'carbon'], blocks: ['oee', 'output', 'downtime', 'energy', 'floor', 'insights', 'health', 'alerts'] },
  manufacturing_director: { kpis: ['oee', 'output', 'energyCost', 'maintenance', 'unplanned', 'defects', 'availability', 'efficiency', 'energy', 'carbon'], blocks: ['money', 'insights', 'oee', 'output', 'floor', 'downtime', 'energy', 'alerts', 'health'] },
  executive: { kpis: ['output', 'oee', 'energyCost', 'maintenance', 'carbon', 'unplanned', 'defects', 'availability', 'efficiency', 'energy'], blocks: ['money', 'insights', 'output', 'oee', 'floor', 'energy', 'downtime', 'alerts', 'health'] },
}
