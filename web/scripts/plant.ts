/**
 * Runs the simulated plant against the API, as a stand-in for real machines: npm run plant
 * API_URL (http://localhost:8000), FP_INGEST_KEY (local-ingest-key), SECONDS_PER_HOUR (5), HOURS (no limit)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ingestHour } from '../src/lib/pipeline'
import { Plant, type PlantState } from '../src/lib/plant'
import type { Dataset } from '../src/lib/types'

const { API_URL = 'http://localhost:8000', FP_INGEST_KEY = 'local-ingest-key', SECONDS_PER_HOUR = '5', HOURS = 'Infinity', STATE_FILE = '.plant-state.json' } = process.env
async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${API_URL}/api/v1/ingest/${path}`, { method: body ? 'POST' : 'GET', headers: { 'X-Ingest-Key': FP_INGEST_KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}
let ds = await call<Dataset>('plant')
const saved = existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, 'utf8')) as { hours: number; state: PlantState }) : null
const plant = new Plant(ds, saved?.hours === ds.meta.hours ? saved.state : undefined)
console.log(`Plant connected at ${ds.meta.clock}. One plant hour every ${SECONDS_PER_HOUR} s.`)
for (let i = 0; i < Number(HOURS); i++) {
  const todo = await call<Pick<Dataset, 'workOrders' | 'decisions'>>('instructions')
  ds.workOrders = todo.workOrders
  ds.decisions = todo.decisions
  const report = plant.step(ds)
  await call('hour', report)
  ds = ingestHour(ds, report)
  writeFileSync(STATE_FILE, JSON.stringify({ hours: ds.meta.hours, state: plant.s }))
  await new Promise((done) => setTimeout(done, Number(SECONDS_PER_HOUR) * 1000))
}
