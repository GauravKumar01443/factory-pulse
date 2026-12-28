import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildIndex, kpis, losses } from '../src/lib/analytics'
import { ask, detect, SUGGESTED, type Ctx } from '../src/lib/assistant'
import { pct } from '../src/lib/format'
import { buildReport, REPORTS, reportCsv, reportPdf, toCsv } from '../src/lib/report'
import type { Assumptions, Dataset } from '../src/lib/types'

const ds = JSON.parse(readFileSync('../backend/artifacts/dataset.json', 'utf8')) as Dataset
const ix = buildIndex(ds), a = Object.fromEntries(Object.entries(ds.assumptions).map(([k, v]) => [k, v.value])) as Assumptions
const c: Ctx = { ix, a, alerts: ds.alerts, orders: ds.workOrders, scope: { factory: 'F1', line: null, machine: null, shift: null, from: 61, to: 90 } }

describe('assistant', () => {
  it.each([
    [SUGGESTED[0]!, 'risk'], [SUGGESTED[1]!, 'oee'], ['Why has OEE declined this week?', 'oee'], [SUGGESTED[2]!, 'energy'], [SUGGESTED[3]!, 'downtime'], [SUGGESTED[4]!, 'savings'],
    ['How much money could we save through energy optimization?', 'savings'], [SUGGESTED[5]!, 'urgent'], ['Which machines require immediate maintenance?', 'urgent'], [SUGGESTED[6]!, 'priorities'],
    ['What operational improvements should management prioritize?', 'priorities'], ['Which shift performs worst?', 'shift'], ['what is our scrap rate', 'quality'], ['Where is the bottleneck on line 3?', 'bottleneck'], ['when was our peak load', 'peak'],
  ])('%s', (q, intent) => expect(ask(q, c)!.intent).toBe(intent))
  it('declines what it cannot analyse', () => { for (const q of ['Who won the match?', 'write me a poem', 'hello']) expect(ask(q, c)).toBeNull() })
  it('says so when a machine does not exist', () => expect(ask('How is M-999?', c)!.headline).toContain('no machine M-999'))
  it('answers with the same numbers the pages show', () => {
    const week = { ...c.scope, from: 84 }
    expect(ask('Why has OEE declined this week?', c)!.headline).toContain(pct(kpis(ix, week, a).oee))
    expect(ask('What are the major causes of downtime?', c)!.headline).toContain(losses(ix, c.scope, a, 'category')[0]!.label)
  })
  it('narrows to the line or machine named', () => {
    expect(ask('energy use of line 2', c)!.headline).toContain('Line 2')
    expect(ask('Tell me about M-104', c)!.headline).toContain('critical')
  })
  it('needs a real match', () => expect(detect('what is the weather')).toBeNull())
})

describe('reports', () => {
  it.each(REPORTS.map((r) => r.id))('%s builds, exports CSV and renders PDF', async (id) => {
    const r = buildReport(id, c.scope, ix, a)
    expect(r.sections.length).toBeGreaterThan(1)
    for (const s of r.sections) s.table?.rows.forEach((row) => expect(row).toHaveLength(s.table!.cols.length))
    expect(JSON.stringify(r)).not.toMatch(/NaN|undefined|Infinity/)
    expect(reportCsv(r)).toContain('Demo data')
    const pdf = await reportPdf(r)
    expect(pdf.size).toBeGreaterThan(3000)
  })
  it('keeps text from being read as a formula', () => expect(toCsv([['=1+1', '−3.2%', 'a,b']])).toBe("\ufeff'=1+1,−3.2%,\"a,b\""))
})
