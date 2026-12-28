/** Builds report content once. The page, the CSV and the PDF all render this structure. */
import { byLine, byMachine, byShift, defects, losses, kpis, maintenanceIn, machinesIn, previous, reliability, trend, type Index } from './analytics'
import { financials } from './business'
import { hours, kwh, num, pct, sek, signed, stamp } from './format'
import { HEALTH_LABEL, machineHealth } from './health'
import { periodLabel, recommendations } from './recommend'
import type { Assumptions, Scope } from './types'

export type ReportId = 'daily' | 'weekly' | 'monthly' | 'maintenance' | 'energy' | 'downtime' | 'cost'
export const REPORTS: { id: ReportId; name: string; about: string; days: number | null }[] = [
  { id: 'daily', name: 'Daily production', about: 'Output, OEE and stops for the last working day', days: 1 },
  { id: 'weekly', name: 'Weekly operations', about: 'Seven days across lines, shifts and losses', days: 7 },
  { id: 'monthly', name: 'Monthly performance', about: 'Thirty days for management review', days: 30 },
  { id: 'maintenance', name: 'Predictive maintenance', about: 'Risk ranking, planned work and repair cost', days: null },
  { id: 'energy', name: 'Energy efficiency', about: 'Use, intensity, peaks and savings', days: null },
  { id: 'downtime', name: 'Downtime analysis', about: 'Pareto, causes and reliability', days: null },
  { id: 'cost', name: 'Cost optimization', about: 'Cost drivers and ranked measures', days: null },
]
export type Table = { cols: string[]; rows: string[][] }
export type Section = { title: string; text?: string; table?: Table; chart?: { label: string; unit: string; points: { x: string; y: number | null }[] } }
export type Report = { title: string; plant: string; period: string; generated: string; summary: string; figures: { label: string; value: string; change: string }[]; sections: Section[] }

export function reportScope(id: ReportId, s: Scope, ix: Index): Scope {
  const days = REPORTS.find((r) => r.id === id)!.days
  if (id === 'daily') { let to = Math.min(s.to, ix.ds.meta.days - 1); while (to > 0 && !ix.ds.meta.scheduled[to]!.some(Boolean)) to--; return { ...s, from: to, to } }
  return days ? { ...s, to: Math.min(s.to, ix.ds.meta.days - 1), from: Math.max(0, Math.min(s.to, ix.ds.meta.days - 1) - days + 1) } : { ...s, to: Math.min(s.to, ix.ds.meta.days - 1) }
}

