"""Degradation and sensor physics shared by the training fleet and the demo plants.

Time here is counted in operating hours, because wear accumulates when a machine runs.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .plant import FAILURE_MODES, Kind

SENSORS = ("vib", "temp", "pres", "cur")
SUDDEN_FAULT_MTBF = 5200  # operating hours between major faults that give no sensor warning


@dataclass
class History:
    d: np.ndarray  # degradation, 0 = new, 1 = failed
    mode: np.ndarray  # index into MODE_KEYS, -1 when healthy
    since: np.ndarray  # operating hours since last maintenance
    failures: list[tuple[int, str]]
    services: list[tuple[int, str | None]]  # planned service, with the fault found (if any)


MODE_KEYS = list(FAILURE_MODES)


def simulate_history(hours: int, kind: Kind, rng: np.random.Generator, developing=None) -> History:
    """Simulate one machine: incubate, develop a fault, then fail or be caught at a planned service.

    `developing` = (mode, onset hours before the end, hours after the end at which it would fail) forces
    the closing episode, used to place visible story beats in the demo plant.
    """
    d = np.zeros(hours)
    mode = np.full(hours, -1)
    since = np.zeros(hours)
    failures: list[tuple[int, str]] = []
    services: list[tuple[int, str | None]] = []

    forced_from = hours - developing[1] if developing else None
    interval = int(rng.integers(420, 640))
    next_service = int(rng.integers(60, interval))
    t = 0
    last = -int(rng.integers(0, 300))

    def episode(now: int):
        start = now + rng.exponential(1500)
        length = float(np.clip(rng.lognormal(np.log(330), 0.45), 120, 900))
        return start, length, str(rng.choice(kind.modes))

    start, length, m = episode(0)
    if rng.random() < 0.35:
        start = -rng.uniform(0, 0.6) * length
    forced = False
    while t < hours:
        if forced_from is not None and not forced and t >= forced_from:
            m, onset, after = developing
            start, length, forced = float(forced_from), float(onset + after), True
            next_service = hours + 40
        p = max(0.0, (t - start) / length)
        if forced_from is not None and not forced and p > 0 and start + length > forced_from - 40:
            start = hours * 2.0  # keep the run-up to the forced episode clean
            p = 0.0
        if p >= 1:
            failures.append((t, m))
            last = t
            start, length, m = episode(t + 1)
            p = 0.0
        elif not forced and rng.random() < 1 / SUDDEN_FAULT_MTBF:
            failures.append((t, "electrical"))
        elif t >= next_service:
            found = None
            if p**1.8 > 0.30 and rng.random() < 0.6:
                found = m
                start, length, m = episode(t + 1)
                p = 0.0
            services.append((t, found))
            last = t
            next_service = t + interval
        d[t] = p**1.8
        mode[t] = MODE_KEYS.index(m) if p > 0 else -1
        since[t] = t - last
        t += 1
    return History(d, mode, since, failures, services)


def machine_baseline(kind: Kind, rng: np.random.Generator) -> dict[str, float | None]:
    """Commissioning baseline: the reading of this specific machine when healthy and loaded."""
    return {
        "vib": round(kind.vib * rng.uniform(0.85, 1.15), 2),
        "temp": round(kind.temp * rng.uniform(0.95, 1.05), 1),
        "pres": None if kind.pres is None else round(kind.pres * rng.uniform(0.97, 1.03), 1),
        "cur": round(kind.cur * rng.uniform(0.93, 1.07), 1),
    }


def alarm_limits(base: dict[str, float | None]) -> dict[str, float | None]:
    """Alarm limits as fixed offsets from the commissioning baseline."""
    return {
        "vib": round(base["vib"] * 2.8, 2),
        "temp": round(base["temp"] + 20, 1),
        "pres": None if base["pres"] is None else round(base["pres"] * 0.80, 1),
        "cur": round(base["cur"] * 1.20, 1),
    }


def running_readings(h: History, base, rng: np.random.Generator) -> dict[str, np.ndarray | None]:
    """Hourly mean sensor readings while the machine runs."""
    n = len(h.d)
    load = 1 + np.repeat(rng.normal(0, 0.022, n // 8 + 1), 8)[:n]  # changes from shift to shift
    drift = np.cumsum(rng.normal(0, 0.05, n))
    drift -= np.linspace(0, drift[-1], n)
    eff = {s: np.zeros(n) for s in SENSORS}
    for i, key in enumerate(MODE_KEYS):
        sel = h.mode == i
        for s in SENSORS:
            eff[s][sel] = FAILURE_MODES[key]["effect"][s]
    out: dict[str, np.ndarray | None] = {
        "vib": base["vib"] * (1 + eff["vib"] * h.d) * load * rng.normal(1, 0.055, n),
        "temp": base["temp"] + eff["temp"] * h.d + drift + (load - 1) * 40 + rng.normal(0, 0.8, n),
        "pres": None,
        "cur": base["cur"] * (1 + eff["cur"] * h.d) * load * rng.normal(1, 0.012, n),
    }
    if base["pres"] is not None:
        out["pres"] = base["pres"] * (1 + eff["pres"] * h.d) * rng.normal(1, 0.010, n)
    return out
