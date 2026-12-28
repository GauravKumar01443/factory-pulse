import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import rbac from '@shared/permissions.json'
import { buildIndex, type Index } from './lib/analytics'
import { API, clearDemo, loadPrefs, mergeLive, remote, saveDemo, savePrefs, type NewOrder, type OrderChange, type Session } from './lib/api'
import { ingestHour } from './lib/pipeline'
import { Plant, type PlantState } from './lib/plant'
import type { Alert, AlertStatus, Assumptions, AssumptionKey, Dataset, Decision, Permission, Role, Scope, User, WorkOrder } from './lib/types'

export const ROLES = rbac.roles as Record<Role, { label: string; focus: string; grants: Permission[] }>
export const PERMISSIONS = rbac.permissions as Record<Permission, string>
export const PACES = [{ s: 10, label: 'Slow' }, { s: 4, label: 'Normal' }, { s: 1, label: 'Fast' }]
type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'alert' }
type Suggestion = { key: string; title: string; targets: string[]; evidence: { label: string; value: string }[] }

type Store = {
  ix: Index; ds: Dataset; scope: Scope; setScope: (p: Partial<Scope>) => void
  a: Assumptions; setAssumptions: (p: Partial<Assumptions>) => Promise<void>
  user: User; setRole: (r: Role) => void; can: (p: Permission) => boolean; signOut: (() => void) | null
  alerts: Alert[]; changeAlert: (id: string, c: { status?: AlertStatus; assignee?: string }) => Promise<void>
  orders: WorkOrder[]; createOrder: (o: NewOrder) => Promise<WorkOrder | null>; changeOrder: (id: string, c: OrderChange) => Promise<void>
  decide: (r: Suggestion, status: Decision['status'] | null) => Promise<void>
  /** Plant time. In the demo it can be paused and paced; with a server it follows the incoming data. */
  live: { on: boolean; pace: number; setOn: (v: boolean) => void; setPace: (s: number) => void; restart: () => Promise<void> }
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

export function StoreProvider({ first, plantState, session, onSignOut, children }: { first: Dataset; plantState: PlantState | undefined; session: Session | null; onSignOut: (() => void) | null; children: ReactNode }) {
  const [ds, setDs] = useState(first)
  const site = useRef(first.factories[0]!.id), now = useRef(first), plant = useRef<Plant | null>(null)
  plant.current ??= API ? null : new Plant(first, plantState)
  const [scope, setScopeState] = useState<Scope>({ factory: ds.factories[0]!.id, line: null, machine: null, shift: null, from: Math.max(0, ds.meta.days - 30), to: ds.meta.days - 1 })
  const [role, setRoleState] = useState<Role>(session?.user.role ?? loadPrefs().role ?? 'plant_manager')
  const [toasts, setToasts] = useState<Toast[]>([]), [route, setRoute] = useState(readRoute), [draft, startOrder] = useState<Partial<NewOrder> | null>(null)
  const [theme, setThemeState] = useState<Store['theme']>(loadPrefs().theme ?? 'system')
  const [on, setOn] = useState(!API), [pace, setPaceState] = useState(loadPrefs().pace ?? 4), saveAt = useRef(0), heard = useRef(0)
  const ix = useMemo(() => buildIndex(ds), [ds])
  const a = useMemo(() => Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions, [ds.assumptions])
  const user: User = session?.user ?? ds.users.find((u) => u.role === role)!

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'ok' ? 4000 : 7000)
  }, [])

  /** Every change to the data goes through here: user actions, demo hours and server updates. */
  const commit = useCallback((next: Dataset, save = true) => {
    const old = now.current
    now.current = next
    setDs(next)
    if (next.meta.days !== old.meta.days) setScopeState((s) => { const by = next.meta.days - old.meta.days; return s.to >= old.meta.days - 1 ? { ...s, from: s.from + by, to: s.to + by } : s }) // ranges that end now keep ending now
    if (next.meta.hours !== old.meta.hours) {
      const known = new Set(old.alerts.map((x) => x.id)), crit = next.alerts.find((x) => !known.has(x.id) && x.severity === 'critical' && x.factory === site.current)
      if (crit) toast(crit.title, 'alert')
    }
    if (!API && (save || Date.now() - saveAt.current > 6000)) { saveAt.current = Date.now(); void saveDemo(next, plant.current!.s) }
  }, [toast])

  useEffect(() => { // demo plant: one hour per beat, only while someone is looking
    if (API || !on) return
    const t = setInterval(() => {
      if (document.hidden) return
      const d = now.current
      commit(ingestHour(d, plant.current!.step(d)), false)
      if (now.current.meta.hours >= 24 * 240) { setOn(false); toast('The demo stops after five months. Restart it from the clock menu.') }
    }, pace * 1000)
    return () => clearInterval(t)
  }, [on, pace, commit, toast])
  useEffect(() => { // server: ask for changes
    if (!API) return
    let stop = false, timer = 0
    const poll = async () => {
      try {
        const u = await remote.live(now.current.meta.hours, (now.current.meta as { rev?: number }).rev ?? 0)
        if (stop) return
        if (u.changed) { if (u.meta.hours !== now.current.meta.hours) heard.current = Date.now(); commit(mergeLive(now.current, u)) }
        setOn(Date.now() - heard.current < 90000)
      } catch (e) {
        if (stop) return
        setOn(false)
        if ((e as { status?: number }).status === 401) return onSignOut?.()
      }
      timer = window.setTimeout(() => void poll(), document.hidden ? 15000 : 2500)
    }
    void poll()
    return () => { stop = true; clearTimeout(timer) }
  }, [commit, onSignOut])
  useEffect(() => {
    const move = () => { setRoute(readRoute()); document.querySelector('main')?.scrollTo(0, 0) }, leave = () => { if (document.hidden && plant.current) void saveDemo(now.current, plant.current.s) }
    addEventListener('hashchange', move); document.addEventListener('visibilitychange', leave)
    return () => { removeEventListener('hashchange', move); document.removeEventListener('visibilitychange', leave) }
  }, [])
  useEffect(() => {
    if (theme !== 'system') document.documentElement.dataset.theme = theme
    else if (loadPrefs().theme === 'system') delete document.documentElement.dataset.theme
  }, [theme])

  useEffect(() => { site.current = scope.factory }, [scope.factory])

  const go = useCallback((hash: string) => { if (location.hash.slice(1) === hash) setRoute(hash); else location.hash = hash }, [])
  const setScope = useCallback((p: Partial<Scope>) => setScopeState((s) => {
    const n = { ...s, ...p }
    if (p.factory && p.factory !== s.factory) { n.line = null; n.machine = null }
    if ('line' in p && p.line !== s.line && !('machine' in p)) n.machine = null
    if (p.machine) n.line = now.current.machines.find((m) => m.id === p.machine)!.line
    return n
  }), [])
  const attempt = async <T,>(work: () => Promise<T>): Promise<T | null> => {
    try { return await work() } catch (e) {
      if ((e as { status?: number }).status === 401) onSignOut?.()
      toast((e as Error).message, 'error')
      return null
    }
  }
  const alertRow = (id: string, next: Alert) => ({ ...now.current, alerts: now.current.alerts.map((x) => (x.id === id ? next : x)) })

  const store: Store = {
    ix, ds, scope, setScope, a, user, route, go, toasts, toast, alerts: ds.alerts, orders: ds.workOrders, draft, startOrder, theme, signOut: onSignOut,
    setTheme: (t) => { setThemeState(t); savePrefs({ theme: t }) },
    can: (p) => ROLES[user.role].grants.includes(p),
    setRole: (r) => { setRoleState(r); savePrefs({ role: r }) },
    live: { on, pace, setOn, setPace: (s) => { setPaceState(s); savePrefs({ pace: s }) }, restart: async () => { setOn(false); await clearDemo(); location.reload() } },
    setAssumptions: async (p) => {
      if (API && (await attempt(() => remote.assumptions(p))) === null) return
      const next = { ...now.current.assumptions }
      for (const [k, v] of Object.entries(p) as [AssumptionKey, number][]) next[k] = { ...next[k], value: v }
      commit({ ...now.current, assumptions: next })
    },
    changeAlert: async (id, c) => {
      const old = now.current.alerts.find((x) => x.id === id)!, clock = now.current.meta.clock
      const next: Alert | null = API ? await attempt(() => remote.alert(id, c)) : {
        ...old, ...(c.assignee !== undefined ? { assignee: c.assignee || null } : {}),
        ...(c.status ? { status: c.status, acknowledgedAt: c.status === 'open' ? null : old.acknowledgedAt ?? clock, resolvedAt: c.status === 'resolved' ? clock : null, ...(c.status !== 'open' && !old.assignee && !c.assignee ? { assignee: user.name } : {}) } : {}),
      }
      if (!next) return
      commit(alertRow(id, next))
      toast(c.status ? `${id} ${c.status === 'open' ? 'reopened' : c.status}` : c.assignee ? `${id} assigned to ${c.assignee}` : `${id} unassigned`)
    },
    createOrder: async (o) => {
      const d = now.current, n = Math.max(...d.workOrders.map((x) => Number(x.id.slice(3)))) + 1
      const made: WorkOrder | null = API ? await attempt(() => remote.createOrder(o)) : { ...o, id: `WO-${n}`, status: 'open', createdAt: d.meta.clock, completedAt: null }
      if (!made) return null
      const alert = o.alertId ? now.current.alerts.find((x) => x.id === o.alertId) : null
      const base = alert?.status === 'open' ? alertRow(alert.id, { ...alert, status: 'acknowledged', acknowledgedAt: d.meta.clock, assignee: alert.assignee ?? o.assignee ?? user.name }) : now.current
      commit({ ...base, workOrders: [...base.workOrders.filter((x) => x.id !== made.id), made] })
      toast(`${made.id} created for ${made.machine}`)
      return made
    },
    changeOrder: async (id, c) => {
      const old = now.current.workOrders.find((x) => x.id === id)!
      const next: WorkOrder | null = API ? await attempt(() => remote.order(id, c)) : { ...old, ...c, assignee: c.assignee !== undefined ? c.assignee || null : old.assignee, completedAt: c.status ? (c.status === 'done' ? now.current.meta.clock : null) : old.completedAt }
      if (!next) return
      commit({ ...now.current, workOrders: now.current.workOrders.map((x) => (x.id === id ? next : x)) })
      toast(c.status === 'done' ? `${id} done. The machine restarts from its healthy baseline.` : `${id} updated`)
    },
    decide: async (r, status) => {
      if (API && (await attempt(() => remote.decide(r.key, { title: r.title, status, targets: r.targets, evidence: r.evidence }))) === null) return
      const { [r.key]: _, ...rest } = now.current.decisions
      commit({ ...now.current, decisions: status ? { ...rest, [r.key]: { status, title: r.title, at: now.current.meta.clock, targets: r.targets } } : rest })
      toast(status === 'accepted' ? 'Accepted. The plant applies it from the next hour.' : status === 'dismissed' ? 'Recommendation dismissed' : 'Decision withdrawn')
    },
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
