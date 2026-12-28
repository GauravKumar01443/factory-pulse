/**
 * The operations assistant. It maps a question to one of a fixed set of analyses, runs that analysis on the
 * dataset, and phrases the result. It never generates figures, so every number can be traced to a page.
 */
import { bottleneck, byLine, byMachine, byShift, categoryLabel, defects, downtimeCost, energy, explainOee, kpis, linesIn, losses, machinesIn, previous, reliability, type Index } from './analytics'
import { financials } from './business'
import { cap, fmtDayLong, hours, kwh, num, pct, plural, sek, signed, stamp } from './format'
import { HEALTH_LABEL, machineHealth, RISK_WARNING } from './health'
import { failureCost, periodLabel, recommendations, type Evidence, type Recommendation } from './recommend'
import type { Alert, Assumptions, Scope, WorkOrder } from './types'

export type Ctx = { ix: Index; scope: Scope; a: Assumptions; alerts: Alert[]; orders: WorkOrder[] }
export type Answer = {
  intent: string; headline: string; explanation: string[]
  table?: { cols: string[]; rows: string[][] }
  actions: { text: string; machine?: string }[]
  impact?: string; evidence: Evidence[]; basis: string; link: { hash: string; label: string }
}

export const SUGGESTED = [
  'Which machine has the highest failure risk?',
  'Why has OEE changed this week?',
  'Which production line consumes the most energy?',
  'What are the major causes of downtime?',
  'How much could we save through energy optimization?',
  'Which machines need immediate maintenance?',
  'What should management prioritize?',
]

const INTENTS: { id: string; words: [RegExp, number][] }[] = [
  { id: 'risk', words: [[/\brisk/, 3], [/\bfail(ure|ing|s)?\b/, 3], [/break ?down next|about to/, 2], [/highest|most likely|worst/, 1]] },
  { id: 'urgent', words: [[/\bmaintenance\b/, 2], [/\b(immediate|urgent|now|needs?|require|service|overdue|due)\b/, 2], [/\b(repair|inspect)/, 2]] },
  { id: 'oee', words: [[/\boee\b|effectiveness/, 4], [/\b(why|declin|drop|fall|chang|improv|increase|decrease)/, 1], [/\befficien/, 2]] },
  { id: 'energy', words: [[/\benergy|electric|power|kwh|consum/, 3], [/\bline|most|which|highest/, 1]] },
  { id: 'savings', words: [[/\bsav(e|ing|ings)\b/, 4], [/\benergy|optimi[sz]/, 2], [/\bmoney|cost/, 1]] },
  { id: 'carbon', words: [[/\bcarbon|co2|emission|footprint|climate/, 6]] },
  { id: 'peak', words: [[/\bpeak|demand charge|load\b/, 5]] },
  { id: 'downtime', words: [[/\bdowntime|stopp|stops?\b|pareto|standstill/, 4], [/\bcauses?|reasons?|why|major/, 1], [/\bmtbf|mttr|breakdowns?/, 4]] },
  { id: 'quality', words: [[/\bdefect|scrap|reject|quality/, 5]] },
  { id: 'bottleneck', words: [[/\bbottleneck|constraint|slowest|pace/, 6]] },
  { id: 'output', words: [[/\boutput|production volume|target|units|produce|throughput/, 4], [/\bproduction\b/, 1]] },
  { id: 'shift', words: [[/\bshifts?\b|night|evening|morning/, 5]] },
  { id: 'cost', words: [[/\bcosts?|financial|roi|money|business case/, 3]] },
  { id: 'priorities', words: [[/\bpriorit|focus|improvements?|management|recommend|should (we|i|management)/, 4]] },
  { id: 'alerts', words: [[/\balerts?|alarm|notification/, 5]] },
  { id: 'orders', words: [[/\bwork ?orders?|jobs?\b/, 5]] },
  { id: 'status', words: [[/\bstatus|overview|summary|how (is|are)|doing/, 2]] },
]