export function buildReport(id: ReportId, given: Scope, ix: Index, a: Assumptions): Report {
  const s = reportScope(id, given, ix), k = kpis(ix, s, a), p = previous(ix, s), b = p ? kpis(ix, p, a) : null, spec = REPORTS.find((r) => r.id === id)!
  const rel = reliability(ix, s), f = financials(ix, s, a), recs = recommendations(ix, s, a)
  const pts = (n: number) => `${num(n * 100, 1)} pts`
  const rate = (now: number | null, was: number | null | undefined) => (now == null || was == null ? '' : signed(now - was, pts))
  const rel100 = (now: number, was: number | undefined) => (!was ? '' : signed(now / was - 1, (x) => pct(x)))
  const F = {
    oee: { label: 'OEE', value: pct(k.oee), change: rate(k.oee, b?.oee) }, output: { label: 'Good units', value: num(k.output), change: rel100(k.output, b?.output) },
    attain: { label: 'Of target', value: pct(k.attainment), change: rate(k.attainment, b?.attainment) }, defects: { label: 'Rejection rate', value: pct(k.defectRate, 2), change: rate(k.defectRate, b?.defectRate) },
    unplanned: { label: 'Unplanned downtime', value: hours(k.unplannedMinutes), change: rel100(k.unplannedMinutes, b?.unplannedMinutes) }, energy: { label: 'Energy', value: kwh(k.energyKwh), change: rel100(k.energyKwh, b?.energyKwh) },
    maint: { label: 'Maintenance cost', value: sek(k.maintenanceCostSek), change: rel100(k.maintenanceCostSek, b?.maintenanceCostSek) }, peak: { label: 'Peak load', value: `${num(k.peakKw)} kW`, change: rel100(k.peakKw, b?.peakKw) },
    dcost: { label: 'Downtime cost (modelled)', value: sek(f.downtime), change: '' }, co2: { label: 'CO2e', value: `${num(k.co2Kg / 1000, 2)} t`, change: rel100(k.co2Kg, b?.co2Kg) },
  }
  const lines: Section = { title: 'Performance by line', table: { cols: ['Line', 'Good units', 'Target', 'OEE', 'Availability', 'Performance', 'Quality', 'Rejection rate'], rows: byLine(ix, s, a).map((l) => [l.line.name, num(l.k.output), num(l.k.target), pct(l.k.oee), pct(l.k.availability), pct(l.k.performance), pct(l.k.quality), pct(l.k.defectRate, 2)]) } }
  const shifts: Section = { title: 'Performance by shift', table: { cols: ['Shift', 'Good units', 'OEE', 'Unplanned downtime', 'Rejection rate'], rows: byShift(ix, s, a).map((x) => [x.shift.name, num(x.k.output), pct(x.k.oee), hours(x.k.unplannedMinutes), pct(x.k.defectRate, 2)]) } }
  const loss = (by: 'category' | 'cause' | 'machine', title: string, n = 12): Section => ({ title, table: { cols: [by === 'machine' ? 'Where' : by === 'cause' ? 'Cause' : 'Category', 'Machine hours', 'Events', 'Lost units (modelled)', 'Cost (modelled)'], rows: losses(ix, s, a, by).slice(0, n).map((l) => [l.label, num(l.minutes / 60, 1), num(l.events), num(l.units), sek(l.cost)]) } })
  const advice = (area?: string): Section => { const r = recs.filter((x) => !area || x.area === area); return { title: 'Recommended actions', text: r.length ? undefined : 'No recommendation for this scope and period.', table: r.length ? { cols: ['Action', 'Finding', 'Modelled value'], rows: r.map((x) => [x.title, x.finding, `${sek(x.valueSek)} ${x.valueLabel}`]) } : undefined } }
  const days = trend(ix, s, a)
  const chart = (title: string, label: string, unit: string, get: (d: (typeof days)[number]) => number | null): Section => ({ title, chart: { label, unit, points: days.map((d) => ({ x: d.label, y: get(d) })) } })
  const quality: Section = { title: 'Defects by type', table: { cols: ['Defect', 'Units', 'Share of rejects'], rows: defects(ix, s, 'type').map((d) => [d.key, num(d.qty), pct(d.qty / k.rejects, 0)]) } }

  const oeeChart = chart('OEE by day', 'OEE', '%', (d) => (d.oee === null ? null : d.oee * 100))
  const defs: Record<ReportId, { figures: Report['figures']; sections: Section[] }> = {
    daily: { figures: [F.output, F.attain, F.oee, F.unplanned, F.defects, F.energy], sections: [lines, shifts, loss('cause', 'Stops by cause'), quality] },
    weekly: { figures: [F.output, F.attain, F.oee, F.unplanned, F.energy, F.maint], sections: [oeeChart, lines, shifts, loss('category', 'Losses by category'), advice()] },
    monthly: { figures: [F.oee, F.output, F.attain, F.dcost, F.energy, F.maint, F.co2, F.defects], sections: [oeeChart, lines, loss('category', 'Losses by category'), quality, advice()] },
    maintenance: {
      figures: [F.maint, { label: 'MTBF', value: rel.mtbfHours ? `${num(rel.mtbfHours)} h` : '–', change: '' }, { label: 'MTTR', value: rel.mttrMinutes ? `${num(rel.mttrMinutes)} min` : '–', change: '' }, F.unplanned],
      sections: [
        { title: 'Equipment by failure risk', text: `Risk is the modelled chance of failure within ${ix.ds.modelCard.horizonHours} operating hours at ${stamp(ix.ds.meta.clock)}. The model is trained on simulated machines.`, table: { cols: ['Machine', 'State', 'Health', 'Risk', 'Remaining life (operating h)', 'Next maintenance'], rows: machinesIn(ix, s).map((m) => machineHealth(ix, m)).sort((x, y) => y.risk - x.risk).map((h) => [`${h.machine.id} ${h.machine.name}`, HEALTH_LABEL[h.state], num(h.health), pct(h.risk, 0), h.capped ? '400+' : num(h.rul), h.next.at ? stamp(h.next.at) : h.next.label]) } },
        { title: 'Maintenance completed', table: { cols: ['Date', 'Machine', 'Type', 'Finding', 'Cost'], rows: maintenanceIn(ix, s).filter((r) => r.minutes >= 60).map((r) => [stamp(r.at), r.machine, r.type.replace('_', ' '), r.finding, sek(r.labourHours * a.labourSekPerHour + r.partsCost)]) } }, advice('maintenance'),
      ],
    },
    energy: {
      figures: [F.energy, { label: 'Energy cost', value: sek(k.energyCostSek), change: rel100(k.energyCostSek, b?.energyCostSek) }, F.peak, F.co2],
      sections: [chart('Energy by day', 'Energy', 'kWh', (d) => d.energyKwh), { title: 'Energy by line', table: { cols: ['Line', 'Energy (kWh)', 'Per unit (kWh)', 'While closed (kWh)', 'Cost'], rows: byLine(ix, s, a).map((l) => [l.line.name, num(l.k.energyKwh), num(l.k.kwhPerUnit, 2), num(l.k.idleKwh), sek(l.k.energyCostSek)]) } }, { title: 'Ten largest loads', table: { cols: ['Machine', 'Energy (kWh)', 'While closed (kWh)'], rows: byMachine(ix, s, a).sort((x, y) => y.k.energyKwh - x.k.energyKwh).slice(0, 10).map((m) => [`${m.machine.id} ${m.machine.name}`, num(m.k.energyKwh), num(m.k.idleKwh)]) } }, advice('energy')],
    },
    downtime: { figures: [F.unplanned, { label: 'Planned downtime', value: hours(k.plannedMinutes), change: rel100(k.plannedMinutes, b?.plannedMinutes) }, F.dcost, { label: 'MTBF', value: rel.mtbfHours ? `${num(rel.mtbfHours)} h` : '–', change: '' }, { label: 'MTTR', value: rel.mttrMinutes ? `${num(rel.mttrMinutes)} min` : '–', change: '' }], sections: [chart('Unplanned downtime by day', 'Unplanned machine hours', 'h', (d) => d.unplannedMinutes / 60), loss('category', 'Pareto by category'), loss('cause', 'Pareto by cause'), loss('machine', 'Where time is lost')] },
    cost: {
      figures: [F.dcost, F.maint, { label: 'Energy cost', value: sek(k.energyCostSek), change: rel100(k.energyCostSek, b?.energyCostSek) }, { label: 'Return on programme cost', value: pct(f.roi, 0), change: '' }],
      sections: [{ title: 'Yearly value of the programme (modelled)', text: `Scaled to ${a.operatingWeeksPerYear} operating weeks with the assumptions listed below.`, table: { cols: ['Item', 'SEK per year'], rows: [['Breakdowns avoided by acting on sensor warnings', num(f.annual.preventable)], ['Closed-hours energy saving (40% of today)', num(f.annual.wasteSaving)], ['Programme cost', `−${num(a.programmeCostSekPerYear)}`], ['Net', num(f.annual.benefit - a.programmeCostSekPerYear)]] } }, advice(), { title: 'Assumptions', table: { cols: ['Assumption', 'Value', 'Unit'], rows: Object.entries(ix.ds.assumptions).map(([key, x]) => [x.label, String(a[key as keyof Assumptions]), x.unit]) } }],
    },
  }
  const plant = ix.ds.factories.find((x) => x.id === s.factory)!
  const scope = s.machine ? `, ${s.machine}` : s.line ? `, ${ix.line.get(s.line)!.name}` : ''
  const summary = `${plant.short}${scope} made ${num(k.output)} good units (${pct(k.attainment, 0)} of target) at ${pct(k.oee)} OEE.${b?.oee && k.oee ? ` OEE changed by ${signed(k.oee - b.oee, pts)} against the period before.` : ''} Unplanned stops took ${hours(k.unplannedMinutes)} of machine time.${recs[0] ? ` First action: ${recs[0].title.charAt(0).toLowerCase()}${recs[0].title.slice(1)}.` : ''}`
  return { title: `${spec.name} report`, plant: `${plant.name}${scope}`, period: periodLabel(ix, s), generated: stamp(ix.ds.meta.clock), summary, ...defs[id] }
}

