/** Where data comes from and where changes go: the API when configured, otherwise a snapshot plus this browser. */
import type { Alert, AlertStatus, Assumptions, Dataset, OrderStatus, Priority, Role, WorkOrder } from './types'

export const API = import.meta.env.VITE_API_URL?.replace(/\/$/, '')
export type Session = { token: string; user: { id: string; name: string; role: Role } }
export type NewOrder = Pick<WorkOrder, 'machine' | 'title' | 'type' | 'priority' | 'assignee' | 'dueAt' | 'alertId' | 'notes'> & { source: 'manual' | 'alert' | 'recommendation' }
export type OrderChange = { status?: OrderStatus; assignee?: string; priority?: Priority }

let token: string | null = null
export const setToken = (t: string | null) => { token = t }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}/api/v1${path}`, { ...init, headers: { ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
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
  decisions: () => call<Record<string, 'accepted' | 'dismissed'>>('/recommendations/decisions'),
  alert: (id: string, body: { status?: AlertStatus; assignee?: string }) => send<Alert>('PATCH', `/alerts/${id}`, body),
  createOrder: (body: NewOrder) => send<WorkOrder>('POST', '/work-orders', body),
  order: (id: string, body: OrderChange) => send<WorkOrder>('PATCH', `/work-orders/${id}`, body),
  decide: (key: string, title: string, status: 'accepted' | 'dismissed', evidence: object) => send('PUT', `/recommendations/${encodeURIComponent(key)}/decision`, { title, status, evidence }),
  assumptions: (body: Partial<Assumptions>) => send('PUT', '/assumptions', body),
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

const KEY = 'factory-pulse-demo-v1'
export type Saved = { alerts?: Record<string, Partial<Alert>>; orders?: WorkOrder[]; decisions?: Record<string, 'accepted' | 'dismissed'>; assumptions?: Partial<Assumptions>; role?: Role; theme?: 'light' | 'dark' | 'system' }
export const loadSaved = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved } catch { return {} } }
export const persist = (patch: Saved) => { try { localStorage.setItem(KEY, JSON.stringify({ ...loadSaved(), ...patch })) } catch { /* private mode: changes last until the page closes */ } }
export const clearSaved = () => { try { localStorage.removeItem(KEY) } catch { /* nothing was stored */ } }
