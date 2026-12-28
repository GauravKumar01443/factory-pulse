"""Everything a user can change. Each change checks a permission and leaves an audit entry."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from .. import models as m
from ..db import Session, get_db
from ..security import current_user, require
from ..snapshot import alert_json, assumptions_json, work_order_json

router = APIRouter(tags=["actions"])


def now(db: Session) -> datetime:
    """Plant time: the end of the last hour received."""
    return datetime.fromisoformat(db.get(m.MetaDocument, "meta").value["clock"])


def audit(db: Session, user: m.User, action: str, target: str, detail: dict):
    """Log the change and bump the revision, so other open browsers pick it up."""
    doc = db.get(m.MetaDocument, "meta", with_for_update=True, populate_existing=True)
    doc.value = {**doc.value, "rev": doc.value.get("rev", 0) + 1}
    db.add(m.AuditEntry(at=datetime.now(), user_id=user.id, action=action, target=target, detail=detail))


class AlertChange(BaseModel):
    status: Literal["open", "acknowledged", "resolved"] | None = None
    assignee: str | None = None


@router.patch("/alerts/{alert_id}")
def change_alert(alert_id: str, body: AlertChange, db: Session = Depends(get_db), user: m.User = Depends(require("alerts:manage"))):
    alert = db.get(m.Alert, alert_id)
    if alert is None:
        raise HTTPException(404, "Unknown alert")
    if body.assignee is not None:
        alert.assignee = body.assignee or None
    if body.status:
        alert.status = body.status
        alert.acknowledged_at = None if body.status == "open" else alert.acknowledged_at or now(db)
        alert.resolved_at = now(db) if body.status == "resolved" else None
        if body.status != "open" and not alert.assignee:
            alert.assignee = user.name
    audit(db, user, "alert.update", alert_id, body.model_dump(exclude_none=True))
    db.commit()
    return alert_json(alert)


class NewWorkOrder(BaseModel):
    machine: str
    title: str = Field(min_length=3, max_length=160)
    type: Literal["corrective", "preventive", "condition_based", "inspection"]
    priority: Literal["low", "normal", "high", "urgent"]
    assignee: str | None = None
    dueAt: datetime | None = None
    alertId: str | None = None
    source: Literal["manual", "alert", "recommendation"] = "manual"
    notes: str = Field(default="", max_length=2000)


class WorkOrderChange(BaseModel):
    status: Literal["open", "in_progress", "done", "cancelled"] | None = None
    assignee: str | None = None
    priority: Literal["low", "normal", "high", "urgent"] | None = None


@router.post("/work-orders", status_code=201)
def create_work_order(body: NewWorkOrder, db: Session = Depends(get_db), user: m.User = Depends(require("workorders:manage"))):
    if db.get(m.Machine, body.machine) is None:
        raise HTTPException(422, "Unknown machine")
    alert = db.get(m.Alert, body.alertId) if body.alertId else None
    if body.alertId and alert is None:
        raise HTTPException(422, "Unknown alert")
    last = db.scalar(select(func.max(m.WorkOrder.id))) or "WO-2000"
    order = m.WorkOrder(id=f"WO-{int(last[3:]) + 1}", machine_id=body.machine, title=body.title.strip(), type=body.type, priority=body.priority, status="open",
                        assignee=body.assignee, created_at=now(db), due_at=body.dueAt.replace(tzinfo=None) if body.dueAt else None, completed_at=None,
                        source=body.source, alert_id=body.alertId, notes=body.notes)
    db.add(order)
    if alert and alert.status == "open":
        alert.status, alert.acknowledged_at, alert.assignee = "acknowledged", now(db), alert.assignee or body.assignee or user.name
    audit(db, user, "work_order.create", order.id, {"machine": body.machine, "alert": body.alertId})
    db.commit()
    return work_order_json(order)


@router.patch("/work-orders/{order_id}")
def change_work_order(order_id: str, body: WorkOrderChange, db: Session = Depends(get_db), user: m.User = Depends(require("workorders:manage"))):
    order = db.get(m.WorkOrder, order_id)
    if order is None:
        raise HTTPException(404, "Unknown work order")
    if body.status:
        order.status = body.status
        order.completed_at = now(db) if body.status == "done" else None
    if body.assignee is not None:
        order.assignee = body.assignee or None
    if body.priority:
        order.priority = body.priority
    audit(db, user, "work_order.update", order_id, body.model_dump(exclude_none=True))
    db.commit()
    return work_order_json(order)


class Decision(BaseModel):
    title: str
    status: Literal["accepted", "dismissed"] | None  # null withdraws the decision
    targets: list[str] = []
    evidence: list[dict] = []


@router.put("/recommendations/{key}/decision")
def decide(key: str, body: Decision, db: Session = Depends(get_db), user: m.User = Depends(require("recommendations:decide"))):
    row = db.get(m.RecommendationDecision, key)
    if body.status is None:
        if row:
            db.delete(row)
    else:
        row = row or m.RecommendationDecision(key=key)
        row.title, row.status, row.targets, row.evidence, row.decided_by, row.decided_at = body.title, body.status, body.targets, body.evidence, user.id, now(db)
        db.add(row)
    audit(db, user, "recommendation.decide", key, {"status": body.status})
    db.commit()
    return {"key": key, "status": body.status}


@router.put("/assumptions")
def set_assumptions(body: dict[str, float], db: Session = Depends(get_db), user: m.User = Depends(require("assumptions:edit"))):
    for key, value in body.items():
        row = db.get(m.Assumption, key)
        if row is None:
            raise HTTPException(422, f"Unknown assumption: {key}")
        if not row.spec["min"] <= value <= row.spec["max"]:
            raise HTTPException(422, f"{row.spec['label']} must be between {row.spec['min']} and {row.spec['max']}")
        row.value = value
    audit(db, user, "assumptions.update", ",".join(body), body)
    db.commit()
    return assumptions_json(db)


@router.get("/audit")
def audit_log(limit: int = 50, db: Session = Depends(get_db), user: m.User = Depends(require("assumptions:edit"))):
    rows = db.scalars(select(m.AuditEntry).order_by(m.AuditEntry.id.desc()).limit(min(limit, 500)))
    return [{"at": r.at.isoformat(timespec="seconds"), "user": r.user_id, "action": r.action, "target": r.target, "detail": r.detail} for r in rows]
