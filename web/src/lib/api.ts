/** Server calls, the demo snapshot, and the browser-side store that keeps a demo session between visits. */
import type { PlantState } from './plant'
import type { Alert, AlertStatus, Assumptions, Dataset, Decision, Downtime, MaintenanceRecord, OrderStatus, Priority, Role, WorkOrder } from './types'

export const API = import.meta.env.VITE_API_URL?.replace(/\/$/, '')
export type Session = { token: string; user: { id: string; name: string; role: Role } }
export type NewOrder = Pick<WorkOrder, 'machine' | 'title' | 'type' | 'priority' | 'assignee' | 'dueAt' | 'alertId' | 'notes'> & { source: 'manual' | 'alert' | 'recommendation' }
export type OrderChange = { status?: OrderStatus; assignee?: string; priority?: Priority }
export type LiveUpdate = Pick<Dataset, 'meta' | 'predictions' | 'alerts' | 'workOrders' | 'decisions' | 'assumptions'> & {
  changed: true; telemetry: Dataset['telemetry']; production: number[][]; targets: Dataset['targets']['rows']; defects: Dataset['defects']['rows']; defectsFrom: number
  downtime: Downtime[]; maintenance: MaintenanceRecord[]; underMaintenance: string[]
}
export type AuditRow = { at: string; user: string; action: string; target: string }

let token: string | null = null
export const setToken = (t: string | null) => { token = t }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}/api/v1${path}`, { ...init, headers: { ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { detail?: unknown } | null
    throw Object.assign(new Error(typeof body?.detail === 'string' ? body.detail : `The server answered with an error (${r.status}).`), { status: r.status })
  }
  return r.json() as Promise<T>
}
const send = <T,>(method: string, path: string, body: unknown) => call<T>(path, { method, body: JSON.stringify(body) })

export const remote = {
  login: async (username: string, password: string): Promise<Session> => {
    const r = await call<{ access_token: string; user: Session['user'] }>('/auth/login', { method: 'POST', body: new URLSearchParams({ username, password }) })
    return { token: r.access_token, user: r.user }
  },
  dataset: () => call<Dataset>('/dataset'),
  live: (after: number, rev: number) => call<LiveUpdate | { changed: false }>(`/live?after=${after}&rev=${rev}`),
  audit: () => call<AuditRow[]>('/audit?limit=100'),
  alert: (id: string, body: { status?: AlertStatus; assignee?: string }) => send<Alert>('PATCH', `/alerts/${id}`, body),
  createOrder: (body: NewOrder) => send<WorkOrder>('POST', '/work-orders', body),
  order: (id: string, body: OrderChange) => send<WorkOrder>('PATCH', `/work-orders/${id}`, body),
  decide: (key: string, body: { title: string; status: Decision['status'] | null; targets: string[]; evidence: { label: string; value: string }[] }) => send('PUT', `/recommendations/${encodeURIComponent(key)}/decision`, body),
  assumptions: (body: Partial<Assumptions>) => send('PUT', '/assumptions', body),
}

/** Merges a server update into the dataset and returns a new top-level object. */
export function mergeLive(ds: Dataset, u: LiveUpdate): Dataset {
  const day = u.defectsFrom, byId = <T extends { id: string }>(old: T[], next: T[]) => { const m = new Map(next.map((x) => [x.id, x])); return [...old.map((x) => { const n = m.get(x.id); m.delete(x.id); return n ?? x }), ...m.values()] }
  for (const [id, t] of Object.entries(u.telemetry)) for (const k of ['vib', 'temp', 'pres', 'cur', 'kw'] as const) if (t[k]) ds.telemetry[id]![k]!.push(...t[k])
  return {
    ...ds, meta: u.meta, predictions: u.predictions, alerts: u.alerts, workOrders: u.workOrders, decisions: u.decisions, assumptions: u.assumptions,
    machines: ds.machines.map((m) => ({ ...m, underMaintenance: u.underMaintenance.includes(m.id) })),
    production: { ...ds.production, rows: [...ds.production.rows.filter((r) => r[0]! < day), ...u.production] }, targets: { ...ds.targets, rows: [...ds.targets.rows.filter((r) => r[0] < day), ...u.targets] },
    defects: { ...ds.defects, rows: [...ds.defects.rows.filter((r) => r[0] < day), ...u.defects] }, downtime: byId(ds.downtime, u.downtime), maintenance: byId(ds.maintenance, u.maintenance),
  }
}

export async function snapshot(onProgress: (bytes: number) => void): Promise<Dataset> {
  const r = await fetch('./data/dataset.json')
  if (!r.ok || !r.body) throw new Error('The demo dataset could not be loaded.')
  const reader = r.body.getReader(), parts: BlobPart[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value as BlobPart)
    onProgress((n += value.length))
  }
  return JSON.parse(await new Blob(parts).text()) as Dataset
}

// ---- demo session, kept in this browser ----------------------------------------------------------
export type SavedDemo = { version: number; ds: Dataset; plant: PlantState }
const VERSION = 2
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('factory-pulse', 1); r.onupgradeneeded = () => r.result.createObjectStore('demo'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const tx = async <T,>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await db(); try { return await new Promise<T>((ok, no) => { const r = run(d.transaction('demo', mode).objectStore('demo')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }) } finally { d.close() } }
export const loadDemo = async (): Promise<SavedDemo | null> => { try { const s = (await tx('readonly', (o) => o.get('session'))) as SavedDemo | undefined; return s?.version === VERSION ? s : null } catch { return null } }
export const saveDemo = async (ds: Dataset, plant: PlantState) => { try { await tx('readwrite', (o) => o.put({ version: VERSION, ds, plant } satisfies SavedDemo, 'session')) } catch { /* storage is off: the session lasts until the page closes */ } }
export const clearDemo = async () => { try { await tx('readwrite', (o) => o.delete('session')) } catch { /* nothing was stored */ } }

export type Prefs = { role?: Role; theme?: 'light' | 'dark' | 'system'; pace?: number }
const KEY = 'factory-pulse-prefs'
export const loadPrefs = (): Prefs => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Prefs } catch { return {} } }
export const savePrefs = (p: Prefs) => { try { localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...p })) } catch { /* not remembered */ } }
