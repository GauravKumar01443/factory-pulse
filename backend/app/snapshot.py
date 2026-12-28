"""Reads the whole dataset back out of the database in the shape the web client uses."""

from datetime import datetime, timedelta

from sqlalchemy import select

from . import models as m
from .db import Session
from .pipeline import round_half_up, window


def iso(value: datetime | None) -> str | None:
    return value.strftime("%Y-%m-%dT%H:%M") if value else None


def alert_json(a: m.Alert) -> dict:
    return {"at": iso(a.at), "type": a.type, "severity": a.severity, "title": a.title, "detail": a.detail, "factory": a.factory_id, "line": a.line_id,
            "machine": a.machine_id, "rule": a.rule, "status": a.status, "assignee": a.assignee, "acknowledgedAt": iso(a.acknowledged_at),
            "resolvedAt": iso(a.resolved_at), "id": a.id}


def work_order_json(w: m.WorkOrder) -> dict:
    return {"machine": w.machine_id, "title": w.title, "type": w.type, "priority": w.priority, "status": w.status, "assignee": w.assignee,
            "createdAt": iso(w.created_at), "dueAt": iso(w.due_at), "completedAt": iso(w.completed_at), "source": w.source, "alertId": w.alert_id,
            "notes": w.notes, "id": w.id}


def assumptions_json(db: Session) -> dict:
    return {a.key: {**a.spec, "value": a.value, "default": a.spec["value"]} for a in db.scalars(select(m.Assumption))}


def decisions_json(db: Session) -> dict:
    return {r.key: {"status": r.status, "title": r.title, "at": iso(r.decided_at), "targets": r.targets} for r in db.scalars(select(m.RecommendationDecision))}


def downtime_json(e: m.DowntimeEvent) -> dict:
    return {"id": e.id, "machine": e.machine_id, "line": e.line_id, "scope": e.scope, "machines": e.machines, "startMin": e.start_min, "minutes": e.minutes, "category": e.category, "cause": e.cause, "mode": e.mode, "at": iso(e.at)}


def maintenance_json(r: m.MaintenanceRecord) -> dict:
    return {"id": r.id, "machine": r.machine_id, "startMin": r.start_min, "type": r.type, "finding": r.finding, "minutes": r.minutes, "labourHours": r.labour_hours, "partsCost": r.parts_cost, "technician": r.technician, "at": iso(r.at)}


PROD_COLS = ["day", "shift", "machine", "scheduled", "planned_maintenance", "changeover", "breakdown", "material_shortage", "operator", "maintenance_delay", "run", "count", "rejects", "scrap"]


