import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import rbac from '@shared/permissions.json'
import { API, loadSaved, persist, remote, type NewOrder, type OrderChange, type Session } from './lib/api'
import { buildIndex, type Index } from './lib/analytics'
import type { Alert, AlertStatus, Assumptions, Dataset, Permission, Role, Scope, User, WorkOrder } from './lib/types'

export const ROLES = rbac.roles as Record<Role, { label: string; focus: string; grants: Permission[] }>
export const PERMISSIONS = rbac.permissions as Record<Permission, string>
type Toast = { id: number; text: string; tone: 'ok' | 'error' }
type Decision = 'accepted' | 'dismissed'

type Store = {
  ix: Index; ds: Dataset; scope: Scope; setScope: (p: Partial<Scope>) => void
  a: Assumptions; setAssumptions: (p: Partial<Assumptions>) => Promise<void>
  user: User; setRole: (r: Role) => void; can: (p: Permission) => boolean; signOut: (() => void) | null
  alerts: Alert[]; changeAlert: (id: string, c: { status?: AlertStatus; assignee?: string }) => Promise<void>
  orders: WorkOrder[]; createOrder: (o: NewOrder) => Promise<WorkOrder | null>; changeOrder: (id: string, c: OrderChange) => Promise<void>
  decisions: Record<string, Decision>; decide: (key: string, title: string, d: Decision, evidence: object) => Promise<void>
  toasts: Toast[]; toast: (text: string, tone?: Toast['tone']) => void
  route: string; go: (hash: string) => void
  draft: Partial<NewOrder> | null; startOrder: (d: Partial<NewOrder> | null) => void
  theme: 'light' | 'dark' | 'system'; setTheme: (t: 'light' | 'dark' | 'system') => void
}
const Ctx = createContext<Store | null>(null)
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore needs a StoreProvider')
  return s
}

const readRoute = () => location.hash.slice(1) || 'overview'

