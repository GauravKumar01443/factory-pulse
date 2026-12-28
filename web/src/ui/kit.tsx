import { AlertOctagon, AlertTriangle, ArrowDown, ArrowUp, Check, Download, Info, Table2, Wrench, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { HEALTH_LABEL, type HealthState } from '../lib/health'
import { toCsv } from '../lib/report'
import { saveFile } from '../lib/save'
import type { Severity } from '../lib/types'
import { useStore } from '../store'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'solid' | 'line' | 'plain'; small?: boolean }
export const Button = ({ kind = 'line', small, className, ...p }: BtnProps) => (
  <button type="button" {...p} className={cx('inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-45',
    small ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5', kind === 'solid' && 'bg-solid text-on-solid hover:brightness-110', kind === 'line' && 'border border-line-strong bg-panel hover:bg-raise', kind === 'plain' && 'text-accent hover:bg-accent-wash', className)} />
)
export const Field = 'h-9 w-full rounded-md border border-line-strong bg-panel px-2.5 text-ink'
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('h-9 max-w-full rounded-md border border-line-strong bg-panel pr-7 pl-2.5 text-ink', className)} />

export type TableData = { cols: string[]; rows: string[][] }
export function Panel({ title, sub, actions, table, children, className, pad = true }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; table?: TableData; children: ReactNode; className?: string; pad?: boolean }) {
  const [asTable, setAsTable] = useState(false)
  const { can, toast } = useStore()
  const name = typeof title === 'string' ? title : 'data'
  const exportCsv = async () => {
    const r = await saveFile(`${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, toCsv([table!.cols, ...table!.rows]))
    if (r !== 'saved') toast(r === 'declined' ? 'Download cancelled' : 'Downloads are not available in this view', 'error')
  }
  return (
    <section className={cx('flex flex-col card rounded-lg border border-line bg-panel', className)}>
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 pt-3.5 pb-2.5">
        <div className="flex-1 basis-52">
          <h2 className="text-base leading-5 font-semibold">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-mute">{sub}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {actions}
          {table && <IconButton label={asTable ? `Show ${name} as chart` : `Show ${name} as table`} pressed={asTable} onClick={() => setAsTable(!asTable)}><Table2 size={16} /></IconButton>}
          {table && can('reports:export') && <IconButton label={`Download ${name} as CSV`} onClick={() => void exportCsv()}><Download size={16} /></IconButton>}
        </div>
      </header>
      <div className={cx('flex-1', pad && 'px-4 pb-4')}>{asTable && table ? <div className={pad ? '' : 'px-4 pb-4'}><SimpleTable {...table} max={320} /></div> : children}</div>
    </section>
  )
}
export const IconButton = ({ label, pressed, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean }) => (
  <button type="button" {...p} aria-label={label} title={label} aria-pressed={pressed} className={cx('grid size-8 place-items-center rounded-md text-mute hover:bg-raise hover:text-ink', pressed && 'bg-accent-wash text-accent', className)} />
)

const numeric = (v: string) => /^[−+-]?(SEK )?[\d,.]+/.test(v) || v === '–'
export function SimpleTable({ cols, rows, max, onRow }: TableData & { max?: number; onRow?: (i: number) => void }) {
  const right = cols.map((_, i) => i > 0 && rows.length > 0 && rows.every((r) => numeric(r[i]!)))
  return (
    <div className="overflow-auto" style={{ maxHeight: max }} tabIndex={max ? 0 : undefined}>
      <table className="num w-full text-left text-xs">
        <thead className="sticky top-0 bg-panel text-mute"><tr>{cols.map((c, i) => <th key={c} className={cx('border-b border-line py-1.5 pr-4 font-medium last:pr-0', right[i] && 'text-right')}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} onClick={onRow && (() => onRow(i))} className={cx('border-b border-line last:border-0', onRow && 'cursor-pointer hover:bg-raise')}>{r.map((v, j) => <td key={j} className={cx('py-1.5 pr-4 align-top last:pr-0', right[j] ? 'text-right whitespace-nowrap' : 'min-w-24')}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

const STATE: Record<HealthState, { icon: typeof Check; cls: string }> = {
  healthy: { icon: Check, cls: 'bg-good-wash text-good-ink' }, warning: { icon: AlertTriangle, cls: 'bg-warn-wash text-warn-ink' },
  critical: { icon: AlertOctagon, cls: 'bg-crit-wash text-crit-ink' }, maintenance: { icon: Wrench, cls: 'bg-accent-wash text-accent' },
}
const chip = 'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap'
export const StateBadge = ({ state }: { state: HealthState }) => { const { icon: I, cls } = STATE[state]; return <span className={cx(chip, cls)}><I size={13} aria-hidden />{HEALTH_LABEL[state]}</span> }
export const stateColor: Record<HealthState, string> = { healthy: 'var(--good)', warning: 'var(--warn)', critical: 'var(--crit)', maintenance: 'var(--info)' }
const SEV: Record<Severity, { icon: typeof Check; cls: string; label: string }> = { critical: { icon: AlertOctagon, cls: 'bg-crit-wash text-crit-ink', label: 'Critical' }, warning: { icon: AlertTriangle, cls: 'bg-warn-wash text-warn-ink', label: 'Warning' }, info: { icon: Info, cls: 'bg-accent-wash text-accent', label: 'Info' } }
export const SeverityBadge = ({ severity }: { severity: Severity }) => { const { icon: I, cls, label } = SEV[severity]; return <span className={cx(chip, cls)}><I size={13} aria-hidden />{label}</span> }
export const Tag = ({ children }: { children: ReactNode }) => <span className={cx(chip, 'border border-line text-mute')}>{children}</span>

/** Change against the previous period. `good` says which direction is an improvement. */
export function Delta({ value, text, good }: { value: number | null; text: string; good: 'up' | 'down' | null }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-xs text-mute">No earlier period</span>
  const flat = Math.abs(value) < 1e-4, better = good && !flat ? (value > 0) === (good === 'up') : null
  return <span className={cx('num inline-flex items-center gap-0.5 text-xs font-medium', better === true && 'text-good-ink', better === false && 'text-crit-ink', better === null && 'text-mute')}>{!flat && (value > 0 ? <ArrowUp size={12} aria-label="up" /> : <ArrowDown size={12} aria-label="down" />)}{flat ? 'No change' : text}</span>
}
export function Spark({ values, h = 54 }: { values: (number | null)[]; h?: number }) {
  const v = values.filter((x): x is number => x !== null), id = useId()
  if (v.length < 3) return <span style={{ height: h }} />
  const lo = Math.min(...v), hi = Math.max(...v), x = (i: number) => (i / (v.length - 1)) * 100, y = (n: number) => 3 + (1 - (n - lo) / (hi - lo || 1)) * (h - 7), line = v.map((n, i) => `${x(i)},${y(n)}`).join(' ')
  return <svg viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" aria-hidden className="block w-full" style={{ height: h }}><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--s1)" stopOpacity="0.22" /><stop offset="1" stopColor="var(--s1)" stopOpacity="0" /></linearGradient></defs><polygon points={`0,${h} ${line} 100,${h}`} fill={`url(#${id})`} /><polyline points={line} fill="none" stroke="var(--s1)" strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
}
export const Meter = ({ value, color, label }: { value: number; color: string; label: string }) => (
  <span role="img" aria-label={label} className="block h-1.5 w-full overflow-hidden rounded-full" style={{ background: `color-mix(in oklab, ${color} 22%, var(--panel))` }}><span className="fill block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, value * 100))}%`, background: color }} /></span>
)
export const Stat = ({ label, value, note, children }: { label: string; value: ReactNode; note?: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-col gap-0.5 px-4 py-3"><span className="text-xs text-mute">{label}</span><span className="wide text-[21px] leading-7 font-semibold">{value}</span>{note && <span className="text-xs text-mute">{note}</span>}{children}</div>
)
export const StatRow = ({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 5 | 6 }) => (
  <div className={cx('card grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line [&>*]:bg-panel max-md:[&>*:last-child:nth-child(odd)]:col-span-2', { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'md:grid-cols-3 xl:grid-cols-5', 6: 'md:grid-cols-3 xl:grid-cols-6' }[cols])}>{children}</div>
)

export function Tabs<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string; count?: number }[]; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto border-b border-line">
      {items.map((t) => <button key={t.id} role="tab" type="button" aria-selected={t.id === value} onClick={() => onChange(t.id)} className={cx('-mb-px h-10 shrink-0 border-b-2 font-medium', t.id === value ? 'border-solid text-ink' : 'border-transparent text-mute hover:text-ink')}>{t.label}{t.count !== undefined && <span className="num ml-1.5 text-mute">{t.count}</span>}</button>)}
    </div>
  )
}
export function Segmented<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (t: T) => void; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-md border border-line-strong p-0.5">{items.map((t) => <button key={t.id} type="button" aria-pressed={t.id === value} onClick={() => onChange(t.id)} className={cx('h-7 shrink-0 rounded-sm px-2.5 text-xs font-medium', t.id === value ? 'bg-ink text-panel' : 'text-mute hover:text-ink')}>{t.label}</button>)}</div>
}

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="w-[min(560px,calc(100vw-24px))] rounded-lg border border-line bg-panel p-0 text-ink">
      {open && <div className="flex max-h-[86vh] flex-col"><header className="flex items-center justify-between border-b border-line py-2.5 pr-2.5 pl-5"><h2 id={id} className="text-base font-semibold">{title}</h2><IconButton label="Close" onClick={onClose}><X size={18} /></IconButton></header><div className="overflow-y-auto px-5 py-4">{children}</div>{footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}</div>}
    </dialog>
  )
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="py-8 text-center"><p className="font-medium">{title}</p>{children && <div className="mt-1 text-mute">{children}</div>}</div>
export const PageHead = ({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) => (
  <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div className="max-w-4xl flex-1 basis-80"><h1 className="wide text-[28px] leading-9 font-semibold max-sm:text-2xl max-sm:leading-8">{title}</h1>{lead && <p className="mt-1 text-pretty text-mute">{lead}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</div>
)
export const Note = ({ children }: { children: ReactNode }) => <p className="flex gap-2 text-xs text-mute"><Info size={14} className="mt-0.5 shrink-0" aria-hidden /><span>{children}</span></p>

/** Full-width dark head of a page. Holds its title and headline figures. */
export const Band = ({ children }: { children: ReactNode }) => <div className="band dusk -mt-4 flex flex-col gap-5 pt-4 pb-6">{children}</div>
export function Ring({ value, color, size, label, children, width = 9 }: { value: number; color: string; size: number; label: string; children?: ReactNode; width?: number }) {
  const r = (100 - width) / 2, c = 2 * Math.PI * r
  return (
    <span role="img" aria-label={label} className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90"><circle cx="50" cy="50" r={r} fill="none" stroke={`color-mix(in oklab, ${color} 20%, var(--panel))`} strokeWidth={width} /><circle className="ring-arc" cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={`${Math.max(0.001, Math.min(1, value)) * c} ${c}`} /></svg>
      <span className="relative flex flex-col items-center">{children}</span>
    </span>
  )
}