/** Reads time words, a line or a machine out of the question and narrows the scope to match. */
export function readScope(q: string, c: Ctx): { scope: Scope; notes: string[]; machine: string | null } {
  const last = c.ix.ds.meta.days - 1, scope = { ...c.scope }, notes: string[] = []
  const span = /last (\d{1,2}) days/.exec(q)
  const days = span ? Number(span[1]) : /\b(this|last|past) week\b/.test(q) ? 7 : /\b(this|last|past) month\b/.test(q) ? 30 : /\b(today|yesterday)\b/.test(q) ? 1 : null
  if (days) {
    const shift = /\blast week\b/.test(q) ? 7 : 0
    scope.to = last - shift
    scope.from = Math.max(0, scope.to - days + 1)
  }
  const m = /\bm-?\s?(\d{3})\b/.exec(q), id = m ? `M-${m[1]}` : null
  const machine = id && c.ix.machine.has(id) ? id : null
  if (id && !machine) notes.push(`There is no machine ${id} in this plant.`)
  if (machine) {
    const x = c.ix.machine.get(machine)!
    Object.assign(scope, { machine, line: x.line, factory: c.ix.line.get(x.line)!.factory })
  } else {
    const l = /\bline (\d)\b/.exec(q), line = l ? c.ix.line.get(`L${l[1]}`) : null
    if (line) Object.assign(scope, { line: line.id, machine: null, factory: line.factory })
    else if (l) notes.push(`There is no line ${l[1]}.`)
  }
  return { scope, notes, machine }
}

export function detect(q: string): string | null {
  const scored = INTENTS.map((i) => ({ id: i.id, n: i.words.reduce((n, [re, w]) => n + (re.test(q) ? w : 0), 0) })).sort((a, b) => b.n - a.n)
  return scored[0]!.n >= 3 ? scored[0]!.id : null
}

