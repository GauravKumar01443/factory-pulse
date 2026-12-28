"""Load artifacts/dataset.json into the database: `python -m app.seed` (add --reset to rebuild)."""

import json
import sys
from datetime import datetime, timedelta

from sqlalchemy import insert

from .config import DATASET, DEMO_PASSWORD
from .db import Base, SessionLocal, engine
from . import models as m
from .security import hash_password


def dt(value):
    return datetime.fromisoformat(value) if value else None


def seed(session, data: dict, password: str = DEMO_PASSWORD) -> None:
    start = dt(data["meta"]["start"])
    hours = [start + timedelta(hours=h) for h in range(data["meta"]["hours"])]
    scale = data["meta"]["scale"]
    ids = [x["id"] for x in data["machines"]]

    def bulk(model, rows, size=20000):
        for i in range(0, len(rows), size):
            session.execute(insert(model), rows[i : i + size])

    bulk(m.Factory, data["factories"])
    bulk(m.Line, [{"id": l["id"], "factory_id": l["factory"], "name": l["name"], "product": l["product"], "target_oee": l["targetOee"], "margin_sek": l["marginSek"], "price_sek": l["priceSek"]} for l in data["lines"]])
    bulk(m.Machine, [{"id": x["id"], "line_id": x["line"], "rated_kw": x["ratedKw"], "under_maintenance": x["underMaintenance"], **{k: x[k] for k in ("name", "kind", "cycle", "installed", "x", "y", "baseline", "limits")}} for x in data["machines"]])
    bulk(m.Sensor, [{"id": s["id"], "machine_id": s["machine"], "kind": s["kind"], "name": s["name"], "unit": s["unit"]} for s in data["sensors"]])
    for mid, tel in data["telemetry"].items():
        for kind, values in tel.items():
            if values is None:
                continue
            if kind == "kw":
                bulk(m.EnergyConsumption, [{"machine_id": mid, "ts": t, "kwh": v / scale["kw"]} for t, v in zip(hours, values)])
            else:
                bulk(m.SensorReading, [{"sensor_id": f"{mid}-{kind}", "ts": t, "value": v / scale[kind]} for t, v in zip(hours, values)])
    cols = data["production"]["columns"]
    bulk(m.ProductionRecord, [{**{c: v for c, v in zip(cols, row) if c != "machine"}, "machine_id": ids[row[2]]} for row in data["production"]["rows"]])
    bulk(m.LineTarget, [dict(zip(("day", "shift", "line_id", "target", "started", "good"), row)) for row in data["targets"]["rows"]])
    bulk(m.DefectRecord, [{"seq": i, "day": r[0], "shift": r[1], "machine_id": ids[r[2]], "type": r[3], "qty": r[4]} for i, r in enumerate(data["defects"]["rows"])])
    bulk(m.DowntimeEvent, [{"id": e["id"], "line_id": e["line"], "machine_id": e["machine"], "at": dt(e["at"]), "start_min": e["startMin"], **{k: e[k] for k in ("scope", "machines", "minutes", "category", "cause", "mode")}} for e in data["downtime"]])
    bulk(m.MaintenanceRecord, [{"id": r["id"], "machine_id": r["machine"], "at": dt(r["at"]), "start_min": r["startMin"], "labour_hours": r["labourHours"], "parts_cost": r["partsCost"], **{k: r[k] for k in ("type", "finding", "minutes", "technician")}} for r in data["maintenance"]])
    bulk(m.Prediction, [{"machine_id": k, "model_version": data["modelCard"]["version"], "result": v} for k, v in data["predictions"].items()])
    secret = hash_password(password)
    bulk(m.User, [{**u, "password_hash": secret} for u in data["users"]])
    bulk(m.Alert, [{"id": a["id"], "at": dt(a["at"]), "factory_id": a["factory"], "line_id": a["line"], "machine_id": a["machine"], "acknowledged_at": dt(a["acknowledgedAt"]), "resolved_at": dt(a["resolvedAt"]), **{k: a[k] for k in ("type", "severity", "title", "detail", "rule", "status", "assignee")}} for a in data["alerts"]])
    bulk(m.WorkOrder, [{"id": w["id"], "machine_id": w["machine"], "created_at": dt(w["createdAt"]), "due_at": dt(w["dueAt"]), "completed_at": dt(w["completedAt"]), "alert_id": w["alertId"], **{k: w[k] for k in ("title", "type", "priority", "status", "assignee", "source", "notes")}} for w in data["workOrders"]])
    bulk(m.Assumption, [{"key": k, "value": s["value"], "spec": s} for k, s in data["assumptions"].items()])
    bulk(m.MetaDocument, [{"key": k, "value": data[k] if k != "technicians" else {"names": data[k]}} for k in ("meta", "modelCard", "failureModes", "technicians", "plantState", "defectTypes")])
    session.commit()


def main():
    if not DATASET.exists():
        from sim.generate import main as generate

        generate()
    if "--reset" in sys.argv:
        Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as session:
        if session.get(m.Factory, "F1"):
            print("Database already holds the demo dataset. Use --reset to rebuild it.")
            return
        seed(session, json.loads(DATASET.read_text()))
    print("Seeded demo dataset.")


if __name__ == "__main__":
    main()