def dataset(db: Session) -> dict:
    docs = {d.key: d.value for d in db.scalars(select(m.MetaDocument))}
    scale, start, hours = docs["meta"]["scale"], datetime.fromisoformat(docs["meta"]["start"]), docs["meta"]["hours"]
    machines = db.scalars(select(m.Machine).order_by(m.Machine.id)).all()
    pos = {x.id: i for i, x in enumerate(machines)}
    sensors = db.scalars(select(m.Sensor)).all()
    order = {k: i for i, k in enumerate(("vib", "temp", "pres", "cur", "kw"))}
    sensors.sort(key=lambda s: (s.machine_id, order[s.kind]))

    tel = window(db, start, 0, hours, scale)
    telemetry = {x.id: {k: None for k in order} for x in machines}
    for q in sensors:
        if q.kind != "kw":
            telemetry[q.machine_id][q.kind] = [tel[q.machine_id][q.kind][h] for h in range(hours)]
        else:
            telemetry[q.machine_id]["kw"] = [0] * hours
    E = m.EnergyConsumption
    for mid, ts, kwh in db.execute(select(E.machine_id, E.ts, E.kwh).where(E.ts < start + timedelta(hours=hours))):
        telemetry[mid]["kw"][int((ts - start).total_seconds() // 3600)] = round_half_up(kwh * scale["kw"])

    cols = PROD_COLS
    PR = m.ProductionRecord
    fields = [PR.machine_id if c == "machine" else getattr(PR, c) for c in cols]
    line_of = {x.id: x.line_id for x in machines}
    prod = [list(r) for r in db.execute(select(*fields))]
    prod.sort(key=lambda r: (line_of[r[2]], r[0], r[1], r[2]))
    for r in prod:
        r[2] = pos[r[2]]
    LT = m.LineTarget
    D = m.DefectRecord
    return {
        "meta": docs["meta"],
        "factories": [{"id": f.id, "name": f.name, "short": f.short, "city": f.city, "country": f.country} for f in db.scalars(select(m.Factory).order_by(m.Factory.id))],
        "lines": [{"id": l.id, "factory": l.factory_id, "name": l.name, "product": l.product, "targetOee": l.target_oee, "marginSek": l.margin_sek, "priceSek": l.price_sek} for l in db.scalars(select(m.Line).order_by(m.Line.id))],
        "machines": [{"id": x.id, "name": x.name, "kind": x.kind, "line": x.line_id, "cycle": x.cycle, "installed": x.installed, "x": x.x, "y": x.y, "ratedKw": x.rated_kw, "baseline": x.baseline, "limits": x.limits, "underMaintenance": x.under_maintenance} for x in machines],
        "sensors": [{"id": s.id, "machine": s.machine_id, "kind": s.kind, "name": s.name, "unit": s.unit} for s in sensors],
        "telemetry": telemetry,
        "production": {"columns": cols, "rows": prod},
        "targets": {"columns": ["day", "shift", "line", "target", "started", "good"], "rows": [list(r) for r in db.execute(select(LT.day, LT.shift, LT.line_id, LT.target, LT.started, LT.good).order_by(LT.line_id, LT.day, LT.shift))]},
        "defects": {"columns": ["day", "shift", "machine", "type", "qty"], "rows": [[d, s, pos[x], t, q] for d, s, x, t, q in db.execute(select(D.day, D.shift, D.machine_id, D.type, D.qty).order_by(D.seq))]},
        "downtime": [downtime_json(e) for e in db.scalars(select(m.DowntimeEvent).order_by(m.DowntimeEvent.id))],
        "maintenance": [maintenance_json(r) for r in db.scalars(select(m.MaintenanceRecord).order_by(m.MaintenanceRecord.id))],
        "failureModes": docs["failureModes"],
        "predictions": {p.machine_id: p.result for p in db.scalars(select(m.Prediction).order_by(m.Prediction.machine_id))},
        "modelCard": docs["modelCard"],
        "alerts": [alert_json(a) for a in db.scalars(select(m.Alert).order_by(m.Alert.at.desc(), m.Alert.id.desc()))],
        "workOrders": [work_order_json(w) for w in db.scalars(select(m.WorkOrder).order_by(m.WorkOrder.id))],
        "users": [{"id": u.id, "name": u.name, "role": u.role} for u in db.scalars(select(m.User))],
        "technicians": docs["technicians"]["names"],
        "assumptions": assumptions_json(db),
        "plantState": docs["plantState"],
        "defectTypes": docs["defectTypes"],
        "decisions": decisions_json(db),
    }


def live(db: Session, after: int) -> dict:
    """What changed since hour `after`: new telemetry and events, plus current scores, alerts, orders and decisions."""
    full = db.get(m.MetaDocument, "meta").value
    start, scale, end = datetime.fromisoformat(full["start"]), full["scale"], full["hours"]
    since, day = start + timedelta(hours=after), after // 24
    machines = db.scalars(select(m.Machine).order_by(m.Machine.id)).all()
    pos = {x.id: i for i, x in enumerate(machines)}
    tel = window(db, start, after, end, scale)
    E = m.EnergyConsumption
    kw = {(mid, ts): round_half_up(v * scale["kw"]) for mid, ts, v in db.execute(select(E.machine_id, E.ts, E.kwh).where(E.ts >= since))}
    telemetry = {x.id: {**{k: None if x.baseline[k] is None else [tel[x.id][k][h] for h in range(after, end)] for k in ("vib", "temp", "pres", "cur")},
                        "kw": [kw.get((x.id, start + timedelta(hours=h)), 0) for h in range(after, end)]} for x in machines}
    PR, LT, D = m.ProductionRecord, m.LineTarget, m.DefectRecord
    prod = []
    for r in db.execute(select(*[PR.machine_id if c == "machine" else getattr(PR, c) for c in PROD_COLS]).where(PR.day >= day)):
        row = list(r)
        row[2] = pos[row[2]]
        prod.append(row)
    return {
        "meta": full, "telemetry": telemetry, "production": prod,
        "targets": [list(r) for r in db.execute(select(LT.day, LT.shift, LT.line_id, LT.target, LT.started, LT.good).where(LT.day >= day))],
        "defectsFrom": day, "defects": [[d, s, pos[x], t, q] for d, s, x, t, q in db.execute(select(D.day, D.shift, D.machine_id, D.type, D.qty).where(D.day >= day).order_by(D.seq))],
        "downtime": [downtime_json(e) for e in db.scalars(select(m.DowntimeEvent).where(m.DowntimeEvent.start_min + m.DowntimeEvent.minutes >= after * 60))],
        "maintenance": [maintenance_json(r) for r in db.scalars(select(m.MaintenanceRecord).where(m.MaintenanceRecord.start_min + m.MaintenanceRecord.minutes >= after * 60 - 60))],
        "predictions": {p.machine_id: p.result for p in db.scalars(select(m.Prediction))},
        "underMaintenance": [x.id for x in machines if x.under_maintenance],
        "alerts": [alert_json(a) for a in db.scalars(select(m.Alert).order_by(m.Alert.at.desc(), m.Alert.id.desc()))],
        "workOrders": [work_order_json(w) for w in db.scalars(select(m.WorkOrder).order_by(m.WorkOrder.id))],
        "decisions": decisions_json(db), "assumptions": assumptions_json(db),
    }