export function ask(question: string, c: Ctx): Answer | null {
  const q = question.toLowerCase().trim(), { scope: s, notes, machine } = readScope(q, c)
  let intent = detect(q)
  if (machine && (!intent || ['risk', 'urgent', 'status', 'priorities'].includes(intent))) intent = 'machine'
  if (!intent) return notes.length ? { intent: 'none', headline: notes[0]!, explanation: ['Machines run from M-101 upward; use the search box to find one.'], actions: [], evidence: [], basis: '', link: { hash: 'maintenance', label: 'Open machine list' } } : null
  const { ix, a } = c, k = kpis(ix, s, a), prev = previous(s), before = prev ? kpis(ix, prev, a) : null
  const where = s.machine ?? (s.line ? ix.line.get(s.line)!.name : ix.ds.factories.find((f) => f.id === s.factory)!.short)
  const basis = `${where}, ${periodLabel(ix, s)}${s.shift === null ? '' : `, ${ix.ds.meta.shifts[s.shift]!.name.toLowerCase()} shift`}${prev ? `. Compared with ${periodLabel(ix, prev)}` : ''}.`
  const make = (x: Omit<Answer, 'intent' | 'basis'> & { basis?: string }): Answer => ({ intent: intent!, basis, ...x, explanation: [...notes, ...x.explanation] })
  const healths = machinesIn(ix, { ...s, machine: null }).map((m) => machineHealth(ix, m)).sort((x, y) => y.risk - x.risk)
  const modelBasis = `Latest sensor readings at ${stamp(ix.ds.meta.clock)}, scored by ${ix.ds.modelCard.version}. The model was trained and tested on simulated machines.`
  const change = (now: number | null, was: number | null | undefined, f: (n: number) => string) => (now === null || was == null ? 'no earlier period to compare' : signed(now - was, f))
  const pts = (n: number) => `${num(n * 100, 1)} pts`

  switch (intent) {
    case 'risk': {
      const top = healths[0]!, cost = failureCost(ix, top.machine.id, a), card = ix.ds.modelCard, p = ix.ds.predictions[top.machine.id]!
      const drivers = card.features.map((f, i) => ({ f, v: p.features[i]!, w: p.contributions[i]! })).filter((d) => d.w > 0.3).sort((x, y) => y.w - x.w).slice(0, 3)
      return make({
        headline: `${top.machine.id} (${top.machine.name}) has the highest failure risk: ${pct(top.risk, 0)} within ${card.horizonHours} operating hours.`,
        explanation: [
          drivers.length ? `The risk is driven by ${drivers.map((d) => `${d.f.label.toLowerCase()} (${num(d.v, 1)} ${d.f.unit})`).join(', ')}.` : 'No single sensor stands out.',
          `${top.mode ? `The pattern matches ${top.mode.label.toLowerCase()}. ` : ''}Estimated remaining life is ${top.rul} operating hours, with a likely range of ${top.rulLow} to ${top.rulHigh}.`,
        ],
        table: { cols: ['Machine', 'Risk', 'Health', 'Remaining life', 'State'], rows: healths.slice(0, 5).map((h) => [`${h.machine.id} ${h.machine.name}`, pct(h.risk, 0), num(h.health), h.capped ? '400+ h' : `${h.rul} h`, HEALTH_LABEL[h.state]]) },
        actions: [{ text: top.mode?.action ?? 'Inspect the machine.', machine: top.machine.id }],
        impact: `An average major failure here would cost about ${sek(cost.total)}: ${sek(cost.stop)} in lost output and ${sek(cost.repairPremium)} in unplanned repair premium.`,
        evidence: [{ label: 'Failure risk', value: pct(top.risk, 1) }, { label: 'Health score', value: `${num(top.health)} of 100` }], basis: modelBasis, link: { hash: `machine-${top.machine.id.toLowerCase()}`, label: `Open ${top.machine.id}` },
      })
    }
    case 'urgent': {
      const need = healths.filter((h) => h.risk >= RISK_WARNING || h.next.label === 'Overdue')
      return make({
        headline: need.length ? `${plural(need.length, 'machine')} ${need.length === 1 ? 'needs' : 'need'} attention now. Start with ${need[0]!.machine.id}.` : 'No machine needs immediate maintenance.',
        explanation: need.length ? [`${need.filter((h) => h.risk >= 0.6).length} at critical risk, ${need.filter((h) => h.risk >= RISK_WARNING && h.risk < 0.6).length} at raised risk, ${need.filter((h) => h.risk < RISK_WARNING).length} past the service interval with normal readings.`] : ['All risks are under 25% and all services are inside their interval.'],
        table: need.length ? { cols: ['Machine', 'Why', 'Do by', 'Open work order'], rows: need.map((h) => [`${h.machine.id} ${h.machine.name}`, h.risk >= RISK_WARNING ? `Risk ${pct(h.risk, 0)}` : h.next.reason, h.next.label === 'Overdue' ? 'Next open slot' : stamp(h.next.at), c.orders.find((o) => o.machine === h.machine.id && (o.status === 'open' || o.status === 'in_progress'))?.id ?? 'None']) } : undefined,
        actions: need.filter((h) => h.risk >= RISK_WARNING).map((h) => ({ text: `${h.machine.id}: ${h.mode?.action ?? 'Inspect.'}`, machine: h.machine.id })),
        evidence: [{ label: 'Machines checked', value: num(healths.length) }], basis: modelBasis, link: { hash: 'maintenance', label: 'Open predictive maintenance' },
      })
    }
    case 'machine': {
      const h = machineHealth(ix, ix.machine.get(machine!)!), rel = reliability(ix, s), rec = ix.ds.maintenance.filter((r) => r.machine === machine).at(-1)
      return make({
        headline: `${h.machine.id} (${h.machine.name}) is ${HEALTH_LABEL[h.state].toLowerCase()}, with a health score of ${num(h.health)} and a failure risk of ${pct(h.risk, 0)}.`,
        explanation: [
          h.mode ? `Its sensors match ${h.mode.label.toLowerCase()}. Estimated remaining life is ${h.rul} operating hours (${h.rulLow} to ${h.rulHigh}).` : 'Its sensors show no developing fault.',
          `It has run ${h.since} operating hours since its last service${rec ? `, on ${stamp(rec.at)}` : ''}. In this period it broke down ${plural(rel.events, 'time')}.`,
        ],
        actions: h.risk >= RISK_WARNING ? [{ text: h.mode?.action ?? 'Inspect the machine.', machine: h.machine.id }] : [],
        evidence: [{ label: 'Next maintenance', value: h.next.at ? `${stamp(h.next.at)}${h.next.label ? ` (${h.next.label.toLowerCase()})` : ''}` : h.next.label }, { label: 'MTBF', value: rel.mtbfHours ? `${num(rel.mtbfHours)} h` : 'No breakdowns' }, { label: 'Energy', value: kwh(k.energyKwh) }],
        link: { hash: `machine-${machine!.toLowerCase()}`, label: `Open ${machine}` },
      })
    }
    case 'oee': {
      if (k.oee === null) return make({ headline: `${where} has no OEE for this period.`, explanation: ['It was not scheduled, or it makes no units.'], actions: [], evidence: [], link: { hash: 'production', label: 'Open production' } })
      const x = before ? explainOee(k, before) : null
      if (!x || !prev) return make({ headline: `OEE is ${pct(k.oee)}.`, explanation: ['There is no earlier period of the same length to compare with. Pick a shorter date range.'], actions: [], evidence: [{ label: 'Availability', value: pct(k.availability) }, { label: 'Performance', value: pct(k.performance) }, { label: 'Quality', value: pct(k.quality) }], link: { hash: 'production', label: 'Open production' } })
      const parts = [['availability', x.availability], ['performance', x.performance], ['quality', x.quality]] as const
      const main = [...parts].sort((p, r) => (x.delta < 0 ? p[1] - r[1] : r[1] - p[1]))[0]!
      const lines = s.line ? [] : byLine(ix, s, a).map((l, i) => ({ l, d: (l.k.oee ?? 0) - (byLine(ix, prev, a)[i]!.k.oee ?? 0) })).sort((p, r) => p.d - r.d)
      const cat = losses(ix, s, a, 'category'), was = losses(ix, prev, a, 'category')
      const grew = cat.map((l) => ({ l, d: l.minutes - (was.find((w) => w.key === l.key)?.minutes ?? 0) })).sort((p, r) => r.d - p.d)
      const down = x.delta < 0
      return make({
        headline: Math.abs(x.delta) < 0.002 ? `OEE is steady at ${pct(k.oee)}.` : `OEE ${down ? 'fell' : 'rose'} ${pts(Math.abs(x.delta))} to ${pct(k.oee)}, mostly because of ${main[0]}.`,
        explanation: [
          `By factor: availability ${signed(x.availability, pts)}, performance ${signed(x.performance, pts)}, quality ${signed(x.quality, pts)}.`,
          ...(lines.length > 1 ? [`${lines[0]!.l.line.name} moved most downward (${signed(lines[0]!.d, pts)}), and ${lines.at(-1)!.l.line.name} did best (${signed(lines.at(-1)!.d, pts)}).`] : []),
          grew[0] && grew[0].d > 60 ? `${grew[0].l.label} added ${hours(grew[0].d)} of machine downtime against the period before.` : 'No downtime category grew by more than an hour.',
        ],
        table: lines.length ? { cols: ['Line', 'OEE', 'Change', 'Availability', 'Performance'], rows: lines.map(({ l, d }) => [l.line.name, pct(l.k.oee), signed(d, pts), pct(l.k.availability), pct(l.k.performance)]) } : undefined,
        actions: recommendations(ix, s, a).filter((r) => r.area === 'production').slice(0, 2).map((r) => ({ text: r.action })),
        impact: `Unplanned downtime in this period cost about ${sek(downtimeCost(ix, s, a))}.`,
        evidence: [{ label: 'OEE now', value: pct(k.oee) }, { label: 'OEE before', value: pct(before!.oee) }], link: { hash: 'production', label: 'Open production analytics' },
      })
    }
    case 'energy': {
      if (s.line || s.machine) {
        const top = byMachine(ix, { ...s, machine: null }, a).sort((x, y) => y.k.energyKwh - x.k.energyKwh)
        return make({
          headline: `${where} used ${kwh(k.energyKwh)}, costing ${sek(k.energyCostSek)}.`, explanation: [`That is ${change(k.energyKwh, before?.energyKwh, kwh)} against the period before.${s.machine ? '' : ` The largest load is ${top[0]!.machine.id} ${top[0]!.machine.name} at ${pct(top[0]!.k.energyKwh / k.energyKwh, 0)}.`}`],
          table: { cols: ['Machine', 'Energy', 'While closed'], rows: top.slice(0, 6).map((t) => [`${t.machine.id} ${t.machine.name}`, kwh(t.k.energyKwh), kwh(t.k.idleKwh)]) }, actions: [], evidence: [{ label: 'Drawn while closed', value: kwh(k.idleKwh) }], link: { hash: 'energy', label: 'Open energy' },
        })
      }
      const l = byLine(ix, s, a).sort((x, y) => y.k.energyKwh - x.k.energyKwh), t = l[0]!
      return make({
        headline: `${t.line.name} uses the most energy: ${kwh(t.k.energyKwh)}, or ${pct(t.k.energyKwh / k.energyKwh, 0)} of the plant.`,
        explanation: [`Per unit, ${[...l].sort((x, y) => (y.k.kwhPerUnit ?? 0) - (x.k.kwhPerUnit ?? 0))[0]!.line.name} is highest. Products differ between lines, so compare each line with its own history before drawing conclusions.`, `${kwh(k.idleKwh)} of the plant total was drawn while it was closed.`],
        table: { cols: ['Line', 'Energy', 'Per unit', 'While closed', 'Cost'], rows: l.map((x) => [x.line.name, kwh(x.k.energyKwh), `${num(x.k.kwhPerUnit, 2)} kWh`, kwh(x.k.idleKwh), sek(x.k.energyCostSek)]) },
        actions: recommendations(ix, { ...s, line: t.line.id }, a).filter((r) => r.area === 'energy').slice(0, 2).map((r) => ({ text: `${r.title}. ${r.action}` })),
        evidence: [{ label: 'Plant total', value: kwh(k.energyKwh) }, { label: 'Cost', value: sek(k.energyCostSek) }], link: { hash: 'energy', label: 'Open energy intelligence' },
      })
    }
    case 'savings': {
      const r = recommendations(ix, s, a).filter((x) => x.area === 'energy'), total = r.reduce((n, x) => n + x.valueSek, 0)
      return make({
        headline: r.length ? `The energy measures found here are worth about ${sek(total)} a year.` : 'No energy saving stands out in this period.',
        explanation: r.map((x) => `${x.title}: ${sek(x.valueSek)} a year${x.kwhPerYear ? ` (${kwh(x.kwhPerYear)})` : ''}.`),
        actions: r.map((x) => ({ text: x.action })), impact: r.length ? `For scale, the plant spends about ${sek(k.energyCostSek * (a.operatingWeeksPerYear / ((s.to - s.from + 1) / 7)))} a year on electricity at ${num(a.energyPriceSekPerKwh, 2)} SEK/kWh.` : undefined,
        evidence: r.flatMap((x) => x.evidence.slice(0, 1)), link: { hash: 'energy', label: 'Open energy intelligence' },
      })
    }
    case 'carbon':
      return make({ headline: `Electricity use caused about ${num(k.co2Kg / 1000, 2)} tonnes of CO2e.`, explanation: [`This is ${kwh(k.energyKwh)} × ${a.gridKgCo2ePerKwh} kg CO2e per kWh. The factor is a placeholder you can change in Settings.`, `Change against the period before: ${change(k.co2Kg, before?.co2Kg, (n) => `${num(n)} kg`)}. Only metered electricity is covered.`], actions: [], evidence: [{ label: 'Energy', value: kwh(k.energyKwh) }], link: { hash: 'energy', label: 'Open energy' } })
    case 'peak': {
      const e = energy(ix, s), at = new Date(ix.start.getTime() + e.peakHour * 36e5)
      return make({ headline: `The highest hourly load was ${num(e.peak)} kW, on ${fmtDayLong(at)} at ${String(at.getUTCHours()).padStart(2, '0')}:00.`, explanation: [`The average load over the period was ${num(e.total / e.series.length)} kW.`], actions: recommendations(ix, s, a).filter((r) => r.key.startsWith('peak')).map((r) => ({ text: r.action })), impact: `At ${num(a.peakChargeSekPerKwMonth)} SEK/kW, that peak costs ${sek(e.peak * a.peakChargeSekPerKwMonth)} a month.`, evidence: [{ label: 'Peak', value: `${num(e.peak)} kW` }], link: { hash: 'energy', label: 'Open energy' } })
    }
    case 'downtime': {
      const l = losses(ix, s, a, 'category'), all = l.reduce((n, x) => n + x.minutes, 0), causes = losses(ix, s, a, 'cause'), rel = reliability(ix, s), costly = [...l].sort((x, y) => y.cost - x.cost)[0]
      if (!l.length) return make({ headline: 'No downtime was logged.', explanation: [], actions: [], evidence: [], link: { hash: 'downtime', label: 'Open downtime' } })
      return make({
        headline: `${l[0]!.label} takes the most machine time (${pct(l[0]!.minutes / all, 0)}). ${costly!.key === l[0]!.key ? 'It also costs the most.' : `${costly!.label} costs the most.`}`,
        explanation: [`Machines were stopped for ${hours(all)} in total, ${hours(k.unplannedMinutes)} of it unplanned.`, `The largest single cause is "${causes[0]!.label.toLowerCase()}" with ${plural(causes[0]!.events, 'event')}.${rel.mtbfHours ? ` Breakdowns come every ${num(rel.mtbfHours)} running hours and last ${num(rel.mttrMinutes)} minutes on average.` : ''}`],
        table: { cols: ['Category', 'Machine hours', 'Events', 'Cost'], rows: l.map((x) => [x.label, hours(x.minutes), num(x.events), sek(x.cost)]) },
        actions: recommendations(ix, s, a).filter((r) => r.area !== 'energy').slice(0, 3).map((r) => ({ text: r.title, machine: r.area === 'maintenance' ? r.machine ?? undefined : undefined })),
        impact: `Unplanned downtime cost about ${sek(downtimeCost(ix, s, a))} in this period.`, evidence: [{ label: 'Unplanned', value: hours(k.unplannedMinutes) }, { label: 'Planned', value: hours(k.plannedMinutes) }], link: { hash: 'downtime', label: 'Open downtime analysis' },
      })
    }
    case 'quality': {
      const t = defects(ix, s, 'type'), m = defects(ix, s, 'machine')
      return make({ headline: `${pct(k.defectRate, 2)} of started units were rejected, and ${pct(k.scrapRate, 2)} were scrapped.`, explanation: [t[0] ? `The most common defect is "${t[0].key.toLowerCase()}" with ${num(t[0].qty)} units (${pct(t[0].qty / k.rejects, 0)}).` : 'No defects were logged.', m[0] ? `${m[0].key} ${ix.machine.get(m[0].key)!.name} rejects the most units: ${num(m[0].qty)}.` : '', `Change in rejection rate: ${change(k.defectRate, before?.defectRate, (n) => `${num(n * 100, 2)} pts`)}.`].filter(Boolean), table: { cols: ['Defect', 'Units', 'Share'], rows: t.map((x) => [x.key, num(x.qty), pct(x.qty / k.rejects, 0)]) }, actions: [], evidence: [{ label: 'Rejected units', value: num(k.rejects) }, { label: 'Scrapped units', value: num(k.scrap) }], link: { hash: 'production', label: 'Open production' } })
    }
    case 'bottleneck': {
      const b = linesIn(ix, s).map((l) => ({ l, b: bottleneck(ix, s, l.id) }))
      return make({ headline: b.length === 1 ? `${b[0]!.b.worst.machine.id} ${b[0]!.b.worst.machine.name} limits ${b[0]!.l.name}.` : 'Each line has one station that limits its output.', explanation: ['The bottleneck is the station with the least capacity left after stops and changeovers.'], table: { cols: ['Line', 'Bottleneck', 'Capacity', 'Next slowest'], rows: b.map((x) => [x.l.name, `${x.b.worst.machine.id} ${x.b.worst.machine.name}`, `${num(x.b.worst.capacity, 1)} units/h`, `${x.b.next.machine.id}, ${num(x.b.next.capacity, 1)} units/h`]) }, actions: [{ text: 'Protect the bottleneck first: staff it through breaks and give its repairs priority.' }], evidence: [], link: { hash: 'production', label: 'Open production' } })
    }
    case 'output': {
      const l = byLine(ix, s, a)
      return make({ headline: `${where} made ${num(k.output)} good units, ${pct(k.attainment, 1)} of target.`, explanation: [`Change against the period before: ${change(k.output, before?.output, (n) => `${num(n)} units`)}.`], table: { cols: ['Line', 'Product', 'Good units', 'Target', 'Attainment'], rows: l.map((x) => [x.line.name, x.line.product, num(x.k.output), num(x.k.target), pct(x.k.attainment)]) }, actions: [], evidence: [{ label: 'Good units', value: num(k.output) }, { label: 'Target', value: num(k.target) }], link: { hash: 'production', label: 'Open production' } })
    }
    case 'shift': {
      const x = byShift(ix, { ...s, shift: null }, a).sort((p, r) => (r.k.oee ?? 0) - (p.k.oee ?? 0))
      return make({ headline: `The ${x[0]!.shift.name.toLowerCase()} shift performs best at ${pct(x[0]!.k.oee)} OEE. The ${x.at(-1)!.shift.name.toLowerCase()} shift is lowest at ${pct(x.at(-1)!.k.oee)}.`, explanation: ['The morning shift also runs on Saturdays, so compare rates rather than totals.'], table: { cols: ['Shift', 'OEE', 'Availability', 'Performance', 'Rejection rate'], rows: x.map((r) => [r.shift.name, pct(r.k.oee), pct(r.k.availability), pct(r.k.performance), pct(r.k.defectRate, 2)]) }, actions: [], evidence: [], link: { hash: 'production', label: 'Open production' } })
    }
    case 'cost': {
      const f = financials(ix, s, a)
      return make({ headline: `Unplanned downtime cost about ${sek(f.downtime)} in this period${f.downtime > Math.max(f.k.maintenanceCostSek, f.k.energyCostSek) ? ', the largest of the three costs tracked here' : ''}.`, explanation: [`Maintenance cost ${sek(f.k.maintenanceCostSek)} and electricity ${sek(f.k.energyCostSek)}.`, `Acting early on faults that sensors can see is worth about ${sek(f.annual.preventable)} a year under the current assumptions.`], actions: [], evidence: [{ label: 'Return on programme cost', value: pct(f.roi, 0) }], impact: 'Downtime cost is lost contribution margin plus idle labour. It is a modelled figure, not a ledger entry.', link: { hash: 'business-case', label: 'Open financial impact' } })
    }
    case 'priorities': {
      const r: Recommendation[] = recommendations(ix, s, a).slice(0, 4)
      return make({ headline: r.length ? `First priority: ${r[0]!.title}.` : 'Nothing stands out in this period.', explanation: ['Urgent equipment risks come first, then the largest modelled gains.', ...r.map((x, i) => `${i + 1}. ${x.title}. ${x.finding}`)], table: { cols: ['Priority', 'Area', 'Modelled value'], rows: r.map((x) => [x.title, cap(x.area), `${sek(x.valueSek)} ${x.valueLabel}`]) }, actions: r.map((x) => ({ text: x.action, machine: x.area === 'maintenance' ? x.machine ?? undefined : undefined })), evidence: r.flatMap((x) => x.evidence.slice(0, 1)), link: { hash: 'overview', label: 'Open overview' } })
    }
    case 'alerts': {
      const open = c.alerts.filter((x) => x.factory === s.factory && x.status !== 'resolved' && (!s.line || x.line === s.line))
      return make({ headline: `${plural(open.length, 'alert')} ${open.length === 1 ? 'is' : 'are'} not resolved, ${open.filter((x) => x.severity === 'critical').length} of them critical.`, explanation: [], table: { cols: ['Alert', 'Raised', 'Status'], rows: open.slice(0, 8).map((x) => [x.title, stamp(x.at), cap(x.status)]) }, actions: [], evidence: [], basis: `Alert list at ${stamp(ix.ds.meta.clock)}.`, link: { hash: 'alerts', label: 'Open alerts' } })
    }
    case 'orders': {
      const open = c.orders.filter((o) => (o.status === 'open' || o.status === 'in_progress') && ix.line.get(ix.machine.get(o.machine)!.line)!.factory === s.factory)
      return make({ headline: `${plural(open.length, 'work order')} ${open.length === 1 ? 'is' : 'are'} open or in progress.`, explanation: [], table: { cols: ['Order', 'Machine', 'Work', 'Due'], rows: open.map((o) => [o.id, o.machine, o.title, stamp(o.dueAt)]) }, actions: [], evidence: [], basis: `Work order list at ${stamp(ix.ds.meta.clock)}.`, link: { hash: 'maintenance', label: 'Open work orders' } })
    }
    default: {
      const bad = healths.filter((h) => h.state === 'critical' || h.state === 'warning')
      return make({ headline: `${where}: OEE ${pct(k.oee)}, output ${pct(k.attainment, 0)} of target, ${plural(bad.length, 'machine')} to watch.`, explanation: [`OEE change ${change(k.oee, before?.oee, pts)}. Unplanned downtime ${hours(k.unplannedMinutes)}. Energy ${kwh(k.energyKwh)}.`, bad.length ? `Watch ${bad.map((h) => h.machine.id).join(', ')}.` : 'All machines are healthy.'], actions: [], evidence: [{ label: 'OEE', value: pct(k.oee) }, { label: 'Attainment', value: pct(k.attainment) }], link: { hash: 'overview', label: 'Open overview' } })
    }
  }
}

