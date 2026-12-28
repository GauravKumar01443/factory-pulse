/** Pieces used by several pages: recommendation cards, the work order form and the alert row. */
import { ArrowRight, ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cap, num, pct, sek, stamp } from '../lib/format'
import { measureResults, type Recommendation } from '../lib/recommend'
import type { Alert, OrderType, Priority } from '../lib/types'
import { useStore } from '../store'
import { Button, cx, Delta, Dialog, Empty, Field, Panel, Select, SeverityBadge, Tag } from './kit'

export function RecList({ items, limit }: { items: Recommendation[]; limit?: number }) {
  const { ds, decide, can, startOrder, go, orders } = useStore(), { decisions } = ds
  const [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false)
  const active = items.filter((r) => decisions[r.key]?.status !== 'dismissed'), hidden = items.filter((r) => !active.includes(r))
  const shown = all || !limit ? active : active.slice(0, limit)
  const restore = can('recommendations:decide') && hidden.length > 0 && <Button small kind="plain" className="-ml-2" onClick={() => void (async () => { for (const r of hidden) await decide(r, null) })()}>Bring back {hidden.length} dismissed</Button>
  if (!active.length) return <Empty title="No recommendations for this selection">{hidden.length ? restore : 'Widen the date range or clear the filters.'}</Empty>
  return (
    <div>
      <ul className="divide-y divide-line">
        {shown.map((r) => {
          const order = r.machine && orders.find((o) => o.machine === r.machine && (o.status === 'open' || o.status === 'in_progress')), repair = r.area === 'maintenance' || r.key.startsWith('air-')
          return (
            <li key={r.key} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"><h3 className="font-semibold">{r.urgent && <span className="mr-1.5 text-crit-ink">Urgent.</span>}{r.title}</h3><p className="num text-xs text-mute"><span className="font-semibold text-ink">{sek(r.valueSek)}</span> {r.valueLabel}</p></div>
              <p className="mt-0.5 text-mute">{r.finding}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {repair && r.machine && (order ? <Tag>{order.id} {order.status === 'open' ? `due ${stamp(order.dueAt)}` : 'in progress'}</Tag> : can('workorders:manage') && <Button small kind="solid" onClick={() => startOrder({ machine: r.machine!, title: r.title, notes: `${r.finding} ${r.action}`, type: r.key.startsWith('air-') ? 'inspection' : 'condition_based', priority: r.urgent ? 'urgent' : 'high', source: 'recommendation' })}>Create work order</Button>)}
                {repair && r.machine && <Button small kind="plain" onClick={() => go(`machine-${r.machine!.toLowerCase()}`)}>Open {r.machine} <ArrowRight size={13} /></Button>}
                {!repair && can('recommendations:decide') && <Button small onClick={() => void decide(r, 'accepted')}>Accept and apply</Button>}
                {can('recommendations:decide') && <Button small kind="plain" onClick={() => void decide(r, 'dismissed')}>Dismiss</Button>}
                <button type="button" aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? null : r.key)} className="inline-flex h-8 items-center gap-1 px-1.5 text-xs font-medium text-mute hover:text-ink">Evidence and method <ChevronDown size={14} className={cx('transition-transform', open === r.key && 'rotate-180')} /></button>
              </div>
              {open === r.key && <div className="fade-in mt-2 rounded-md bg-raise px-3 py-2.5 text-xs"><p><strong>Do this:</strong> {r.action}</p><dl className="num mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">{r.evidence.map((e) => <div key={e.label} className="flex justify-between gap-3"><dt className="text-mute">{e.label}</dt><dd className="text-right font-medium">{e.value}</dd></div>)}</dl><p className="mt-2 text-mute">How the value is worked out: {r.method}</p></div>}
            </li>
          )
        })}
      </ul>
      {limit && active.length > limit && <Button small kind="plain" className="mt-2 -ml-2" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${active.length}`}</Button>}
      {restore}
    </div>
  )
}

export function OrderDialog() {
  const { draft, startOrder, createOrder, ds, scope, ix } = useStore()
  const [f, setF] = useState({ machine: '', title: '', type: 'inspection' as OrderType, priority: 'normal' as Priority, assignee: '', due: '', notes: '' })
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!draft) return
    const wait = draft.priority === 'urgent' ? 4 : draft.priority === 'high' ? 24 : 72
    const due = new Date(Date.parse(`${ds.meta.clock}:00Z`) + wait * 36e5).toISOString().slice(0, 16)
    setF({ machine: draft.machine ?? '', title: draft.title ?? '', type: draft.type ?? 'inspection', priority: draft.priority ?? 'normal', assignee: draft.assignee ?? ds.technicians[0]!, due: draft.dueAt ?? due, notes: draft.notes ?? '' })
    setError('')
    // Only a new draft fills the form. The plant clock moves on underneath without touching what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  const submit = async () => {
    if (!f.machine) return setError('Choose a machine.')
    if (f.title.trim().length < 3) return setError('Describe the work in at least three characters.')
    setBusy(true)
    const made = await createOrder({ machine: f.machine, title: f.title.trim(), type: f.type, priority: f.priority, assignee: f.assignee || null, dueAt: f.due || null, notes: f.notes, alertId: draft?.alertId ?? null, source: draft?.source ?? 'manual' })
    setBusy(false)
    if (made) startOrder(null)
  }
  const label = 'flex flex-col gap-1 text-xs font-medium [&>*:last-child]:text-sm [&>*:last-child]:font-normal'
  return (
    <Dialog open={!!draft} onClose={() => startOrder(null)} title="New work order" footer={<><Button onClick={() => startOrder(null)}>Cancel</Button><Button kind="solid" disabled={busy} onClick={() => void submit()}>Create work order</Button></>}>
      <form className="grid gap-3.5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="text-xs text-mute sm:col-span-2">An assigned order starts by itself when it falls due. The repair takes the machine offline for two to three hours and resets its wear.</p>
        {draft?.alertId && <p className="text-xs text-mute sm:col-span-2">Linked to alert {draft.alertId}. Creating the order also acknowledges the alert.</p>}
        <label className={cx(label, 'sm:col-span-2')}>Work to do<input id="wo-title" className={Field} value={f.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className={label}>Machine<select id="wo-machine" className={Field} value={f.machine} onChange={(e) => set({ machine: e.target.value })}><option value="">Choose…</option>{ds.machines.filter((m) => ix.line.get(m.line)!.factory === scope.factory || m.id === f.machine).map((m) => <option key={m.id} value={m.id}>{m.id} {m.name}</option>)}</select></label>
        <label className={label}>Assign to<select id="wo-assignee" className={Field} value={f.assignee} onChange={(e) => set({ assignee: e.target.value })}><option value="">Unassigned</option>{ds.technicians.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className={label}>Type<select id="wo-type" className={Field} value={f.type} onChange={(e) => set({ type: e.target.value as OrderType })}><option value="inspection">Inspection</option><option value="condition_based">Condition-based</option><option value="preventive">Preventive</option><option value="corrective">Corrective</option></select></label>
        <label className={label}>Priority<select id="wo-priority" className={Field} value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{cap(p)}</option>)}</select></label>
        <label className={label}>Due (plant time)<input id="wo-due" type="datetime-local" className={Field} value={f.due} onChange={(e) => set({ due: e.target.value })} /></label>
        <label className={cx(label, 'sm:col-span-2')}>Notes<textarea id="wo-notes" rows={3} className={cx(Field, 'h-auto py-2')} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        {error && <p role="alert" className="text-crit-ink sm:col-span-2">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

export function AlertRow({ alert: x, compact }: { alert: Alert; compact?: boolean }) {
  const { can, changeAlert, startOrder, ds, go, orders } = useStore(), may = can('alerts:manage')
  const order = orders.find((o) => o.alertId === x.id), people = [...new Set([...ds.users.filter((u) => u.role !== 'executive').map((u) => u.name), ...ds.technicians])]
  return (
    <li className="py-3 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><SeverityBadge severity={x.severity} /><span className="font-semibold">{x.title}</span><span className="num ml-auto text-xs text-mute">{stamp(x.at)}</span></div>
      {!compact && <p className="mt-1 text-mute">{x.detail}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        <Tag>{cap(x.status)}{x.assignee ? `, ${x.assignee}` : ''}</Tag>
        {order && <Tag>{order.id}</Tag>}
        {may && x.status === 'open' && <Button small onClick={() => void changeAlert(x.id, { status: 'acknowledged' })}>Acknowledge</Button>}
        {may && x.status !== 'resolved' && <Button small onClick={() => void changeAlert(x.id, { status: 'resolved' })}>Resolve</Button>}
        {may && x.status === 'resolved' && !compact && <Button small kind="plain" onClick={() => void changeAlert(x.id, { status: 'open' })}>Reopen</Button>}
        {can('workorders:manage') && x.machine && !order && x.status !== 'resolved' && <Button small onClick={() => startOrder({ machine: x.machine!, title: x.title, notes: x.detail, alertId: x.id, source: 'alert', priority: x.severity === 'critical' ? 'urgent' : 'high', type: x.type === 'maintenance' ? 'preventive' : 'inspection' })}>Work order</Button>}
        {may && !compact && x.status !== 'resolved' && <Select aria-label={`Assign ${x.id}`} className="h-8 text-xs" value={x.assignee ?? ''} onChange={(e) => void changeAlert(x.id, { assignee: e.target.value })}><option value="">Unassigned</option>{people.map((p) => <option key={p}>{p}</option>)}</Select>}
        {x.machine && !compact && <Button small kind="plain" onClick={() => go(`machine-${x.machine!.toLowerCase()}`)}>Open {x.machine}</Button>}
        {!compact && <span className="num text-mute">{x.id}. Rule: {x.rule}.{x.resolvedAt ? ` Resolved ${stamp(x.resolvedAt)}.` : x.acknowledgedAt ? ` Acknowledged ${stamp(x.acknowledgedAt)}.` : ''}</span>}
      </div>
    </li>
  )
}

export function Measures({ quiet }: { quiet?: boolean }) {
  const { ix, a, scope, ds, decide, can } = useStore(), rows = measureResults(ix, a, scope.factory)
  if (!rows.length) return quiet ? null : <Panel title="Results of accepted measures"><Empty title="No measure has been accepted yet">Accept a recommendation on the overview. The plant applies it, and its effect is measured here.</Empty></Panel>
  return (
    <Panel title="Results of accepted measures" sub={`Measured in the plant's data, before and after. ${sek(rows.reduce((n, r) => n + r.savedSek, 0))} saved so far.`}>
      <ul className="divide-y divide-line">{rows.map((r) => (
        <li key={r.key} className="grid items-center gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
          <div><h3 className="font-semibold">{r.title}</h3><p className="text-xs text-mute">Accepted {stamp(r.at)}. {r.metric}.</p></div>
          <p className="num">{r.after === null ? <span className="text-mute">Waiting for {r.waiting}</span> : <><span className="text-mute">{num(r.before, 1)}</span> to <strong>{num(r.after, 1)} {r.unit}</strong>{r.before ? <span className="ml-2"><Delta value={r.after / r.before - 1} text={pct(Math.abs(r.after / r.before - 1), 0)} good="down" /></span> : null}<span className="block text-xs text-mute">{sek(r.savedSek)} saved so far</span></>}</p>
          {can('recommendations:decide') && <Button small onClick={() => void decide({ key: r.key, title: r.title, targets: ds.decisions[r.key]!.targets, evidence: [] }, null)}>Withdraw</Button>}
        </li>))}</ul>
    </Panel>
  )
}
