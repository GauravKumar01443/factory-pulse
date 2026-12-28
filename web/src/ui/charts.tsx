import { useId, type ReactNode } from 'react'
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts'
import { num } from '../lib/format'

export type Series = { key: string; name: string; color: string; kind?: 'line' | 'area' | 'bar' | 'dash'; stack?: string }
type Row = Record<string, unknown>
type Fmt = (v: number) => string
const tick = { fill: 'var(--mute)', fontSize: 12 }
const axis = { tick, tickLine: false, axisLine: false } as const
const grid = <CartesianGrid vertical={false} stroke="var(--line)" />
export const LINE_COLORS: Record<string, string> = { L1: 'var(--s1)', L2: 'var(--s2)', L3: 'var(--s3)', L4: 'var(--s4)', L5: 'var(--s1)', L6: 'var(--s2)' }

export const Key = ({ items }: { items: { name: string; color: string; dash?: boolean }[] }) => (
  <ul className="mb-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">{items.map((s) => <li key={s.name} className="flex items-center gap-1.5"><span aria-hidden className={s.dash ? 'w-3.5 border-t-2 border-dashed' : 'size-2.5 rounded-[2px]'} style={s.dash ? { borderColor: s.color } : { background: s.color }} />{s.name}</li>)}</ul>
)
export const TipBox = ({ title, rows }: { title: ReactNode; rows: { name: string; value: string; color?: string }[] }) => (
  <div className="rounded-md border border-line bg-panel px-3 py-2 text-xs shadow-lg"><p className="mb-1 font-medium">{title}</p>{rows.map((r) => <p key={r.name} className="num flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-mute">{r.color && <span className="size-2 rounded-[2px]" style={{ background: r.color }} />}{r.name}</span><span className="font-medium">{r.value}</span></p>)}</div>
)
type TipArgs = { active?: boolean; label?: unknown; payload?: readonly { payload?: Row }[] }
const tipFor = (series: Series[], f: Fmt, title?: (r: Row) => string) => ({ active, payload, label }: TipArgs) => {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return <TipBox title={title ? title(row) : String(label)} rows={series.filter((s) => row[s.key] != null).map((s) => ({ name: s.name, value: f(row[s.key] as number), color: s.color }))} />
}