/** A compact, factual brief for a language model, used only when the fixed analyses can't answer. */
export function factSheet(c: Ctx): string {
  const { ix, scope: s, a } = c, k = kpis(ix, s, a), p = previous(s), b = p ? kpis(ix, p, a) : null
  const row = (label: string, x: typeof k) => `${label}: OEE ${pct(x.oee)}, availability ${pct(x.availability)}, performance ${pct(x.performance)}, quality ${pct(x.quality)}, good units ${num(x.output)} of target ${num(x.target)}, unplanned ${hours(x.unplannedMinutes)}, energy ${num(x.energyKwh)} kWh, ${num(x.kwhPerUnit, 2)} kWh/unit, rejects ${pct(x.defectRate, 2)}`
  return [
    `Period ${periodLabel(ix, s)}. All data is simulated demo data.`, row('Plant', k), b ? row('Plant, previous period', b) : '',
    ...byLine(ix, s, a).map((l) => row(`${l.line.name} (${l.line.product})`, l.k)), ...byShift(ix, s, a).map((x) => row(`${x.shift.name} shift`, x.k)),
    'Downtime by category: ' + losses(ix, s, a, 'category').map((l) => `${categoryLabel(l.key as never)} ${hours(l.minutes)}, ${l.events} events, ${sek(l.cost)}`).join('; '),
    'Downtime by cause: ' + losses(ix, s, a, 'cause').slice(0, 10).map((l) => `${l.label} ${hours(l.minutes)}, ${l.events} events`).join('; '),
    'Machines: ' + machinesIn(ix, s).map((m) => { const h = machineHealth(ix, m); return `${m.id} ${m.name} (${m.kind}, line ${m.line.slice(1)}, installed ${m.installed}) risk ${pct(h.risk, 0)} health ${num(h.health)}` }).join('; '),
    'Recommendations: ' + recommendations(ix, s, a).map((r) => `${r.title}: ${r.finding} ${sek(r.valueSek)} ${r.valueLabel}`).join(' | '),
    `Assumptions: ${Object.entries(a).map(([key, v]) => `${key}=${v}`).join(', ')}`,
  ].filter(Boolean).join('\n')
}
