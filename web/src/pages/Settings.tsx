import { Check, Minus } from 'lucide-react'
import { API, clearSaved } from '../lib/api'
import { num, stamp } from '../lib/format'
import { KPIS } from '../lib/kpiSpecs'
import type { AssumptionKey, Permission, Role } from '../lib/types'
import { PERMISSIONS, ROLES, useStore } from '../store'
import { Button, Note, PageHead, Panel, Segmented, SimpleTable, Tag } from '../ui/kit'
import { AssumptionEditor } from './Reports'

export function Settings() {
  const { ds, user, setRole, theme, setTheme, can } = useStore()
  const roles = Object.keys(ROLES) as Role[], perms = Object.keys(PERMISSIONS) as Permission[]
  const links: [string, string, string][] = [
    ['Demo dataset', 'In use', `${num(ds.meta.hours * ds.sensors.length)} sensor values, ${num(ds.downtime.length)} stops and ${num(ds.production.rows.length)} production records from a fixed seed (${ds.meta.seed})`],
    ['REST API', API ? 'Connected' : 'Not used here', API ? API : 'This demo reads a snapshot. The self-hosted version reads and writes through the FastAPI service'],
    ['MQTT', 'Not connected', 'Subscriber included. Topic: factorypulse/{factory}/{line}/{machine}/{sensor}'],
    ['OPC UA', 'Not connected', 'Node mapping template included. A gateway client is still to be built'],
  ]
  return (
    <div className="flex flex-col gap-4">
      <PageHead title="Settings" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Appearance and view">
          <div className="flex flex-col gap-4"><div className="flex flex-wrap items-center justify-between gap-2"><span>Theme</span><Segmented label="Theme" value={theme} onChange={setTheme} items={[{ id: 'system', label: 'Automatic' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} /></div>
            <div><p>Signed in as <strong>{user.name}</strong>, {ROLES[user.role].label.toLowerCase()}. {ROLES[user.role].focus}.</p>{!API && <p className="mt-1 text-mute">Pick a role in the table below to see how the overview and permissions change.</p>}</div>
            {!API && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3"><span className="text-mute">Your changes are stored in this browser only.</span><Button small onClick={() => { clearSaved(); location.reload() }}>Reset the demo</Button></div>}</div>
        </Panel>
        <Panel title="Data connections" sub={`Demo clock ${stamp(ds.meta.clock)}`}><ul className="divide-y divide-line">{links.map(([n, s, d]) => <li key={n} className="py-2.5 first:pt-0"><div className="flex justify-between gap-3"><span className="font-medium">{n}</span><Tag>{s}</Tag></div><p className="mt-0.5 text-xs text-mute">{d}</p></li>)}</ul></Panel>
        <Panel title="Roles and permissions" sub="In the self-hosted version the server enforces these" className="lg:col-span-2" pad={false}><div className="overflow-x-auto px-4 pb-4"><table className="w-full min-w-[760px] text-left text-xs"><thead className="text-mute"><tr><th className="py-2 pr-4 font-medium">Role</th>{perms.map((p) => <th key={p} className="px-2 py-2 text-center align-bottom font-medium">{PERMISSIONS[p]}</th>)}<th /></tr></thead><tbody>{roles.map((r) => <tr key={r} className="border-t border-line"><td className="py-2 pr-4"><span className="font-semibold">{ROLES[r].label}</span><span className="block text-mute">{ROLES[r].focus}</span></td>{perms.map((p) => <td key={p} className="px-2 text-center">{ROLES[r].grants.includes(p) ? <Check size={16} className="inline text-good-ink" aria-label="Yes" /> : <Minus size={14} className="inline text-quiet" aria-label="No" />}</td>)}<td className="pl-2 text-right">{!API && (r === user.role ? <Tag>Current</Tag> : <Button small onClick={() => setRole(r)}>View as</Button>)}</td></tr>)}</tbody></table></div></Panel>
        <Panel title="Assumptions" sub={can('assumptions:edit') ? 'Used in every cost, saving and carbon figure' : 'View only for your role'} className="lg:col-span-2"><AssumptionEditor keys={Object.keys(ds.assumptions) as AssumptionKey[]} /></Panel>
        <Panel title="KPI definitions" className="lg:col-span-2"><SimpleTable cols={['KPI', 'Unit', 'Definition']} rows={KPIS.map((k) => [k.label, k.unit, k.definition])} /><div className="mt-3"><Note>The production day runs from 06:00 to 06:00. Monday to Friday has three shifts, Saturday one, and Sunday is closed.</Note></div></Panel>
      </div>
    </div>
  )
}