export function StoreProvider({ ds, session, decisions: firstDecisions, onSignOut, children }: { ds: Dataset; session: Session | null; decisions: Record<string, Decision>; onSignOut: (() => void) | null; children: ReactNode }) {
  const saved = useRef(session ? {} : loadSaved()).current
  const ix = useMemo(() => buildIndex(ds), [ds])
  const last = ds.meta.days - 1
  const [scope, setScopeState] = useState<Scope>({ factory: ds.factories[0]!.id, line: null, machine: null, shift: null, from: last - 29, to: last })
  const [a, setA] = useState<Assumptions>(() => ({ ...(Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions), ...saved.assumptions }))
  const [role, setRoleState] = useState<Role>(session?.user.role ?? saved.role ?? 'plant_manager')
  const [alerts, setAlerts] = useState<Alert[]>(() => ds.alerts.map((x) => ({ ...x, ...saved.alerts?.[x.id] })))
  const [orders, setOrders] = useState<WorkOrder[]>(() => { const own = new Map((saved.orders ?? []).map((o) => [o.id, o])); return [...ds.workOrders.map((o) => own.get(o.id) ?? o), ...[...own.values()].filter((o) => !ds.workOrders.some((w) => w.id === o.id))] })
  const [decisions, setDecisions] = useState<Record<string, Decision>>(session ? firstDecisions : saved.decisions ?? {})
  const [toasts, setToasts] = useState<Toast[]>([])
  const [route, setRoute] = useState(readRoute)
  const [draft, startOrder] = useState<Partial<NewOrder> | null>(null)
  const [theme, setThemeState] = useState<Store['theme']>(loadSaved().theme ?? 'system')
  const user: User = session?.user ?? ds.users.find((u) => u.role === role)!

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000)
  }, [])
  useEffect(() => {
    const on = () => { setRoute(readRoute()); document.querySelector('main')?.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((hash: string) => { if (location.hash.slice(1) === hash) setRoute(hash); else location.hash = hash }, [])
  const setScope = useCallback((p: Partial<Scope>) => setScopeState((s) => {
    const n = { ...s, ...p }
    if (p.factory && p.factory !== s.factory) { n.line = null; n.machine = null }
    if ('line' in p && p.line !== s.line && !('machine' in p)) n.machine = null
    if (p.machine) n.line = ix.machine.get(p.machine)!.line
    return n
  }), [ix])
  const attempt = async <T,>(work: () => Promise<T>): Promise<T | null> => {
    try { return await work() } catch (e) {
      if ((e as { status?: number }).status === 401) onSignOut?.()
      toast((e as Error).message, 'error')
      return null
    }
  }
  const setTheme = useCallback((t: Store['theme']) => { setThemeState(t); persist({ theme: t }) }, [])
  useEffect(() => {
    if (theme !== 'system') document.documentElement.dataset.theme = theme
    else if (loadSaved().theme === 'system') delete document.documentElement.dataset.theme
  }, [theme])

  const store: Store = {
    ix, ds, scope, setScope, a, user, route, go, toasts, toast, alerts, orders, decisions, draft, startOrder, theme, setTheme, signOut: onSignOut,
    can: (p) => ROLES[user.role].grants.includes(p),
    setRole: (r) => { setRoleState(r); persist({ role: r }) },
    setAssumptions: async (p) => {
      if (API && (await attempt(() => remote.assumptions(p))) === null) return
      setA((x) => ({ ...x, ...p }))
      if (!API) persist({ assumptions: { ...loadSaved().assumptions, ...p } })
    },
    changeAlert: async (id, c) => {
      const old = alerts.find((x) => x.id === id)!, clock = ds.meta.clock
      const next = API ? await attempt(() => remote.alert(id, c)) : {
        ...old, ...(c.assignee !== undefined ? { assignee: c.assignee || null } : {}),
        ...(c.status ? { status: c.status, acknowledgedAt: c.status === 'open' ? null : old.acknowledgedAt ?? clock, resolvedAt: c.status === 'resolved' ? clock : null, ...(c.status !== 'open' && !old.assignee && !c.assignee ? { assignee: user.name } : {}) } : {}),
      }
      if (!next) return
      setAlerts((l) => l.map((x) => (x.id === id ? next : x)))
      if (!API) persist({ alerts: { ...loadSaved().alerts, [id]: next } })
      toast(c.status ? `${id} ${c.status === 'open' ? 'reopened' : c.status}` : c.assignee ? `${id} assigned to ${c.assignee}` : `${id} unassigned`)
    },
    createOrder: async (o) => {
      const n = Math.max(...orders.map((x) => Number(x.id.slice(3)))) + 1
      const made = API ? await attempt(() => remote.createOrder(o)) : ({ ...o, id: `WO-${n}`, status: 'open', createdAt: ds.meta.clock, completedAt: null } satisfies WorkOrder)
      if (!made) return null
      setOrders((l) => [...l, made])
      if (!API) persist({ orders: [...(loadSaved().orders ?? []), made] })
      const alert = o.alertId ? alerts.find((x) => x.id === o.alertId) : null
      if (alert?.status === 'open') {
        const next: Alert = { ...alert, status: 'acknowledged', acknowledgedAt: ds.meta.clock, assignee: alert.assignee ?? o.assignee ?? user.name }
        setAlerts((l) => l.map((x) => (x.id === alert.id ? next : x)))
        if (!API) persist({ alerts: { ...loadSaved().alerts, [alert.id]: next } })
      }
      toast(`${made.id} created for ${made.machine}`)
      return made
    },
    changeOrder: async (id, c) => {
      const old = orders.find((x) => x.id === id)!
      const next = API ? await attempt(() => remote.order(id, c)) : { ...old, ...c, assignee: c.assignee !== undefined ? c.assignee || null : old.assignee, completedAt: c.status ? (c.status === 'done' ? ds.meta.clock : null) : old.completedAt }
      if (!next) return
      setOrders((l) => l.map((x) => (x.id === id ? next : x)))
      if (!API) persist({ orders: [...(loadSaved().orders ?? []).filter((x) => x.id !== id), next] })
      toast(`${id} updated`)
    },
    decide: async (key, title, d, evidence) => {
      if (API && (await attempt(() => remote.decide(key, title, d, evidence))) === null) return
      setDecisions((x) => ({ ...x, [key]: d }))
      if (!API) persist({ decisions: { ...loadSaved().decisions, [key]: d } })
      toast(d === 'accepted' ? 'Recommendation accepted' : 'Recommendation dismissed')
    },
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
