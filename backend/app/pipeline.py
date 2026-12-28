"""What the platform does with each hour of plant data: store it, move the clock, score machines, raise or close alerts.

web/src/lib/pipeline.ts does the same for the hosted demo. web/tests/live.test.ts holds the two to equal results.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta

from sqlalchemy import func, select, update

from . import models as m
from .db import Session
from .ingest.store import store_readings
from .scoring import features, score

STAFF = {"equipment": "Maja Holm", "maintenance": "Maja Holm", "energy": "Johan Nyberg", "production": "Erik Sandberg", "downtime": "Erik Sandberg"}
KINDS = ("vib", "temp", "pres", "cur")


def is_scheduled(day: int, shift: int) -> bool:
    dow = day % 7
    return shift == 0 if dow == 0 else dow != 1


def hour_scheduled(hour: int) -> bool:
    return is_scheduled(hour // 24, hour % 24 // 8)


def service_hour(end: int, since: int) -> int:
    """Hour in which the machine last came back from service, counted back in scheduled hours."""
    h, left = end - 1, since
    while h > 0 and not hour_scheduled(h):
        h -= 1
    while h > 0 and left > 0:
        h -= 1
        left -= hour_scheduled(h)
    return h


def meta_of(db: Session) -> dict:
    return db.get(m.MetaDocument, "meta").value


def window(db: Session, start: datetime, first: int, end: int, scale: dict) -> dict:
    """Hourly means for hours [first, end) in stored integer units, addressed by hour number."""
    totals: dict = defaultdict(lambda: [0.0, 0])
    R, S = m.SensorReading, m.Sensor
    rows = db.execute(select(S.machine_id, S.kind, R.ts, R.value).join(S, R.sensor_id == S.id).where(R.ts >= start + timedelta(hours=first), R.ts < start + timedelta(hours=end)))
    for machine, kind, ts, value in rows:
        cell = totals[machine, kind, int((ts - start).total_seconds() // 3600)]
        cell[0] += value
        cell[1] += 1
    out: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    for (machine, kind, hour), (total, n) in totals.items():
        out[machine][kind][hour] = round_half_up(total / n * scale[kind])
    return out


def round_half_up(v: float) -> int:
    """Rounds like JavaScript's Math.round, so both sides store the same integer."""
    return int(v + 0.5) if v >= 0 else -int(-v + 0.5)


