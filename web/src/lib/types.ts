export type SensorKind = 'vib' | 'temp' | 'pres' | 'cur'
export type Category = 'planned_maintenance' | 'changeover' | 'breakdown' | 'material_shortage' | 'operator' | 'maintenance_delay'
export type Severity = 'critical' | 'warning' | 'info'
export type AlertStatus = 'open' | 'acknowledged' | 'resolved'
export type OrderStatus = 'open' | 'in_progress' | 'done' | 'cancelled'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export type OrderType = 'corrective' | 'preventive' | 'condition_based' | 'inspection'

export type Factory = { id: string; name: string; short: string; city: string; country: string }
export type Line = { id: string; factory: string; name: string; product: string; targetOee: number; marginSek: number; priceSek: number }
export type PerSensor = Record<SensorKind, number | null>
export type Machine = {
  id: string; name: string; kind: string; line: string
  /** Ideal seconds per unit. null for support equipment that makes no units. */
  cycle: number | null
  installed: number; x: number; y: number; ratedKw: number; baseline: PerSensor; limits: PerSensor; underMaintenance: boolean
}
export type Downtime = {
  id: string; machine: string | null; line: string; scope: 'line' | 'machine'; machines: number
  startMin: number; minutes: number; category: Category; cause: string; mode: string | null; at: string
}
export type MaintenanceRecord = {
  id: string; machine: string; startMin: number; type: 'preventive' | 'corrective' | 'condition_based'
  finding: string; minutes: number; labourHours: number; partsCost: number; technician: string; at: string
}
export type Prediction = {
  prob: number[]; health: number[]; rul: number[]; rulLow: number; rulHigh: number
  features: number[]; contributions: number[]; mode: { key: string; match: number } | null; operatingHoursSinceService: number
}
export type Alert = {
  id: string; at: string; type: 'equipment' | 'energy' | 'production' | 'maintenance' | 'downtime'; severity: Severity
  title: string; detail: string; factory: string; line: string | null; machine: string | null; rule: string
  status: AlertStatus; assignee: string | null; acknowledgedAt: string | null; resolvedAt: string | null
}
export type WorkOrder = {
  id: string; machine: string; title: string; type: OrderType; priority: Priority; status: OrderStatus; assignee: string | null
  createdAt: string; dueAt: string | null; completedAt: string | null
  source: 'manual' | 'alert' | 'recommendation' | 'schedule' | 'stop'; alertId: string | null; notes: string
}
export type AssumptionKey =
  | 'energyPriceSekPerKwh' | 'peakChargeSekPerKwMonth' | 'gridKgCo2ePerKwh' | 'labourSekPerHour' | 'operatorsPerLine'
  | 'passThrough' | 'preventableShare' | 'programmeCostSekPerYear' | 'operatingWeeksPerYear'
export type AssumptionSpec = { label: string; unit: string; value: number; default: number; min: number; max: number; step: number; note: string }
export type Assumptions = Record<AssumptionKey, number>
export type User = { id: string; name: string; role: Role }
export type Role = 'executive' | 'manufacturing_director' | 'plant_manager' | 'production_manager' | 'maintenance_engineer' | 'energy_manager' | 'analyst'
export type Permission = 'alerts:manage' | 'workorders:manage' | 'recommendations:decide' | 'assumptions:edit' | 'reports:export'
export type ModelCard = {
  version: string; type: string; horizonHours: number; trainedOn: string; testedOn: string; baseRate: number; rocAuc: number
  averagePrecision: number; precisionAt50: number; recallAt50: number; brier: number; boosterRocAuc: number; boosterAveragePrecision: number
  rulMaeWhenFlagged: number; rulCapHours: number; intercept: number
  calibration: { predicted: number; observed: number; n: number }[]
  params: { mean: number[]; scale: number[]; coef: number[]; intercept: number; rulCoef: number[]; rulIntercept: number; rulBand: [number, number]; rulCap: number }
  features: { key: string; label: string; unit: string; coefficient: number; mean: number; scale: number }[]
}
/** An accepted or dismissed recommendation. `targets` are the machines or line it acts on. */
export type Decision = { status: 'accepted' | 'dismissed'; title: string; at: string; targets: string[] }
export type Dataset = {
  meta: {
    /** `days` counts finished production days; `hours` includes the day in progress. */
    demo: boolean; seed: number; start: string; clock: string; days: number; hours: number
    shifts: { id: number; name: string; start: string; end: string }[]
    scheduled: number[][]; scale: Record<SensorKind | 'kw', number>; serviceIntervalHours: number; healthWeights: Record<SensorKind, number>
  }
  factories: Factory[]; lines: Line[]; machines: Machine[]
  sensors: { id: string; machine: string; kind: SensorKind | 'kw'; name: string; unit: string }[]
  telemetry: Record<string, Record<SensorKind, number[] | null> & { kw: number[] }>
  production: { columns: string[]; rows: number[][] }
  targets: { columns: string[]; rows: [number, number, string, number, number, number][] }
  defects: { columns: string[]; rows: [number, number, number, string, number][] }
  downtime: Downtime[]; maintenance: MaintenanceRecord[]
  failureModes: Record<string, { label: string; action: string; typicalRepairCost: number; effect: Record<SensorKind, number>; signature: number[] }>
  defectTypes: Record<string, [string, number][]>
  plantState: Record<string, { d: number; progress: number; length: number; mode: string | null; modes: string[]; closedShare: number; stoppedShare: number; leak: number }>
  decisions: Record<string, Decision>
  predictions: Record<string, Prediction>; modelCard: ModelCard
  alerts: Alert[]; workOrders: WorkOrder[]; users: User[]; technicians: string[]
  assumptions: Record<AssumptionKey, AssumptionSpec>
}

/** What the filters select. Days count from the dataset start and are inclusive. */
export type Scope = { factory: string; line: string | null; machine: string | null; shift: number | null; from: number; to: number }
