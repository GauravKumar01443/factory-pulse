import { ArrowDownUp, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { machinesIn, maintenanceIn, reliability } from '../lib/analytics'
import { cap, num, pct, plural, sek, stamp } from '../lib/format'
import { HEALTH_LABEL, machineHealth, type HealthState, type MachineHealth } from '../lib/health'
import { recommendations } from '../lib/recommend'
import type { OrderStatus } from '../lib/types'
import { useStore } from '../store'
import { TimeChart } from '../ui/charts'
import { Band, Button, cx, Empty, Field, Meter, Note, PageHead, Panel, Segmented, Select, SimpleTable, Stat, StatRow, StateBadge, stateColor, Tabs, Tag } from '../ui/kit'
import { MachinePicture } from '../ui/iso'
import { RecList } from '../ui/shared'

type Tab = 'equipment' | 'orders' | 'schedule' | 'history' | 'model'
type SortKey = 'risk' | 'health' | 'rul' | 'id' | 'next'

export function Maintenance() {
  const { ix, scope, a, orders, can, startOrder, changeOrder, ds, go } = useStore()
  const [tab, setTab] = useState<Tab>('equipment'), [state, setState] = useState<HealthState | 'all'>('all'), [q, setQ] = useState(''), [sort, setSort] = useState<SortKey>('risk')
  const [show, setShow] = useState<'active' | 'done'>('active')
  const health = useMemo(() => machinesIn(ix, scope).map((m) => machineHealth(ix, m)), [ix, scope])
  const ids = new Set(health.map((h) => h.machine.id)), scoped = orders.filter((o) => ids.has(o.machine))
  const active = scoped.filter((o) => o.status === 'open' || o.status === 'in_progress'), closed = scoped.filter((o) => o.status === 'done' || o.status === 'cancelled').sort((x, y) => (y.completedAt ?? y.createdAt).localeCompare(x.completedAt ?? x.createdAt))
  const n = (s: HealthState) => health.filter((h) => h.state === s).length
  const records = maintenanceIn(ix, scope).slice().reverse(), rel = reliability(ix, scope)
  const cost = records.reduce((t, r) => t + r.labourHours * a.labourSekPerHour + r.partsCost, 0), planned = records.filter((r) => r.type !== 'corrective').length
  const by: Record<SortKey, (x: MachineHealth, y: MachineHealth) => number> = { risk: (x, y) => y.risk - x.risk, health: (x, y) => x.health - y.health, rul: (x, y) => x.rul - y.rul, id: (x, y) => x.machine.id.localeCompare(y.machine.id), next: (x, y) => (x.next.at ?? '').localeCompare(y.next.at ?? '') }
  const list = health.filter((h) => (state === 'all' || h.state === state) && `${h.machine.id} ${h.machine.name} ${h.machine.kind}`.toLowerCase().includes(q.toLowerCase())).sort(by[sort])
  const recs = recommendations(ix, scope, a).filter((r) => r.area === 'maintenance'), card = ds.modelCard
  const Th = ({ k, children, right }: { k: SortKey; children: string; right?: boolean }) => <th aria-sort={sort === k ? 'other' : 'none'} className={cx('px-3 py-2 font-medium', right && 'text-right')}><button type="button" onClick={() => setSort(k)} className={cx('inline-flex items-center gap-1 whitespace-nowrap', sort === k && 'text-ink')}>{children}<ArrowDownUp size={12} aria-hidden className={sort === k ? '' : 'opacity-40'} /></button></th>
  const due = [...health.filter((h) => h.next.at).map((h) => ({ at: h.next.at!, id: h.machine.id, what: h.risk >= 0.25 ? `Inspect${h.mode ? ` for ${h.mode.label.toLowerCase()}` : ''}` : h.next.label === 'Overdue' ? 'Overdue service' : 'Preventive service', why: h.next.reason, state: h.state, order: null as string | null })),
    ...active.filter((o) => o.dueAt).map((o) => ({ at: o.dueAt!, id: o.machine, what: o.title, why: `${cap(o.status.replace('_', ' '))}${o.assignee ? `, ${o.assignee}` : ''}`, state: null as HealthState | null, order: o.id }))].sort((x, y) => x.at.localeCompare(y.at))
  const days = [...new Set(due.map((d) => d.at.slice(0, 10)))].slice(0, 14)

  return (
    <div className="page flex flex-col gap-4">
      <Band>
      <PageHead title="Predictive maintenance" lead={`${n('critical') + n('warning') ? `${plural(n('critical') + n('warning'), 'machine')} of ${health.length} need attention.` : `All ${health.length} machines are healthy or in planned service.`} Risk is the modelled chance of failure within ${card.horizonHours} operating hours, scored on ${stamp(ds.meta.clock)}.`} actions={can('workorders:manage') && <Button kind="solid" onClick={() => startOrder({ source: 'manual', machine: scope.machine ?? '' })}><Plus size={16} />New work order</Button>} />
      <StatRow cols={4}>
        <Stat label="Critical and warning" value={`${n('critical')} and ${n('warning')}`} note={`${n('healthy')} healthy, ${n('maintenance')} under maintenance`} />
        <Stat label="Mean time between failures" value={rel.mtbfHours ? `${num(rel.mtbfHours)} h` : '–'} note={`${plural(rel.events, 'breakdown')}, short stops included`} />
        <Stat label="Mean time to repair" value={rel.mttrMinutes ? `${num(rel.mttrMinutes)} min` : '–'} note="Average breakdown duration" />
        <Stat label="Maintenance cost" value={sek(cost)} note={records.length ? `${pct(planned / records.length, 0)} of jobs were planned` : 'No jobs in this period'} />
      </StatRow>
      </Band>
      {recs.length > 0 && <Panel title="Act on these first"><RecList items={recs} limit={3} /></Panel>}
      <Tabs label="Maintenance views" value={tab} onChange={setTab} items={[{ id: 'equipment', label: 'Equipment', count: health.length }, { id: 'orders', label: 'Work orders', count: active.length }, { id: 'schedule', label: 'Schedule' }, { id: 'history', label: 'History' }, { id: 'model', label: 'How the model works' }]} />

      {tab === 'equipment' && (
        <section className="card rounded-lg border border-line bg-panel">
          <div className="flex flex-wrap items-center gap-2 p-3"><input id="fleet-search" type="search" placeholder="Search machines" aria-label="Search machines" className={cx(Field, 'max-w-56')} value={q} onChange={(e) => setQ(e.target.value)} /><Segmented label="State" value={state} onChange={setState} items={[{ id: 'all', label: 'All' }, ...(['critical', 'warning', 'healthy', 'maintenance'] as const).map((s) => ({ id: s, label: `${HEALTH_LABEL[s]} ${n(s)}` }))]} /></div>
          {list.length ? <div className="overflow-x-auto"><table className="num w-full min-w-[1040px] text-left text-xs">
            <thead className="border-y border-line text-mute"><tr><Th k="id">Machine and line</Th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Condition</th><Th k="health">Health</Th><Th k="risk">Failure risk</Th><Th k="rul" right>Remaining life</Th><th className="px-3 py-2 font-medium">Last maintenance</th><Th k="next">Next recommended</Th></tr></thead>
            <tbody>{list.map((h) => (
              <tr key={h.machine.id} onClick={() => go(`machine-${h.machine.id.toLowerCase()}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raise">
                <td className="min-w-60 px-3 py-1"><span className="flex items-center gap-2.5"><MachinePicture kind={h.machine.kind} className="size-12 shrink-0" /><span><a href={`#machine-${h.machine.id.toLowerCase()}`} className="font-semibold">{h.machine.id}</a> {h.machine.name}<span className="block text-mute">{h.machine.kind}, {ix.line.get(h.machine.line)!.name.slice(0, 6)}</span></span></span></td>
                <td className="px-3 py-2">{h.status}</td><td className="px-3 py-2"><StateBadge state={h.state} /></td>
                <td className="px-3 py-2">{num(h.health)}</td>
                <td className="px-3 py-2"><span className="flex w-28 items-center gap-2"><Meter value={h.risk} color={stateColor[h.state]} label={pct(h.risk, 0)} /><span className="w-9 text-right">{pct(h.risk, 0)}</span></span></td>
                <td className="px-3 py-2 text-right">{h.capped ? '400+ h' : `${num(h.rul)} h`}</td><td className="px-3 py-2 whitespace-nowrap">{stamp(h.lastMaintenance)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{h.next.at ? stamp(h.next.at) : h.next.label}{h.next.at && h.next.label && <span className="block text-mute">{h.next.label}</span>}</td>
              </tr>))}</tbody></table></div> : <Empty title="No machine matches">Clear the search or choose another state.</Empty>}
        </section>)}

      {tab === 'orders' && (
        <Panel title="Work orders" sub={can('workorders:manage') ? 'Change status, priority or owner in place' : 'Your role can view work orders but not change them'} actions={<Segmented label="Show" value={show} onChange={setShow} items={[{ id: 'active', label: `Active ${active.length}` }, { id: 'done', label: `Closed ${closed.length}` }]} />}>
          {(show === 'active' ? active : closed.slice(0, 60)).length ? <ul className="divide-y divide-line">{(show === 'active' ? active : closed.slice(0, 60)).map((o) => (
            <li key={o.id} className="grid gap-x-4 gap-y-2 py-3 first:pt-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div><p><span className="num font-semibold">{o.id}</span> {o.title}</p><p className="num mt-0.5 text-xs text-mute"><a className="text-accent hover:underline" href={`#machine-${o.machine.toLowerCase()}`}>{o.machine} {ix.machine.get(o.machine)!.name}</a>. {cap(o.type.replace('_', '-'))}. Raised {stamp(o.createdAt)}{o.completedAt ? `, closed ${stamp(o.completedAt)}` : o.dueAt ? `, due ${stamp(o.dueAt)}` : ''}{o.alertId ? `. From alert ${o.alertId}` : ''}</p>{o.notes && <p className="mt-0.5 text-xs text-mute">{o.notes}</p>}</div>
              {can('workorders:manage') && show === 'active' ? <div className="flex flex-wrap gap-1.5">
                <Select aria-label={`Status of ${o.id}`} className="h-8 text-xs" value={o.status} onChange={(e) => void changeOrder(o.id, { status: e.target.value as OrderStatus })}><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option><option value="cancelled">Cancelled</option></Select>
                <Select aria-label={`Priority of ${o.id}`} className="h-8 text-xs" value={o.priority} onChange={(e) => void changeOrder(o.id, { priority: e.target.value as never })}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{cap(p)}</option>)}</Select>
                <Select aria-label={`Assignee of ${o.id}`} className="h-8 text-xs" value={o.assignee ?? ''} onChange={(e) => void changeOrder(o.id, { assignee: e.target.value })}><option value="">Unassigned</option>{ds.technicians.map((t) => <option key={t}>{t}</option>)}</Select>
              </div> : <Tag>{cap(o.status.replace('_', ' '))}{o.assignee ? `, ${o.assignee}` : ''}</Tag>}
            </li>))}</ul> : <Empty title="No work orders here" />}
        </Panel>)}

      {tab === 'schedule' && (
        <Panel title="Upcoming maintenance" sub="Recommended dates from risk and service interval, next to work orders already booked">
          <ol className="divide-y divide-line">{days.map((d) => <li key={d} className="grid gap-x-6 gap-y-1 py-3 first:pt-0 sm:grid-cols-[110px_minmax(0,1fr)]"><p className="font-semibold">{stamp(`${d}T00:00`).replace(/,? 00:00/, '')}</p><ul className="flex flex-col gap-2">{due.filter((x) => x.at.startsWith(d)).map((x, i) => <li key={i} className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="num w-11 text-xs text-mute">{x.at.slice(11)}</span><a className="num font-semibold hover:underline" href={`#machine-${x.id.toLowerCase()}`}>{x.id}</a><span>{x.what}</span>{x.order ? <Tag>{x.order}</Tag> : x.state && x.state !== 'healthy' && <StateBadge state={x.state} />}<span className="text-xs text-mute">{x.why}</span>{!x.order && can('workorders:manage') && !active.some((o) => o.machine === x.id) && <Button small kind="plain" onClick={() => startOrder({ machine: x.id, title: x.what, dueAt: x.at, type: x.state === 'healthy' ? 'preventive' : 'condition_based', source: 'manual' })}>Book</Button>}</li>)}</ul></li>)}</ol>
        </Panel>)}

      {tab === 'history' && <Panel title="Maintenance history" sub={`${plural(records.length, 'job')} in the selected period`} table={{ cols: ['Date', 'Machine', 'Type', 'Finding', 'Duration (min)', 'Technician', 'Cost'], rows: records.map((r) => [stamp(r.at), r.machine, cap(r.type.replace('_', '-')), r.finding, num(r.minutes), r.technician, sek(r.labourHours * a.labourSekPerHour + r.partsCost)]) }}>
        {records.length ? <SimpleTable max={520} cols={['Date', 'Machine', 'Type', 'Finding', 'Duration', 'Cost']} rows={records.map((r) => [stamp(r.at), r.machine, cap(r.type.replace('_', '-')), r.finding, `${num(r.minutes)} min`, sek(r.labourHours * a.labourSekPerHour + r.partsCost)])} onRow={(i) => go(`machine-${records[i]!.machine.toLowerCase()}`)} /> : <Empty title="No maintenance in this period" />}
      </Panel>}

      {tab === 'model' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="What the model does" className="lg:col-span-2">
            <div className="grid gap-x-10 gap-y-3 md:grid-cols-2"><div className="flex max-w-prose flex-col gap-2"><p>A logistic regression turns seven sensor-based features into the chance of a major failure within {card.horizonHours} operating hours. A second regression estimates remaining life. Both are simple enough to show exactly why a machine is flagged.</p><p>A gradient-boosted model was tried as well. It ranked machines about equally well (ROC AUC {card.boosterRocAuc} against {card.rocAuc}), so the explainable model was kept.</p></div>
              <div className="flex max-w-prose flex-col gap-2"><p>It was trained on {card.trainedOn} and tested on {card.testedOn}.</p><p className="font-medium">These scores describe performance on simulated machines only. They say nothing about accuracy on real equipment, which would need labelled failures from the site.</p><p className="text-mute">Failure types are matched by comparing the sensor pattern with known signatures. Sudden electrical faults give no warning and can't be predicted.</p></div></div>
          </Panel>
          <Panel title="Test results on held-out simulated machines"><SimpleTable cols={['Measure', 'Value', 'Meaning']} rows={[['ROC AUC', num(card.rocAuc, 3), 'Chance that a failing machine is ranked above a sound one'], ['Average precision', num(card.averagePrecision, 3), `Random guessing would score ${num(card.baseRate, 3)}`], ['Precision at 50% risk', pct(card.precisionAt50, 0), 'Share of flagged cases that did fail in time'], ['Recall at 50% risk', pct(card.recallAt50, 0), 'Share of failures flagged. Sudden faults are missed'], ['Brier score', num(card.brier, 3), 'Mean squared error of the probability, lower is better'], ['Remaining-life error', `${card.rulMaeWhenFlagged} h`, 'Median error once risk passes 25%']]} /></Panel>
          <Panel title="Predicted risk against what happened" sub="A perfect model follows the dashed line" table={{ cols: ['Predicted', 'Observed', 'Cases'], rows: card.calibration.map((c) => [pct(c.predicted, 0), pct(c.observed, 0), num(c.n)]) }}><TimeChart label="Calibration of predicted risk" x="p" height={230} domain={[0, 100]} format={(v) => `${num(v)}%`} data={card.calibration.map((c) => ({ p: pct(c.predicted, 0), o: c.observed * 100, i: c.predicted * 100 }))} series={[{ key: 'o', name: 'Observed failures', color: 'var(--s1)' }, { key: 'i', name: 'Perfect match', color: 'var(--mute)', kind: 'dash' }]} /></Panel>
          <Panel title="Weights and rules" className="lg:col-span-2"><SimpleTable cols={['Feature', 'Weight', 'Fleet average', 'Unit']} rows={card.features.map((f) => [f.label, num(f.coefficient, 2), num(f.mean, 1), f.unit])} /><div className="mt-3 flex flex-col gap-1.5"><Note>Weights apply after each feature is scaled by its spread. A larger weight means more influence on risk.</Note><Note>Health score = 100 × (1 − 0.6 × worst sensor severity − 0.4 × weighted mean severity), with weights of 35% vibration, 25% temperature, 20% pressure and 20% current.</Note><Note>Critical means risk of 60% or more, or health under 40. Warning means risk of 25% or more, or health under 70.</Note></div></Panel>
        </div>)}
    </div>
  )
}