def close_hour(db: Session, report: dict) -> dict:
    """Take in one finished hour. `report` may hold only readings when no production system is connected."""
    doc = db.scalars(select(m.MetaDocument).where(m.MetaDocument.key == "meta").with_for_update()).one()
    meta = dict(doc.value)
    hour, start, scale = meta["hours"], datetime.fromisoformat(meta["start"]), meta["scale"]
    if report.get("hour", hour) != hour:
        raise ValueError(f"Expected hour {hour}, got {report['hour']}")
    ts, clock = start + timedelta(hours=hour), start + timedelta(hours=hour + 1)
    machines = db.scalars(select(m.Machine).order_by(m.Machine.id)).all()
    ids = [x.id for x in machines]

    readings, energy = [], []
    for mid, row in report.get("readings", {}).items():
        readings += [(f"{mid}-{k}", ts, row[k]) for k in KINDS if row.get(k) is not None]
        if row.get("kw") is not None:
            energy.append(m.EnergyConsumption(machine_id=mid, ts=ts, kwh=row["kw"]))
    store_readings(db, readings, commit=False)
    for row in energy:
        db.merge(row)
    cols = ("day", "shift", "machine_id", "scheduled", "planned_maintenance", "changeover", "breakdown", "material_shortage", "operator", "maintenance_delay", "run", "count", "rejects", "scrap")
    for row in report.get("production", []):
        db.merge(m.ProductionRecord(**{**dict(zip(cols, row)), "machine_id": ids[row[2]]}))
    for row in report.get("targets", []):
        db.merge(m.LineTarget(**dict(zip(("day", "shift", "line_id", "target", "started", "good"), row))))
    seq = (db.scalar(select(func.max(m.DefectRecord.seq))) or 0) + 1
    for i, (day, shift, x, kind, qty) in enumerate(report.get("defects", [])):
        db.add(m.DefectRecord(seq=seq + i, day=day, shift=shift, machine_id=ids[x], type=kind, qty=qty))
    for e in report.get("downtime", []):
        db.merge(m.DowntimeEvent(id=e["id"], line_id=e["line"], machine_id=e["machine"], scope=e["scope"], machines=e["machines"], at=datetime.fromisoformat(e["at"]), start_min=e["startMin"], minutes=e["minutes"], category=e["category"], cause=e["cause"], mode=e["mode"]))
    for r in report.get("maintenance", []):
        db.merge(m.MaintenanceRecord(id=r["id"], machine_id=r["machine"], at=datetime.fromisoformat(r["at"]), start_min=r["startMin"], type=r["type"], finding=r["finding"], minutes=r["minutes"], labour_hours=r["labourHours"], parts_cost=r["partsCost"], technician=r["technician"]))
    for o in report.get("orders", []):
        db.execute(update(m.WorkOrder).where(m.WorkOrder.id == o["id"]).values(status=o["status"], completed_at=clock if o["status"] == "done" else None))
    in_service = set(report.get("underMaintenance", []))
    for x in machines:
        x.under_maintenance = x.id in in_service

    meta.update(hours=hour + 1, days=(hour + 1) // 24, clock=clock.strftime("%Y-%m-%dT%H:%M"), rev=meta.get("rev", 0) + 1)
    while len(meta["scheduled"]) <= meta["days"]:
        meta["scheduled"] = [*meta["scheduled"], [int(is_scheduled(len(meta["scheduled"]), s)) for s in range(3)]]
    doc.value = meta
    db.flush()

    restored = {r["machine"] for r in report.get("maintenance", []) if r["restores"]}
    card = db.get(m.MetaDocument, "modelCard").value
    modes = db.get(m.MetaDocument, "failureModes").value
    # 96 running hours span at most about a week and a half of calendar time, stops and weekend included.
    tel = window(db, start, max(0, hour + 1 - 24 * 14), hour + 1, scale)
    latest = {}
    for p in db.scalars(select(m.Prediction)):
        x, old = next(q for q in machines if q.id == p.machine_id), p.result
        since = 0 if x.id in restored else old["operatingHoursSinceService"] + hour_scheduled(hour)
        first = hour + 1 if x.id in restored else max(service_hour(hour + 1, since), hour + 1 - 24 * 14)
        new = score(features(tel[x.id], x.baseline, scale, first, hour + 1, since), x.baseline, card["params"], modes)
        day = hour // 24
        series = {k: [*old[k][:day], *([old[k][-1]] * (day - len(old[k]))), new[k]] for k in ("prob", "health", "rul")}
        p.result = {**new, **series, "operatingHoursSinceService": since}
        latest[x.id] = p.result
    raise_alerts(db, meta, report, machines, latest, restored, card, clock)
    db.commit()
    return meta


def raise_alerts(db, meta, report, machines, latest, restored, card, clock):
    hour, A = meta["hours"] - 1, m.Alert
    lines = {x.id: x for x in db.scalars(select(m.Line))}
    if restored:
        for a in db.scalars(select(A).where(A.machine_id.in_(restored), A.status != "resolved", A.type.in_(("equipment", "maintenance")))):
            a.status, a.assignee, a.acknowledged_at, a.resolved_at = "resolved", a.assignee or STAFF[a.type], a.acknowledged_at or clock, clock
        db.flush()
    recent = db.scalars(select(A).where((A.status != "resolved") | (A.resolved_at > clock - timedelta(days=1)))).all()
    next_id = max(int(i[2:]) for i in db.scalars(select(A.id)))

    def quiet(machine, kind, severity=None):
        return any(a.machine_id == machine and a.type == kind and (not severity or a.severity in (severity, "critical")) and (a.status != "resolved" or machine not in restored) for a in recent)

    def add(kind, severity, title, detail, line, machine, rule):
        nonlocal next_id
        next_id += 1
        db.add(A(id=f"A-{next_id}", at=clock, type=kind, severity=severity, title=title, detail=detail, factory_id=lines[line].factory_id, line_id=line, machine_id=machine, rule=rule, status="open", assignee=None, acknowledged_at=None, resolved_at=None))

    interval, horizon = meta["serviceIntervalHours"], card["horizonHours"]
    for x in machines:
        if x.under_maintenance or x.id in restored:
            continue
        p = latest[x.id]
        risk, since = p["prob"][-1], p["operatingHoursSinceService"]
        severity = "critical" if risk >= 0.6 else "warning" if risk >= 0.25 else None
        if severity and not quiet(x.id, "equipment", severity):
            shown = round_half_up(risk * 100)
            add("equipment", severity, f"{x.id} failure risk reached {shown}%", f"{x.name}: the model puts the chance of failure within {horizon} operating hours at {shown}%.", x.line_id, x.id, f"Failure risk at or above {60 if severity == 'critical' else 25}%")
        if since > interval and not quiet(x.id, "maintenance", "warning"):
            add("maintenance", "warning", f"{x.id} service overdue", f"{x.name} has run {since} operating hours since its last service. The service interval is {interval} hours.", x.line_id, x.id, f"Service interval {interval} operating hours")
    for e in report.get("downtime", []):
        limit = 80 if e["scope"] == "line" else 110
        before = e["minutes"] - min(e["minutes"], (hour + 1) * 60 - max(e["startMin"], hour * 60))
        if e["category"] in ("planned_maintenance", "changeover") or e["minutes"] < limit or before >= limit:
            continue
        add("downtime", "critical" if e["minutes"] >= 240 else "warning", f"{e['machine'] or lines[e['line']].name} stopped for more than {limit} min", f"{e['cause']}. Logged as {e['category'].replace('_', ' ')}.", e["line"], e["machine"], "Unplanned stop of 110 min or more (80 min for a whole line)")
    if (hour + 1) % 8 == 0:
        for _, shift, line, target, _, good in report.get("targets", []):
            if good < target * 0.55:
                add("production", "warning", f"{lines[line].name} output {round_half_up((1 - good / target) * 100)}% below target", f"{meta['shifts'][shift]['name']} shift made {good} good units against a target of {target}.", line, None, "Shift output below 55% of target")
    if (hour + 1) % 168 == 48:  # Monday 06:00: judge the weekend that just ended
        week, start, E = hour // 168, datetime.fromisoformat(meta["start"]), m.EnergyConsumption
        for x in machines:
            def mean(w, x=x):
                a = start + timedelta(hours=w * 168 + 8)
                return db.scalar(select(func.avg(E.kwh)).where(E.machine_id == x.id, E.ts >= a, E.ts < a + timedelta(hours=40))) or 0.0

            past = sorted(mean(week - k) for k in range(1, 7))
            ref, now = (past[2] + past[3]) / 2, mean(week)
            if now > ref * 1.25 and now - ref > 3 and not quiet(x.id, "energy"):
                add("energy", "warning", f"{x.id} closed-hours load {round_half_up((now / ref - 1) * 100)}% above normal", f"{x.name} averaged {round_half_up(now)} kW while the plant was closed. The previous weeks' median was {round_half_up(ref)} kW.", x.line_id, x.id, "Closed-hours load more than 25% above the six-week median")
