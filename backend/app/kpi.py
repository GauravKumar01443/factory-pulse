"""KPI calculations. web/src/lib/analytics.ts holds the same definitions; tests/test_parity.py keeps them equal."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import case, func, select

from . import models as m
from .db import Session

PLANNED = ("planned_maintenance", "changeover")
UNPLANNED = ("breakdown", "material_shortage", "operator", "maintenance_delay")


def kpis(db: Session, factory: str, day_from: int, day_to: int, line: str | None = None, machine: str | None = None) -> dict:
    """KPIs for production days day_from..day_to inclusive. Day 0 starts at 06:00 on the first dataset day."""
    P, M, L = m.ProductionRecord, m.Machine, m.Line
    scope = [L.factory_id == factory]
    if line:
        scope.append(L.id == line)
    if machine:
        scope.append(M.id == machine)
    maker = M.cycle.is_not(None)
    s = lambda expr: func.coalesce(func.sum(expr), 0)
    only = lambda expr: s(case((maker, expr), else_=0))
    row = db.execute(
        select(
            only(P.scheduled - P.planned_maintenance).label("ppt"), only(P.run).label("run"),
            only(M.cycle * P.count).label("ideal"), only(M.cycle * (P.count - P.rejects)).label("ideal_good"),
            s(P.planned_maintenance + P.changeover).label("planned"), s(P.breakdown + P.material_shortage + P.operator + P.maintenance_delay).label("unplanned"),
            only(P.rejects).label("rejects"), only(P.scrap).label("scrap"),
        ).join(M, P.machine_id == M.id).join(L, M.line_id == L.id).where(P.day.between(day_from, day_to), *scope)
    ).one()
    ratio = lambda a, b: float(a) / float(b) if b else None
    availability = ratio(row.run, row.ppt)
    performance = ratio(row.ideal, row.run * 60)
    quality = ratio(row.ideal_good, row.ideal)

    T = m.LineTarget
    out = db.execute(select(s(T.target), s(T.started), s(T.good)).join(L, T.line_id == L.id).where(T.day.between(day_from, day_to), *[c for c in scope if machine is None or c is not scope[-1]])).one()

    start = datetime.fromisoformat(db.get(m.MetaDocument, "meta").value["start"])
    a, b = start + timedelta(days=day_from), start + timedelta(days=day_to + 1)
    E, R = m.EnergyConsumption, m.MaintenanceRecord
    hourly = select(E.ts, func.sum(E.kwh).label("kw")).join(M, E.machine_id == M.id).join(L, M.line_id == L.id).where(E.ts >= a, E.ts < b, *scope).group_by(E.ts).subquery()
    kwh, peak = db.execute(select(func.coalesce(func.sum(hourly.c.kw), 0), func.coalesce(func.max(hourly.c.kw), 0))).one()
    labour, parts = db.execute(select(s(R.labour_hours), s(R.parts_cost)).join(M, R.machine_id == M.id).join(L, M.line_id == L.id).where(R.at >= a, R.at < b, *scope)).one()
    price = {x.key: x.value for x in db.scalars(select(m.Assumption))}
    return {
        "oee": ratio(row.ideal_good, row.ppt * 60), "availability": availability, "performance": performance, "quality": quality,
        "output": int(out[2]), "target": int(out[0]), "attainment": ratio(out[2], out[0]),
        "plannedMinutes": int(row.planned), "unplannedMinutes": int(row.unplanned),
        "defectRate": ratio(row.rejects, out[1]), "scrapRate": ratio(row.scrap, out[1]),
        "energyKwh": float(kwh), "peakKw": float(peak), "energyCostSek": float(kwh) * price["energyPriceSekPerKwh"],
        "co2Kg": float(kwh) * price["gridKgCo2ePerKwh"],
        "maintenanceCostSek": float(labour) * price["labourSekPerHour"] + float(parts),
    }