const cell = (v: string) => {
  const safe = /^[=+@\t\r]/.test(v) || /^-[^\d]/.test(v) ? `'${v}` : v // stop spreadsheets reading text as a formula
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
export const toCsv = (rows: string[][]) => '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
export function reportCsv(r: Report) {
  const rows: string[][] = [[r.title], [r.plant], ['Period', r.period], ['Demo data', 'All figures are simulated'], [], ['Figure', 'Value', 'Change against previous period'], ...r.figures.map((x) => [x.label, x.value, x.change.replace(/^\+/, '')])]
  for (const s of r.sections) {
    rows.push([], [s.title])
    if (s.table) rows.push(s.table.cols, ...s.table.rows)
    if (s.chart) rows.push(['Day', `${s.chart.label} (${s.chart.unit})`], ...s.chart.points.map((p) => [p.x, p.y === null ? '' : String(Math.round(p.y * 100) / 100)]))
  }
  return toCsv(rows)
}

/** Rounds an axis maximum up to 1, 2, 2.5, 5 or 10 times a power of ten. */
const niceMax = (v: number) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)! }

export async function reportPdf(r: Report): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 44
  // The built-in PDF fonts cover Latin-1 only.
  const t = (v: string) => v.replaceAll('−', '-').replaceAll('–', '-').replaceAll('₂', '2')
  let y = M + 8
  const room = (n: number) => { if (y + n > H - 50) { doc.addPage(); y = M } }
  doc.setFont('helvetica', 'bold').setFontSize(20).setTextColor(20).text(t(r.title), M, y)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(90).text(t(`${r.plant}  |  ${r.period}  |  Demo data, all figures simulated`), M, (y += 17))
  const text = (v: string, size = 10.5) => { doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(40); const l = doc.splitTextToSize(t(v), W - 2 * M) as string[]; room(l.length * 14); doc.text(l, M, (y += 16), { lineHeightFactor: 1.3 }); y += (l.length - 1) * size * 1.3 + 4 }
  y += 6
  text(r.summary)
  y += 8
  const per = 4, w = (W - 2 * M) / per
  r.figures.forEach((f, i) => {
    if (i % per === 0) { if (i) y += 48; room(48) }
    const x = M + (i % per) * w
    doc.setFontSize(9).setTextColor(100).text(t(f.label), x, y + 10)
    doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(20).text(t(f.value), x, y + 27)
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100).text(t(f.change ? `${f.change} vs previous` : ''), x, y + 39)
  })
  y += 62
  for (const s of r.sections) {
    room(90)
    doc.setFont('helvetica', 'bold').setFontSize(12.5).setTextColor(20).text(t(s.title), M, (y += 14))
    y += 6
    if (s.text) text(s.text, 9.5)
    if (s.chart) {
      const pts = s.chart.points, vals = pts.flatMap((p) => (p.y === null ? [] : [p.y])), max = niceMax(Math.max(...vals, 1)), h = 110, cw = W - 2 * M - 34
      room(h + 44)
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110).text(t(`${s.chart.label}, ${s.chart.unit}`), M, y + 9)
      y += 18
      doc.setDrawColor(225).setLineWidth(0.5).setFontSize(8).setTextColor(110)
      for (const q of [0, 0.5, 1]) { const gy = y + h - q * h; doc.line(M + 34, gy, W - M, gy); doc.text(num(max * q), M + 28, gy + 3, { align: 'right' }) }
      const bw = cw / pts.length
      doc.setFillColor(37, 125, 224)
      pts.forEach((p, i) => { if (p.y !== null) { const bh = (p.y / max) * h; doc.rect(M + 34 + i * bw + bw * 0.18, y + h - bh, bw * 0.64, bh, 'F') } })
      const step = Math.ceil(pts.length / 10)
      pts.forEach((p, i) => { if (i % step === 0) doc.text(p.x, M + 34 + i * bw + bw / 2, y + h + 11, { align: 'center' }) })
      y += h + 20
    }
    if (s.table) {
      autoTable(doc, { startY: y + 2, margin: { left: M, right: M, bottom: 50 }, head: [s.table.cols.map(t)], body: s.table.rows.map((q) => q.map(t)), theme: 'plain', styles: { fontSize: 8.5, cellPadding: { top: 3.5, bottom: 3.5, left: 0, right: 8 }, lineColor: 225, lineWidth: { bottom: 0.5 }, textColor: 40 }, headStyles: { textColor: 100, fontStyle: 'normal' } })
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14
    }
  }
  const n = doc.getNumberOfPages()
  for (let i = 1; i <= n; i++) doc.setPage(i).setFontSize(8).setTextColor(130).text(`Factory Pulse demo data. Page ${i} of ${n}`, M, H - 26)
  return doc.output('blob')
}
