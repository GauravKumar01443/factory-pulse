/** The web client and the API compute KPIs separately. This holds them to the same answers. */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildIndex, forecastEnergy, kpis } from '../src/lib/analytics'
import type { Assumptions, Dataset } from '../src/lib/types'

const ref = '../backend/artifacts/kpi_reference.json'
const ds = JSON.parse(readFileSync('../backend/artifacts/dataset.json', 'utf8')) as Dataset
const ix = buildIndex(ds), a = Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions

describe.skipIf(!existsSync(ref))('API parity', () => {
  const cases = JSON.parse(readFileSync(ref, 'utf8')) as { scope: { factory: string; line: string | null; machine: string | null; from: number; to: number }; kpis: Record<string, number | null> }[]
  it.each(cases)('$scope', ({ scope, kpis: want }) => {
    const got = kpis(ix, { ...scope, shift: null }, a) as unknown as Record<string, number | null>
    for (const [key, v] of Object.entries(want)) v === null ? expect(got[key]).toBeNull() : expect(got[key]!, key).toBeCloseTo(v, 4)
  })
})
it('forecasts within a sensible error on past weeks', () => {
  const f = forecastEnergy(ix, { factory: 'F1', line: null, machine: null, shift: null, from: 0, to: 90 })
  expect(f.mape).toBeLessThan(0.1)
  f.points.forEach((p) => expect(p.low <= p.kwh && p.kwh <= p.high).toBe(true))
})
