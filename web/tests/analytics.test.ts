import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bottleneck, buildIndex, byLine, CATEGORIES, defects, energy, explainOee, kpis, losses, lossTree, previous, reliability, segmentsIn, trend } from '../src/lib/analytics'
import { financials, NO_LEVERS, simulate } from '../src/lib/business'
import { addOperatingHours, machineHealth } from '../src/lib/health'
import { recommendations } from '../src/lib/recommend'
import type { Assumptions, Dataset, Scope } from '../src/lib/types'

const ds = JSON.parse(readFileSync('../backend/artifacts/dataset.json', 'utf8')) as Dataset
const ix = buildIndex(ds)
const a = Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions
const all: Scope = { factory: 'F1', line: null, machine: null, shift: null, from: 61, to: 90 }
const near = (x: number, y: number) => expect(Math.abs(x - y)).toBeLessThan(1e-6 * Math.max(1, Math.abs(y)))

describe('KPIs', () => {
  const k = kpis(ix, all, a)
  it('multiplies to OEE', () => near(k.oee!, k.availability! * k.performance! * k.quality!))
  it('adds up across lines, shifts and days', () => {
    for (const parts of [byLine(ix, all, a).map((x) => x.k), [0, 1, 2].map((shift) => kpis(ix, { ...all, shift }, a)), trend(ix, all, a)])
      for (const f of ['output', 'energyKwh', 'unplannedMinutes', 'plannedMinutes', 'maintenanceCostSek', 'rejects'] as const)
        near(parts.reduce((n, p) => n + p[f], 0), k[f])
  })
  it('has every lost minute explained by an event, under every filter', () => {
    for (const s of [all, { ...all, line: 'L2' }, { ...all, line: 'L1', machine: 'M-104' }, { ...all, shift: 2 }, { ...all, line: 'L2', machine: 'M-206' }]) {
      const b = kpis(ix, s, a).byCategory, l = losses(ix, s, a, 'category')
      for (const c of CATEGORIES) expect(l.find((x) => x.key === c.key)?.minutes ?? 0).toBe(b[c.key])
    }
  })
  it('splits scheduled time without a remainder', () => near(lossTree(k).reduce((n, x) => n + x.minutes, 0), k.ppt))
  it('explains the whole OEE change', () => {
    const e = explainOee(k, kpis(ix, previous(ix, all)!, a))!
    near(e.availability + e.performance + e.quality, e.delta)
  })
  it('counts defects once', () => expect(defects(ix, all, 'type').reduce((n, d) => n + d.qty, 0)).toBe(k.rejects))
  it('returns blanks, not zeros, for a closed day', () => {
    const sunday = trend(ix, all, a).find((p) => p.date.getUTCDay() === 0)!
    expect(sunday.oee).toBeNull()
    expect(sunday.energyKwh).toBeGreaterThan(0)
  })
  it('keeps peak at or above the average load', () => { const e = energy(ix, all); expect(e.peak).toBeGreaterThan(e.total / e.series.length) })
  it('derives MTBF and MTTR from the same events', () => {
    const r = reliability(ix, all), stops = segmentsIn(ix, all).filter((g) => g.event.category === 'breakdown')
    near(r.mttrMinutes! * r.events, stops.reduce((n, g) => n + g.minutes, 0))
  })
  it('names the slowest station as bottleneck', () => { const b = bottleneck(ix, all, 'L1'); expect(Math.min(...b.stations.map((x) => x.capacity))).toBe(b.worst.capacity) })
})

describe('health', () => {
  it('flags M-104 as critical and asks for action within 24 hours', () => {
    const h = machineHealth(ix, ix.machine.get('M-104')!)
    expect([h.state, h.next.label, h.mode!.key]).toEqual(['critical', 'Within 24 h', 'bearing_wear'])
  })
  it('skips closed shifts when counting operating hours', () => {
    expect(addOperatingHours(ix, 8)).toBe('2026-12-19T14:00') // Saturday morning shift
    expect(addOperatingHours(ix, 9)).toBe('2026-12-21T07:00') // the ninth hour is worked on Monday
  })
})

describe('business case', () => {
  it('changes nothing when no lever is moved', () => {
    const r = simulate(ix, all, a, NO_LEVERS)
    for (const f of Object.keys(r.now) as (keyof typeof r.now)[]) near(r.then[f], r.now[f])
    expect(r.extraUnits).toBe(0)
  })
  it('improves steadily and never passes 100%', () => {
    const at = (x: number) => simulate(ix, all, a, { unplanned: x, changeover: x, speed: x, rejects: x, closedLoad: x }).then
    expect(at(0.3).oee).toBeGreaterThan(at(0.1).oee)
    expect(at(1).oee).toBeLessThanOrEqual(1)
    expect(at(0.3).operatingCost).toBeLessThan(at(0).operatingCost)
  })
  it('prices downtime in proportion to pass-through for machine stops', () => {
    const s = { ...all, line: 'L1', machine: 'M-206' as string | null }
    s.line = 'L2'
    near(losses(ix, s, { ...a, passThrough: 0.9 }, 'category').reduce((n, l) => n + l.cost, 0), 2 * losses(ix, s, a, 'category').reduce((n, l) => n + l.cost, 0))
  })
  it('gives a ROI that breaks even when cost equals benefit', () => {
    const f = financials(ix, all, a)
    near(financials(ix, all, { ...a, programmeCostSekPerYear: f.annual.benefit }).roi!, 0)
  })
})

describe('recommendations', () => {
  const r = recommendations(ix, all, a)
  it('leads with the critical machine', () => expect(r[0]!.key).toBe('risk-M-104'))
  it('finds the problems built into the demo plant', () => {
    const keys = r.map((x) => x.key)
    for (const k of ['risk-M-203', 'air-M-206', 'changeover-L2', 'material-L3', 'idle-F1']) expect(keys).toContain(k)
  })
  it('always carries evidence, a method and a positive value', () => r.forEach((x) => { expect(x.evidence.length).toBeGreaterThan(0); expect(x.method).toBeTruthy(); expect(x.valueSek).toBeGreaterThan(0) }))
})
