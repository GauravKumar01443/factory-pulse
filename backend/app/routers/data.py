import hmac
from datetime import datetime

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import models as m
from ..config import INGEST_KEY
from ..db import Session, get_db
from ..ingest.store import receive
from ..kpi import kpis
from ..security import current_user
from ..pipeline import close_hour, meta_of
from ..snapshot import dataset, decisions_json, iso, live, work_order_json

router = APIRouter(tags=["data"], dependencies=[Depends(current_user)])


@router.get("/dataset")
def get_dataset(db: Session = Depends(get_db)):
    """Everything the web client needs, from one consistent read."""
    return dataset(db)


@router.get("/kpis")
def get_kpis(factory: str, day_from: int = Query(ge=0), day_to: int = Query(ge=0), line: str | None = None, machine: str | None = None, db: Session = Depends(get_db)):
    if day_to < day_from:
        raise HTTPException(422, "day_to must not be before day_from")
    if db.get(m.Factory, factory) is None:
        raise HTTPException(404, "Unknown factory")
    return kpis(db, factory, day_from, day_to, line, machine)


@router.get("/live")
def get_live(after: int = Query(ge=0), rev: int = -1, db: Session = Depends(get_db)):
    """Poll for changes. Answers {"changed": false} when nothing happened since revision `rev`."""
    meta = meta_of(db)
    if meta.get("rev", 0) == rev:
        return {"changed": False}
    if after > meta["hours"]:
        raise HTTPException(409, "The plant data was reset. Reload the page.")
    return {"changed": True, **live(db, after)}


@router.get("/readings")
def get_readings(sensor: str, since: datetime, until: datetime, db: Session = Depends(get_db)):
    if db.get(m.Sensor, sensor) is None:
        raise HTTPException(404, "Unknown sensor")
    R = m.SensorReading
    rows = db.execute(select(R.ts, R.value).where(R.sensor_id == sensor, R.ts >= since, R.ts < until).order_by(R.ts).limit(10000))
    return [{"ts": iso(t), "value": v} for t, v in rows]


class Reading(BaseModel):
    sensor: str
    ts: datetime
    value: float = Field(allow_inf_nan=False)


def gateway(x_ingest_key: str = Header()):
    """Plant systems use a shared key, not a personal sign-in."""
    if not hmac.compare_digest(x_ingest_key, INGEST_KEY):
        raise HTTPException(401, "Unknown ingest key")


ingest = APIRouter(prefix="/ingest", tags=["ingest"], dependencies=[Depends(gateway)])


@ingest.post("/readings", status_code=202)
def post_readings(batch: list[Reading], db: Session = Depends(get_db)):
    """Raw sensor readings. A reading from a later hour closes the hours before it."""
    if len(batch) > 5000:
        raise HTTPException(413, "Send at most 5,000 readings per call")
    try:
        stored, rejected = receive(db, [(r.sensor, r.ts.replace(tzinfo=None), r.value) for r in batch])
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"stored": stored, "rejected": rejected}


@ingest.post("/hour", status_code=202)
def post_hour(report: dict, db: Session = Depends(get_db)):
    """One finished hour from the plant: readings, production, stops, maintenance and work order progress."""
    try:
        meta = close_hour(db, report)
    except (ValueError, KeyError, TypeError) as exc:
        db.rollback()
        raise HTTPException(409 if isinstance(exc, ValueError) else 422, f"Report refused: {exc}") from exc
    return {"hours": meta["hours"], "clock": meta["clock"]}


@ingest.get("/plant")
def plant_view(db: Session = Depends(get_db)):
    """What a plant system needs to start or resume: the full dataset."""
    return dataset(db)


@ingest.get("/instructions")
def instructions(db: Session = Depends(get_db)):
    """Work orders and accepted measures for the plant to carry out."""
    return {"hours": meta_of(db)["hours"], "workOrders": [work_order_json(w) for w in db.scalars(select(m.WorkOrder).order_by(m.WorkOrder.id))], "decisions": decisions_json(db)}
