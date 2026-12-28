const nf = (d: number) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d })
const cache = new Map<number, Intl.NumberFormat>()
const fmt = (v: number, d: number) => {
  let f = cache.get(d)
  if (!f) cache.set(d, (f = nf(d)))
  return f.format(Object.is(v, -0) ? 0 : v)
}
type N = number | null | undefined
const bad = (v: N): v is null | undefined => v == null || !Number.isFinite(v)

export const num = (v: N, d = 0) => (bad(v) ? '–' : fmt(v, d))
export const pct = (v: N, d = 1) => (bad(v) ? '–' : `${fmt(v * 100, d)}%`)
export const compact = (v: N) => {
  if (bad(v)) return '–'
  const a = Math.abs(v)
  if (a >= 1e6) return `${fmt(v / 1e6, a >= 1e7 ? 1 : 2)}M`
  if (a >= 1e4) return `${fmt(v / 1e3, a >= 1e5 ? 0 : 1)}k`
  return fmt(v, 0)
}
export const sek = (v: N) => (bad(v) ? '–' : `SEK ${compact(v)}`)
export const kwh = (v: N) => (bad(v) ? '–' : Math.abs(v) >= 1e4 ? `${fmt(v / 1000, 1)} MWh` : `${fmt(v, 0)} kWh`)
export const hours = (minutes: N, d = 1) => (bad(minutes) ? '–' : `${fmt(minutes / 60, d)} h`)
export const signed = (v: number, f: (x: number) => string) => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v))

/** Plant time is stored without a zone. Parsing it as UTC keeps it independent of the viewer's zone. */
export const plantDate = (iso: string) => new Date(`${iso}:00Z`)
const df = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o })
const DAY = df({ day: 'numeric', month: 'short' })
const DAYW = df({ weekday: 'short', day: 'numeric', month: 'short' })
const STAMP = df({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const fmtDay = (d: Date) => DAY.format(d)
export const fmtDayLong = (d: Date) => DAYW.format(d)
export const stamp = (iso: string | null) => (iso ? STAMP.format(plantDate(iso)) : '–')
export const toIso = (d: Date) => d.toISOString().slice(0, 16)
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
