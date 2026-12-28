from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import models as m
from ..db import Session, get_db
from ..kpi import kpis
from ..security import current_user
from ..snapshot import dataset, iso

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


@router.get("/machines/{machine_id}")
def get_machine(machine_id: str, db: Session = Depends(get_db)):
    x = db.get(m.Machine, machine_id)
    if x is None:
        raise HTTPException(404, "Unknown machine")
    pred = db.scalars(select(m.Prediction).where(m.Prediction.machine_id == machine_id)).first()
    return {"id": x.id, "name": x.name, "kind": x.kind, "line": x.line_id, "baseline": x.baseline, "limits": x.limits, "prediction": pred.result if pred else None}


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


ingest = APIRouter(prefix="/ingest", tags=["ingest"])


@ingest.post("/readings", status_code=202)
def post_readings(batch: list[Reading], db: Session = Depends(get_db), user: m.User = Depends(current_user)):
    """HTTP path into the same store the MQTT subscriber writes to."""
    from ..ingest.store import store_readings

    if len(batch) > 5000:
        raise HTTPException(413, "Send at most 5,000 readings per call")
    stored, rejected = store_readings(db, [(r.sensor, r.ts.replace(tzinfo=None), r.value) for r in batch])
    return {"stored": stored, "rejected": rejected}