export type Ref = { y: number; label: string }
export function TimeChart({ data, series, format = num, x = 'label', height = 220, domain, refs = [], tooltipTitle, label }: { data: Row[]; series: Series[]; format?: Fmt; x?: string; height?: number; domain?: [number | 'auto' | 'dataMin' | 'dataMax', number | 'auto' | 'dataMin' | 'dataMax']; refs?: Ref[]; tooltipTitle?: (r: Row) => string; label: string }) {
  const uid = useId()
  return (
    <div role="img" aria-label={label}>
      {(series.length > 1 || refs.length > 0) && <Key items={[...series.map((s) => ({ name: s.name, color: s.color, dash: s.kind === 'dash' })), ...refs.map((r) => ({ name: r.label, color: 'var(--mute)', dash: true }))]} />}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} accessibilityLayer={false}>
          <defs>{series.map((s, i) => <linearGradient key={s.key} id={`${uid}-${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity={0.28} /><stop offset="1" stopColor={s.color} stopOpacity={0.02} /></linearGradient>)}</defs>
          {grid}
          <XAxis dataKey={x} {...axis} axisLine={{ stroke: 'var(--line-strong)' }} minTickGap={28} tickMargin={6} />
          <YAxis {...axis} width={52} tickFormatter={(v: number) => format(v)} domain={domain ?? [0, 'auto']} allowDataOverflow={false} />
          <Tooltip content={tipFor(series, format, tooltipTitle)} cursor={{ stroke: 'var(--line-strong)', fill: 'var(--raise)' }} isAnimationActive={false} />
          {refs.map((r) => <ReferenceLine key={r.label} y={r.y} stroke="var(--mute)" strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />)}
          {series.map((s, i) => s.kind === 'bar' ? <Bar key={s.key} dataKey={s.key} stackId={s.stack} fill={s.color} maxBarSize={24} stroke="var(--panel)" strokeWidth={s.stack ? 1 : 0} radius={!s.stack || i === series.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
            : s.kind === 'area' ? <Area key={s.key} dataKey={s.key} stroke={s.color} fill={`url(#${uid}-${i})`} strokeWidth={2.25} connectNulls dot={false} isAnimationActive={false} />
              : <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} strokeDasharray={s.kind === 'dash' ? '6 4' : undefined} connectNulls dot={false} activeDot={{ r: 4, stroke: 'var(--panel)', strokeWidth: 2 }} isAnimationActive={false} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Forecast: past and predicted lines with an error band. */
export function BandChart({ data, format, height = 220, label }: { data: Row[]; format: Fmt; height?: number; label: string }) {
  const s: Series[] = [{ key: 'actual', name: 'Actual', color: 'var(--s1)' }, { key: 'forecast', name: 'Forecast', color: 'var(--s1)' }]
  return (
    <div role="img" aria-label={label}>
      <Key items={[{ name: 'Actual', color: 'var(--s1)' }, { name: 'Forecast', color: 'var(--s1)', dash: true }, { name: '80% of past errors', color: 'color-mix(in oklab, var(--s1) 25%, var(--panel))' }]} />
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
          {grid}<XAxis dataKey="label" {...axis} axisLine={{ stroke: 'var(--line-strong)' }} minTickGap={28} tickMargin={6} /><YAxis {...axis} width={52} tickFormatter={(v: number) => format(v)} />
          <Tooltip content={tipFor(s, format)} cursor={{ stroke: 'var(--line-strong)' }} isAnimationActive={false} />
          <Area dataKey="band" stroke="none" fill="var(--s1)" fillOpacity={0.16} isAnimationActive={false} />
          <Line dataKey="actual" stroke="var(--s1)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" stroke="var(--s1)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function GroupBars({ data, series, format = num, height = 220, x = 'label', refs = [], label }: { data: Row[]; series: Series[]; format?: Fmt; height?: number; x?: string; refs?: Ref[]; label: string }) {
  return <TimeChart data={data} x={x} series={series.map((s) => ({ ...s, kind: 'bar' as const }))} format={format} height={height} refs={refs} label={label} />
}

/** Pareto on one axis: each bar is a share of the total and the line is the running share. */
export function Pareto({ data, format, height = 260, onPick, picked }: { data: { key: string; label: string; value: number }[]; format: Fmt; height?: number; onPick?: (k: string) => void; picked?: string | null }) {
  const total = data.reduce((n, d) => n + d.value, 0) || 1
  let run = 0
  const rows = data.map((d) => ({ ...d, share: (d.value / total) * 100, cum: ((run += d.value) / total) * 100 }))
  return (
    <div role="img" aria-label={`Pareto chart. ${rows.map((r) => `${r.label} ${num(r.share)}%`).join(', ')}`}>
      <Key items={[{ name: 'Share of total', color: 'var(--s1)' }, { name: 'Running total', color: 'var(--mute)' }, { name: '80%', color: 'var(--mute)', dash: true }]} />
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
          {grid}
          <XAxis dataKey="label" {...axis} interval={0} height={50} axisLine={{ stroke: 'var(--line-strong)' }} tick={({ x, y, payload }: { x: number | string; y: number | string; payload: { value: string } }) => { const w = String(payload.value).split(' '), lines = w.reduce<string[]>((l, p) => { const e = l.at(-1); if (e !== undefined && (e + ' ' + p).length < 13) l[l.length - 1] = `${e} ${p}`; else l.push(p); return l }, []).slice(0, 3); return <text x={x} y={Number(y) + 4} textAnchor="middle" fontSize={12} fill="var(--mute)">{lines.map((l, i) => <tspan key={i} x={x} dy={i ? 14 : 8}>{l}</tspan>)}</text> }} />
          <YAxis {...axis} width={44} domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={(v: number) => `${v}%`} />
          <Tooltip cursor={{ fill: 'var(--raise)' }} isAnimationActive={false} content={({ active, payload }: TipArgs) => { const r = payload?.[0]?.payload as (typeof rows)[number] | undefined; return active && r ? <TipBox title={r.label} rows={[{ name: 'Amount', value: format(r.value) }, { name: 'Share', value: `${num(r.share, 1)}%` }, { name: 'Running total', value: `${num(r.cum, 1)}%` }]} /> : null }} />
          <ReferenceLine y={80} stroke="var(--mute)" strokeDasharray="6 4" />
          <Bar dataKey="share" maxBarSize={44} radius={[3, 3, 0, 0]} isAnimationActive={false} onClick={(_: unknown, i: number) => onPick?.(rows[i]!.key)} cursor={onPick ? 'pointer' : undefined}>{rows.map((r) => <Cell key={r.key} fill="var(--s1)" fillOpacity={picked && picked !== r.key ? 0.35 : 1} />)}</Bar>
          <Line dataKey="cum" stroke="var(--mute)" strokeWidth={2} dot={{ r: 3.5, fill: 'var(--mute)', stroke: 'var(--panel)', strokeWidth: 2 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function Dots({ data, xName, yName, xf, yf, fit, height = 240, label }: { data: { x: number; y: number; name: string; color?: string }[]; xName: string; yName: string; xf: Fmt; yf: Fmt; fit?: { slope: number; intercept: number } | null; height?: number; label: string }) {
  const xs = data.map((d) => d.x), lo = Math.min(...xs), hi = Math.max(...xs)
  return (
    <div role="img" aria-label={label}>
      <p className="text-xs text-mute">{yName}</p>
      <ResponsiveContainer width="100%" height={height}>
        <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid stroke="var(--line)" /><XAxis type="number" dataKey="x" {...axis} domain={['auto', 'auto']} tickFormatter={(v: number) => xf(v)} axisLine={{ stroke: 'var(--line-strong)' }} label={{ value: xName, position: 'insideBottom', offset: -12, fill: 'var(--mute)', fontSize: 12 }} />
          <YAxis type="number" dataKey="y" {...axis} width={52} domain={['auto', 'auto']} tickFormatter={(v: number) => yf(v)} />
          <Tooltip isAnimationActive={false} cursor={false} content={({ active, payload }: TipArgs) => { const d = payload?.[0]?.payload as unknown as (typeof data)[number] | undefined; return active && d ? <TipBox title={d.name} rows={[{ name: xName, value: xf(d.x) }, { name: yName, value: yf(d.y) }]} /> : null }} />
          {fit && <ReferenceLine segment={[{ x: lo, y: fit.intercept + fit.slope * lo }, { x: hi, y: fit.intercept + fit.slope * hi }]} stroke="var(--mute)" strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />}
          <Scatter data={data} isAnimationActive={false} fill="var(--s1)" stroke="var(--panel)" strokeWidth={1.5}>{data.map((d, i) => <Cell key={i} fill={d.color ?? 'var(--s1)'} />)}</Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal bars with the value at the tip. Plain HTML, so long names wrap instead of clipping. */
export function HBars({ rows, format, max, color = 'var(--s1)', onPick, mark }: { rows: { key: string; label: string; value: number; note?: string; color?: string }[]; format: Fmt; max?: number; color?: string; onPick?: (k: string) => void; mark?: { value: number; label: string } }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), mark?.value ?? 0, 1e-9)
  return (
    <div>
      {mark && <Key items={[{ name: `${mark.label} ${format(mark.value)}`, color: 'var(--mute)', dash: true }]} />}
      <ul className="flex flex-col gap-0.5">{rows.map((r) => {
        const inner = <><span className="flex items-baseline justify-between gap-3"><span>{r.label}</span><span className="num shrink-0 font-medium">{format(r.value)}</span></span><span className="relative mt-1.5 block h-2 rounded-full bg-raise"><span className="fill absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(0.5, (r.value / top) * 100)}%`, background: r.color ?? color }} />{mark && <span className="absolute -inset-y-0.5 border-l-2 border-dashed border-mute" style={{ left: `${(mark.value / top) * 100}%` }} />}</span>{r.note && <span className="mt-0.5 block text-xs text-mute">{r.note}</span>}</>
        return <li key={r.key}>{onPick ? <button type="button" onClick={() => onPick(r.key)} className="-mx-2 block w-[calc(100%+16px)] rounded-md px-2 py-1.5 text-left hover:bg-raise">{inner}</button> : <div className="py-1.5">{inner}</div>}</li>
      })}</ul>
    </div>
  )
}

const STEPS = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e']
export function Heatmap({ grid: g, unit, rowNames, colNames }: { grid: (number | null)[][]; unit: string; rowNames: string[]; colNames: string[] }) {
  const v = g.flat().filter((x): x is number => x !== null), lo = Math.min(...v), hi = Math.max(...v)
  const step = (x: number) => STEPS[Math.min(6, Math.floor(((x - lo) / (hi - lo || 1)) * 7))]!
  return (
    <div>
      <div className="overflow-x-auto"><div className="grid min-w-[560px] gap-px" style={{ gridTemplateColumns: `34px repeat(${colNames.length}, minmax(0,1fr))` }}>
        {g.map((row, i) => [<span key={`r${i}`} className="self-center text-xs text-mute">{rowNames[i]}</span>, ...row.map((x, j) => <span key={`${i}-${j}`} className="h-6 first:rounded-l hover:outline-2 hover:outline-ink" style={{ background: x === null ? 'var(--raise)' : step(x) }} title={`${rowNames[i]} ${colNames[j]}: ${x === null ? 'not in the selected period' : `${num(x)} ${unit}`}`} />)])}
        <span />{colNames.map((c, j) => <span key={c} className="num pt-1 text-center text-xs text-mute">{j % 3 === 0 ? c.slice(0, 2) : ''}</span>)}
      </div></div>
      <div className="num mt-2 flex items-center gap-2 text-xs text-mute">{num(lo)} {unit}<span className="flex">{STEPS.map((c) => <span key={c} className="h-2.5 w-6" style={{ background: c }} />)}</span>{num(hi)} {unit}</div>
    </div>
  )
}
