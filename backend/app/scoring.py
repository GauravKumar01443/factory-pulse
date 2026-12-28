"""Scores a machine from its hourly telemetry. web/src/lib/scoring.ts does the same; a test keeps them equal.

Plain arithmetic on exported model weights, so the running service needs no machine-learning library.
"""

from __future__ import annotations

import math

WINDOW, LOOKBACK = 24, 72
WEIGHTS = {"vib": 0.35, "temp": 0.25, "pres": 0.20, "cur": 0.20}
SPAN = {"vib": 180.0, "temp": 20.0, "pres": 20.0, "cur": 20.0}


def features(tel: dict, base: dict, scale: dict, start: int, end: int, since: float) -> list[float]:
    """Seven features from running hours in [start, end). `start` is the hour after the last service."""
    keep = WINDOW + LOOKBACK
    hours: list[int] = []
    for h in range(end - 1, start - 1, -1):
        if tel["cur"][h] / scale["cur"] >= base["cur"] * 0.8:  # skip hours with long stops
            hours.append(h)
            if len(hours) == keep:
                break
    hours.reverse()
    if not hours:
        return [0.0] * 6 + [float(since)]
    back = max(0, len(hours) - 1 - LOOKBACK)

    def level(kind: str, last: int) -> float:
        rows = hours[max(0, last + 1 - WINDOW) : last + 1]
        return sum(tel[kind][h] for h in rows) / len(rows) / scale[kind]

    now, was = len(hours) - 1, back
    vib, vib0 = (level("vib", now) / base["vib"] - 1) * 100, (level("vib", was) / base["vib"] - 1) * 100
    temp, temp0 = level("temp", now) - base["temp"], level("temp", was) - base["temp"]
    pres = 0.0 if base["pres"] is None else (1 - level("pres", now) / base["pres"]) * 100
    cur = (level("cur", now) / base["cur"] - 1) * 100
    return [vib, vib - vib0, temp, temp - temp0, pres, cur, float(since)]


def score(x: list[float], base: dict, model: dict, modes: dict) -> dict:
    contrib = [(v - m) / s * c for v, m, s, c in zip(x, model["mean"], model["scale"], model["coef"])]
    risk = 1 / (1 + math.exp(-(model["intercept"] + sum(contrib))))
    clip = lambda v, lo, hi: min(max(v, lo), hi)
    inputs = [math.sqrt(max(x[i], 0)) for i in (0, 2, 4, 5)] + [clip(x[i], -20, 120) / 20 for i in (1, 3)] + [x[6] / 400]
    log_h = model["rulIntercept"] + sum(a * b for a, b in zip(inputs, model["rulCoef"]))
    life = lambda extra: int(clip(math.exp(log_h + extra) - 10, 0, model["rulCap"]))
    used = [k for k in WEIGHTS if base[k] is not None]
    severity = {k: clip(v / SPAN[k], 0, 1) for k, v in zip(("vib", "temp", "pres", "cur"), (x[0], x[2], x[4], x[5]))}
    mean = sum(severity[k] * WEIGHTS[k] for k in used) / sum(WEIGHTS[k] for k in used)
    health = 100 * (1 - 0.6 * max(severity[k] for k in used) - 0.4 * mean)
    return {
        "prob": round(risk, 4), "health": round(health, 1), "rul": life(0), "rulLow": life(model["rulBand"][0]), "rulHigh": life(model["rulBand"][1]),
        "features": [round(v, 2) for v in x], "contributions": [round(v, 3) for v in contrib], "mode": likely_mode(x, risk, modes),
    }


def likely_mode(x: list[float], risk: float, modes: dict) -> dict | None:
    """Cosine similarity between the sensor pattern and each known failure signature."""
    if risk < 0.15:
        return None
    v = [x[0] / 100, x[2] / 20, max(x[4], 0) / 20, max(x[5], 0) / 20]
    best, top = None, -1.0
    for key, spec in modes.items():
        u = spec["signature"]
        nu, nv = math.hypot(*u), math.hypot(*v)
        if nu and nv:
            c = sum(a * b for a, b in zip(u, v)) / (nu * nv)
            if c > top:
                best, top = key, c
    return {"key": best, "match": round(top, 2)} if best else None
