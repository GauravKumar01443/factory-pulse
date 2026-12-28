"""Relational model. Factory > line > machine > sensor > reading, with events hanging off machines."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, BigInteger, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Factory(Base):
    __tablename__ = "factories"
    id: Mapped[str] = mapped_column(String(8), primary_key=True)
    name: Mapped[str]
    short: Mapped[str]
    city: Mapped[str]
    country: Mapped[str]
    lines: Mapped[list[Line]] = relationship(back_populates="factory", order_by="Line.id")


class Line(Base):
    __tablename__ = "production_lines"
    id: Mapped[str] = mapped_column(String(8), primary_key=True)
    factory_id: Mapped[str] = mapped_column(ForeignKey("factories.id"))
    name: Mapped[str]
    product: Mapped[str]
    target_oee: Mapped[float]
    margin_sek: Mapped[float]
    price_sek: Mapped[float]
    factory: Mapped[Factory] = relationship(back_populates="lines")
    machines: Mapped[list[Machine]] = relationship(back_populates="line", order_by="Machine.id")


class Machine(Base):
    __tablename__ = "machines"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("production_lines.id"), index=True)
    name: Mapped[str]
    kind: Mapped[str]
    cycle: Mapped[Optional[float]]  # ideal seconds per unit, null for support equipment
    installed: Mapped[int]
    x: Mapped[int]
    y: Mapped[int]
    rated_kw: Mapped[float]
    baseline: Mapped[dict] = mapped_column(JSON)
    limits: Mapped[dict] = mapped_column(JSON)
    under_maintenance: Mapped[bool]
    line: Mapped[Line] = relationship(back_populates="machines")


class Sensor(Base):
    __tablename__ = "sensors"
    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), index=True)
    kind: Mapped[str] = mapped_column(String(8))
    name: Mapped[str]
    unit: Mapped[str]


class SensorReading(Base):
    """Time series. On PostgreSQL this is the table to turn into a TimescaleDB hypertable (docs/ARCHITECTURE.md)."""

    __tablename__ = "sensor_readings"
    sensor_id: Mapped[str] = mapped_column(ForeignKey("sensors.id"), primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, primary_key=True)
    value: Mapped[float]


class EnergyConsumption(Base):
    __tablename__ = "energy_consumption"
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, primary_key=True)
    kwh: Mapped[float]


class ProductionRecord(Base):
    """One machine, one shift. All durations in minutes."""

    __tablename__ = "production_records"
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), primary_key=True)
    day: Mapped[int] = mapped_column(Integer, primary_key=True)  # production day, counted from the dataset start
    shift: Mapped[int] = mapped_column(Integer, primary_key=True)
    scheduled: Mapped[int]
    planned_maintenance: Mapped[int]
    changeover: Mapped[int]
    breakdown: Mapped[int]
    material_shortage: Mapped[int]
    operator: Mapped[int]
    maintenance_delay: Mapped[int]
    run: Mapped[int]
    count: Mapped[int]
    rejects: Mapped[int]
    scrap: Mapped[int]


class LineTarget(Base):
    __tablename__ = "line_shift_output"
    line_id: Mapped[str] = mapped_column(ForeignKey("production_lines.id"), primary_key=True)
    day: Mapped[int] = mapped_column(Integer, primary_key=True)
    shift: Mapped[int] = mapped_column(Integer, primary_key=True)
    target: Mapped[int]
    started: Mapped[int]
    good: Mapped[int]


class DefectRecord(Base):
    __tablename__ = "defect_records"
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    day: Mapped[int]
    shift: Mapped[int]
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), index=True)
    type: Mapped[str]
    qty: Mapped[int]


class DowntimeEvent(Base):
    __tablename__ = "downtime_events"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("production_lines.id"), index=True)
    machine_id: Mapped[Optional[str]] = mapped_column(ForeignKey("machines.id"))  # null when the whole line stopped
    scope: Mapped[str] = mapped_column(String(8))
    machines: Mapped[int]  # number of machines stopped
    at: Mapped[datetime] = mapped_column(DateTime, index=True)
    start_min: Mapped[int] = mapped_column(BigInteger)
    minutes: Mapped[int]
    category: Mapped[str] = mapped_column(String(24))
    cause: Mapped[str]
    mode: Mapped[Optional[str]]


class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), index=True)
    at: Mapped[datetime] = mapped_column(DateTime)
    start_min: Mapped[int] = mapped_column(BigInteger)
    type: Mapped[str]
    finding: Mapped[str]
    minutes: Mapped[int]
    labour_hours: Mapped[float]
    parts_cost: Mapped[int]
    technician: Mapped[str]


class Prediction(Base):
    __tablename__ = "predictions"
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), primary_key=True)
    model_version: Mapped[str] = mapped_column(String(24), primary_key=True)
    result: Mapped[dict] = mapped_column(JSON)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    name: Mapped[str]
    role: Mapped[str] = mapped_column(String(32))
    password_hash: Mapped[str]


class Alert(Base):
    __tablename__ = "alerts"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime, index=True)
    type: Mapped[str] = mapped_column(String(16))
    severity: Mapped[str] = mapped_column(String(12))
    title: Mapped[str]
    detail: Mapped[str] = mapped_column(Text)
    factory_id: Mapped[str] = mapped_column(ForeignKey("factories.id"))
    line_id: Mapped[Optional[str]] = mapped_column(ForeignKey("production_lines.id"))
    machine_id: Mapped[Optional[str]] = mapped_column(ForeignKey("machines.id"))
    rule: Mapped[str]
    status: Mapped[str] = mapped_column(String(16), index=True)
    assignee: Mapped[Optional[str]]
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime)


class WorkOrder(Base):
    __tablename__ = "work_orders"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    machine_id: Mapped[str] = mapped_column(ForeignKey("machines.id"), index=True)
    title: Mapped[str]
    type: Mapped[str] = mapped_column(String(24))
    priority: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(16), index=True)
    assignee: Mapped[Optional[str]]
    created_at: Mapped[datetime] = mapped_column(DateTime)
    due_at: Mapped[Optional[datetime]] = mapped_column(DateTime)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime)
    source: Mapped[str] = mapped_column(String(16))
    alert_id: Mapped[Optional[str]] = mapped_column(ForeignKey("alerts.id"))
    notes: Mapped[str] = mapped_column(Text, default="")


class RecommendationDecision(Base):
    """What a person decided about a generated recommendation, with the figures it showed at the time."""

    __tablename__ = "ai_recommendations"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str]
    status: Mapped[str] = mapped_column(String(16))  # accepted | dismissed
    decided_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime] = mapped_column(DateTime)
    targets: Mapped[list] = mapped_column(JSON)  # machines or line the measure acts on
    evidence: Mapped[list] = mapped_column(JSON)


class Assumption(Base):
    __tablename__ = "assumptions"
    key: Mapped[str] = mapped_column(String(48), primary_key=True)
    value: Mapped[float] = mapped_column(Float)
    spec: Mapped[dict] = mapped_column(JSON)


class AuditEntry(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(DateTime)
    user_id: Mapped[str] = mapped_column(String(48))
    action: Mapped[str]
    target: Mapped[str]
    detail: Mapped[dict] = mapped_column(JSON)


class MetaDocument(Base):
    __tablename__ = "dataset_meta"
    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)


Index("ix_production_day", ProductionRecord.day)
Index("ix_energy_ts", EnergyConsumption.ts)
Index("ix_readings_ts", SensorReading.ts)
