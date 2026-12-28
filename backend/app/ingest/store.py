"""Single write path for sensor readings, whatever protocol they arrived on."""

from datetime import datetime
from itertools import groupby

from sqlalchemy import select
from sqlalchemy.dialects import postgresql, sqlite

from ..db import Session
from ..models import Sensor, SensorReading


MAX_GAP_HOURS = 48  # a reading further ahead than this is more likely a wrong clock than a long outage


def store_readings(db: Session, readings: list[tuple[str, datetime, float]], commit: bool = True) -> tuple[int, int]:
    """Store readings, replacing any earlier value for the same sensor and time. Returns (stored, rejected)."""
    wanted = {r[0] for r in readings}
    known = set(db.scalars(select(Sensor.id).where(Sensor.id.in_(wanted), Sensor.kind != "kw")))
    rows = {(s, t): v for s, t, v in readings if s in known}
    if rows:
        dialect = postgresql if db.bind.dialect.name == "postgresql" else sqlite
        stmt = dialect.insert(SensorReading).values([{"sensor_id": s, "ts": t, "value": v} for (s, t), v in rows.items()])
        db.execute(stmt.on_conflict_do_update(index_elements=["sensor_id", "ts"], set_={"value": stmt.excluded.value}))
        if commit:
            db.commit()
    return len(rows), sum(1 for r in readings if r[0] not in known)


def receive(db: Session, readings: list[tuple[str, datetime, float]]) -> tuple[int, int]:
    """Store raw readings in time order. When one arrives from a later hour, every earlier hour is closed and scored."""
    from ..pipeline import close_hour, meta_of

    stored = rejected = 0
    for hour, batch in groupby(sorted(readings, key=lambda r: r[1]), key=lambda r: r[1].replace(minute=0, second=0, microsecond=0)):
        meta = meta_of(db)
        behind = int((hour - datetime.fromisoformat(meta["clock"])).total_seconds() // 3600)
        if behind > MAX_GAP_HOURS:
            raise ValueError(f"Reading is {behind} hours ahead of the plant clock")
        for _ in range(behind):
            close_hour(db, {})
        a, b = store_readings(db, list(batch))
        stored, rejected = stored + a, rejected + b
    return stored, rejected
