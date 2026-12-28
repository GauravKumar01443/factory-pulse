import { Check, Minus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { API, remote, type AuditRow } from '../lib/api'
import { KPIS } from '../lib/kpiSpecs'
import type { Permission, Role } from '../lib/types'
import { PERMISSIONS, ROLES, useStore } from '../store'
import { Band, cx, Empty, Note, PageHead, Panel, Segmented, SimpleTable } from '../ui/kit'

export function Settings() {
  const { ds, user, theme, setTheme, can } = useStore()
  const roles = Object.keys(ROLES) as Role[], perms = Object.keys(PERMISSIONS) as Permission[]
  const [log, setLog] = useState<AuditRow[] | null>(null), seesLog = !!API && can('assumptions:edit')
  useEffect(() => { if (seesLog) void remote.audit().then(setLog, () => setLog([])) }, [seesLog, ds])
  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Settings" />
      </Band>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Appearance and view" className="lg:col-span-2">
          <div className="flex flex-col gap-4"><div className="flex flex-wrap items-center justify-between gap-2"><span>Theme</span><Segmented label="Theme" value={theme} onChange={setTheme} items={[{ id: 'system', label: 'Automatic' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} /></div>
            <div><p>Signed in as <strong>{user.name}</strong>, {ROLES[user.role].label.toLowerCase()}. {ROLES[user.role].focus}.</p>{!API && <p className="mt-1 text-mute">Switch role from the account menu, top right.</p>}</div></div>
        </Panel>
        <Panel title="Roles and permissions" sub="Your current role is highlighted" className="lg:col-span-2" pad={false}><div className="overflow-x-auto px-4 pb-4"><table className="w-full min-w-[760px] text-left text-xs"><thead className="text-mute"><tr><th className="px-2 py-2 font-medium">Role</th>{perms.map((p) => <th key={p} className="px-2 py-2 text-center align-bottom font-medium">{PERMISSIONS[p]}</th>)}</tr></thead><tbody>{roles.map((r) => <tr key={r} className={cx('border-t border-line', r === user.role && 'bg-raise')}><td className="px-2 py-2"><span className="font-semibold">{ROLES[r].label}</span><span className="block text-mute">{ROLES[r].focus}</span></td>{perms.map((p) => <td key={p} className="px-2 text-center">{ROLES[r].grants.includes(p) ? <Check size={16} className="inline text-good-ink" aria-label="Yes" /> : <Minus size={14} className="inline text-quiet" aria-label="No" />}</td>)}</tr>)}</tbody></table></div></Panel>
        {seesLog && <Panel title="Activity log" sub="The last 100 changes people made" className="lg:col-span-2">{log?.length ? <SimpleTable max={300} cols={['When', 'Who', 'Change', 'Item']} rows={log.map((r) => [r.at.replace('T', ' '), ds.users.find((u) => u.id === r.user)?.name ?? r.user, r.action.replace('.', ' ').replace('_', ' '), r.target])} /> : <Empty title={log ? 'No changes yet' : 'Loading…'} />}</Panel>}
        <Panel title="KPI definitions" className="lg:col-span-2"><SimpleTable cols={['KPI', 'Unit', 'Definition']} rows={KPIS.map((k) => [k.label, k.unit, k.definition])} /><div className="mt-3"><Note>The production day runs from 06:00 to 06:00. Monday to Friday has three shifts, Saturday one, and Sunday is closed.</Note></div></Panel>
      </div>
    </div>
  )
}
