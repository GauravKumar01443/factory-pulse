/** Scores a machine from its hourly telemetry. Mirrors backend/app/scoring.py; tests/live.test.ts keeps them equal. */
import type { Dataset, Machine, Prediction, SensorKind } from './types'

const WINDOW = 24, LOOKBACK = 72
const SPAN: Record<SensorKind, number> = { vib: 180, temp: 20, pres: 20, cur: 20 }
const KINDS: SensorKind[] = ['vib', 'temp', 'pres', 'cur']
export type Score = Pick<Prediction, 'rulLow' | 'rulHigh' | 'features' | 'contributions' | 'mode'> & { prob: number; health: number; rul: number }

export function features(ds: Dataset, m: Machine, start: number, end: number, since: number): number[] {
  const tel = ds.telemetry[m.id]!, scale = ds.meta.scale, base = m.baseline, hours: number[] = []
  for (let h = end - 1; h >= start && hours.length < WINDOW + LOOKBACK; h--) if (tel.cur![h]! / scale.cur >= base.cur! * 0.8) hours.push(h)
  hours.reverse()
  if (!hours.length) return [0, 0, 0, 0, 0, 0, since]
  const now = hours.length - 1, was = Math.max(0, now - LOOKBACK)
  const level = (k: SensorKind, last: number) => { const rows = hours.slice(Math.max(0, last + 1 - WINDOW), last + 1); return rows.reduce((n, h) => n + tel[k]![h]!, 0) / rows.length / scale[k] }
  const vib = (level('vib', now) / base.vib! - 1) * 100, vib0 = (level('vib', was) / base.vib! - 1) * 100, temp = level('temp', now) - base.temp!, temp0 = level('temp', was) - base.temp!
  return [vib, vib - vib0, temp, temp - temp0, base.pres === null ? 0 : (1 - level('pres', now) / base.pres) * 100, (level('cur', now) / base.cur! - 1) * 100, since]
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d
const clip = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
export function score(x: number[], m: Machine, ds: Dataset): Score {
  const p = ds.modelCard.params, contrib = x.map((v, i) => ((v - p.mean[i]!) / p.scale[i]!) * p.coef[i]!)
  const risk = 1 / (1 + Math.exp(-(p.intercept + contrib.reduce((a, b) => a + b, 0))))
  const inputs = [...[0, 2, 4, 5].map((i) => Math.sqrt(Math.max(x[i]!, 0))), ...[1, 3].map((i) => clip(x[i]!, -20, 120) / 20), x[6]! / 400]
  const log = inputs.reduce((n, v, i) => n + v * p.rulCoef[i]!, p.rulIntercept), life = (extra: number) => Math.trunc(clip(Math.exp(log + extra) - 10, 0, p.rulCap))
  const used = KINDS.filter((k) => m.baseline[k] !== null), w = ds.meta.healthWeights, raw = { vib: x[0]!, temp: x[2]!, pres: x[4]!, cur: x[5]! }
  const sev = (k: SensorKind) => clip(raw[k] / SPAN[k], 0, 1), mean = used.reduce((n, k) => n + sev(k) * w[k], 0) / used.reduce((n, k) => n + w[k], 0)
  return {
    prob: round(risk, 4), health: round(100 * (1 - 0.6 * Math.max(...used.map(sev)) - 0.4 * mean), 1), rul: life(0), rulLow: life(p.rulBand[0]), rulHigh: life(p.rulBand[1]),
    features: x.map((v) => round(v, 2)), contributions: contrib.map((v) => round(v, 3)), mode: likelyMode(x, risk, ds),
  }
}
function likelyMode(x: number[], risk: number, ds: Dataset): Prediction['mode'] {
  if (risk < 0.15) return null
  const v = [x[0]! / 100, x[2]! / 20, Math.max(x[4]!, 0) / 20, Math.max(x[5]!, 0) / 20]
  let best: { key: string; match: number } | null = null
  for (const [key, spec] of Object.entries(ds.failureModes)) {
    const nu = Math.hypot(...spec.signature), nv = Math.hypot(...v)
    if (!nu || !nv) continue
    const c = v.reduce((n, a, i) => n + a * spec.signature[i]!, 0) / (nu * nv)
    if (!best || c > best.match) best = { key, match: c }
  }
  return best && { key: best.key, match: round(best.match, 2) }
}
