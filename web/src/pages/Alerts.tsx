import { useState } from 'react'
import { cap, plural } from '../lib/format'
import type { Alert, AlertStatus, Severity } from '../lib/types'
import { useStore } from '../store'
import { Band, Button, cx, Empty, Field, PageHead, Panel, Segmented, Select } from '../ui/kit'
import { AlertRow } from '../ui/shared'

const TYPES: Record<Alert['type'], string> = { equipment: 'Equipment', energy: 'Energy', production: 'Production', maintenance: 'Maintenance', downtime: 'Downtime' }
export function Alerts() {
  const { alerts, scope, can, changeAlert, user } = useStore()
  const [status, setStatus] = useState<AlertStatus | 'active'>('active'), [type, setType] = useState<Alert['type'] | ''>(''), [sev, setSev] = useState<Severity | ''>(''), [q, setQ] = useState(''), [mine, setMine] = useState(false), [n, setN] = useState(20)
  const base = alerts.filter((x) => x.factory === scope.factory && (!scope.line || x.line === scope.line) && (!scope.machine || x.machine === scope.machine))
  const count = (s: AlertStatus | 'active') => base.filter((x) => (s === 'active' ? x.status !== 'resolved' : x.status === s)).length
  const list = base.filter((x) => (status === 'active' ? x.status !== 'resolved' : x.status === status) && (!type || x.type === type) && (!sev || x.severity === sev) && (!mine || x.assignee === user.name) && `${x.id} ${x.title} ${x.detail} ${x.machine}`.toLowerCase().includes(q.toLowerCase())).sort((x, y) => (status === 'resolved' ? 0 : Number(y.severity === 'critical') - Number(x.severity === 'critical')) || y.at.localeCompare(x.at))
  const open = list.filter((x) => x.status === 'open')
  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Alerts" lead={`${plural(count('active'), 'alert')} not resolved. Alerts are raised by fixed rules, shown on each one. The date filter does not apply here.`} actions={can('alerts:manage') && open.length > 1 && <Button onClick={() => void (async () => { for (const x of open) await changeAlert(x.id, { status: 'acknowledged' }) })()}>Acknowledge {open.length} open</Button>} />
      </Band>
      <Panel title={`${plural(list.length, 'alert')}`} actions={<Segmented label="Status" value={status} onChange={(s) => { setStatus(s); setN(20) }} items={[{ id: 'active', label: `Not resolved ${count('active')}` }, { id: 'open', label: `Open ${count('open')}` }, { id: 'acknowledged', label: `Acknowledged ${count('acknowledged')}` }, { id: 'resolved', label: `Resolved ${count('resolved')}` }]} />}>
        <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-3"><input id="alert-search" type="search" aria-label="Search alerts" placeholder="Search alerts" className={cx(Field, 'max-w-52')} value={q} onChange={(e) => setQ(e.target.value)} /><Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as Alert['type'] | '')}><option value="">All types</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Select aria-label="Severity" value={sev} onChange={(e) => setSev(e.target.value as Severity | '')}><option value="">All severities</option>{['critical', 'warning', 'info'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}</Select><label className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-ink" checked={mine} onChange={(e) => setMine(e.target.checked)} />Assigned to me</label></div>
        {list.length ? <ul className="divide-y divide-line">{list.slice(0, n).map((x) => <AlertRow key={x.id} alert={x} />)}</ul> : <Empty title="No alerts match">Change the filters to see more.</Empty>}
        {list.length > n && <Button small kind="plain" className="mt-2 -ml-2" onClick={() => setN(n + 20)}>Show more</Button>}
      </Panel>
    </div>
  )
}
