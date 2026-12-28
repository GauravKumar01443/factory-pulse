/** Writes 80 hours of plant reports that both pipelines replay in the parity test: npm run reports */
import { readFileSync, writeFileSync } from 'node:fs'
import { ingestHour } from '../src/lib/pipeline'
import { Plant } from '../src/lib/plant'
import type { Dataset } from '../src/lib/types'

let ds = JSON.parse(readFileSync('../backend/artifacts/dataset.json', 'utf8')) as Dataset
const plant = new Plant(ds), out = []
for (let i = 0; i < 80; i++) {
  const r = plant.step(ds)
  for (const v of Object.values(r.readings)) for (const k of ['vib', 'temp', 'pres', 'cur', 'kw'] as const) if (v[k] !== null) v[k] = Math.round(v[k]! * 1e4) / 1e4
  out.push(r)
  ds = ingestHour(ds, r)
}
writeFileSync('../backend/artifacts/live_reports.json', JSON.stringify(out))
