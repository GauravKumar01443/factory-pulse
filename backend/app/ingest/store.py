"""Single write path for sensor readings, whatever protocol they arrived on."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects import postgresql, sqlite

from ..db import Session
from ..models import Sensor, SensorReading


def store_readings(db: Session, readings: list[tuple[str, datetime, float]]) -> tuple[int, int]:
    """Store readings, replacing any earlier value for the same sensor and time. Returns (stored, rejected)."""
    wanted = {r[0] for r in readings}
    known = set(db.scalars(select(Sensor.id).where(Sensor.id.in_(wanted), Sensor.kind != "kw")))
    rows = {(s, t): v for s, t, v in readings if s in known}
    if rows:
        dialect = postgresql if db.bind.dialect.name == "postgresql" else sqlite
        stmt = dialect.insert(SensorReading).values([{"sensor_id": s, "ts": t, "value": v} for (s, t), v in rows.items()])
        db.execute(stmt.on_conflict_do_update(index_elements=["sensor_id", "ts"], set_={"value": stmt.excluded.value}))
        db.commit()
    return len(rows), sum(1 for r in readings if r[0] not in known)
