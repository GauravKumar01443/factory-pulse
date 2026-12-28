"""Builds the complete, deterministic demo dataset. One seed in, one dataset out.

Everything the product shows is derived from this dataset: `python -m sim.generate` writes
`artifacts/dataset.json`, which seeds the database and ships as the web demo's snapshot.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

from . import plant as P
from .ml import HORIZON, RiskModel, build_features
from .physics import alarm_limits, machine_baseline, running_readings, simulate_history

ROOT = Path(__file__).resolve().parents[2]
MIN_PER_DAY = 1440
TOTAL_MIN = P.DAYS * MIN_PER_DAY
CATS = ["planned_maintenance", "changeover", "breakdown", "material_shortage", "operator", "maintenance_delay"]
T0 = datetime.fromisoformat(P.START)

SUDDEN = [("Sensor or limit switch fault", 0.34), ("Part jam", 0.36), ("Drive trip", 0.18), ("Control system fault", 0.12)]
MATERIAL = [("Raw material not staged", 0.45), ("Supplier delivery late", 0.30), ("Wrong material delivered", 0.25)]
OPERATOR = [("No operator at station", 0.42), ("Setup adjustment", 0.36), ("Waiting for quality release", 0.22)]
DELAY = [("Waiting for spare part", 0.58), ("Waiting for technician", 0.42)]
DEFECTS = {
    "CNC machining centre": [("Dimension out of tolerance", 0.7), ("Surface defect", 0.3)],
    "CNC lathe": [("Dimension out of tolerance", 0.75), ("Surface defect", 0.25)],
    "Grinding machine": [("Surface defect", 0.7), ("Dimension out of tolerance", 0.3)],
    "Hydraulic press": [("Crack or split", 0.55), ("Dimension out of tolerance", 0.45)],
    "Induction furnace": [("Hardness out of range", 1.0)],
    "Washing station": [("Contamination", 1.0)],
    "Welding robot cell": [("Weld porosity", 1.0)],
    "Assembly station": [("Assembly error", 1.0)],
    "Conveyor drive": [("Handling damage", 1.0)],
    "Leak test bench": [("Leak test failure", 1.0)],
    "Packaging machine": [("Handling damage", 1.0)],
    "Cutting laser": [("Dimension out of tolerance", 0.6), ("Surface defect", 0.4)],
    "Press brake": [("Dimension out of tolerance", 0.8), ("Crack or split", 0.2)],
    "Paint booth": [("Coating defect", 1.0)],
}


def iso(minute: float) -> str:
    return (T0 + timedelta(minutes=float(minute))).strftime("%Y-%m-%dT%H:%M")


def pick(rng, options):
    names, w = zip(*options)
    return names[int(rng.choice(len(names), p=np.array(w) / sum(w)))]


class Builder:
    def __init__(self):
        self.rng = np.random.default_rng(P.SEED)
        self.model = RiskModel().fit()
        self.idx = {m.id: i for i, m in enumerate(P.MACHINES)}
        self.sched = np.zeros(TOTAL_MIN, bool)
        for day in range(P.DAYS):
            for s in range(3):
                if P.is_scheduled(day, s):
                    a = day * MIN_PER_DAY + s * 480
                    self.sched[a : a + 480] = True
        self.sched_hours = np.flatnonzero(self.sched[::60])  # calendar hour of each operating hour
        self.occ = np.full((len(P.MACHINES), TOTAL_MIN), -1, np.int8)
        self.events, self.maint = [], []

    # ---- downtime -------------------------------------------------------------------------------
    def place(self, machines, start, minutes, cat, cause, scope="machine", mode=None):
        """Book a stop on the first free scheduled minutes at or after `start`. Stops never overlap."""
        rows = [self.idx[m] for m in machines]
        free = self.sched & (self.occ[rows] < 0).all(axis=0)
        a = int(start)
        while a < TOTAL_MIN and not free[a]:
            a += 1
        b = a
        while b < TOTAL_MIN and b - a < minutes and free[b]:
            b += 1
        if b - a < 4:
            return None
        self.occ[rows, a:b] = CATS.index(cat)
        ev = {
            "machine": machines[0] if scope == "machine" else None,
            "line": P.MACHINES[rows[0]].line,
            "scope": scope,
            "machines": len(rows),
            "startMin": a,
            "minutes": b - a,
            "category": cat,
            "cause": cause,
            "mode": mode,
        }
        self.events.append(ev)
        return ev

    def record(self, machine, minute, kind, finding, minutes, labour_h, parts, tech=None):
        self.maint.append({
            "machine": machine, "startMin": int(minute), "type": kind, "finding": finding, "minutes": int(minutes),
            "labourHours": round(float(labour_h), 1), "partsCost": int(round(parts, -2)),
            "technician": tech or str(self.rng.choice(P.TECHNICIANS)),
        })

    def equipment(self):
        rng, n = self.rng, len(self.sched_hours)
        scripted = {m: (mode, before, after) for m, mode, before, after in P.DEVELOPING}
        self.hist, self.base, self.limits = {}, {}, {}
        for m in P.MACHINES:
            kind = P.KINDS[m.kind]
            seed = int(m.id[2:])
            for attempt in range(200):  # non-scripted machines should be quiet at the clock
                r = np.random.default_rng([P.SEED, seed, attempt])
                h = simulate_history(n, kind, r, scripted.get(m.id))
                if m.id in scripted or h.d[-1] < 0.04:
                    break
            self.hist[m.id] = h
            self.base[m.id] = machine_baseline(kind, r)
            self.limits[m.id] = alarm_limits(self.base[m.id])

        for m in P.MACHINES:
            h = self.hist[m.id]
            for t, found in h.services:
                dur = int(rng.integers(75, 170)) + (120 if found else 0)
                ev = self.place([m.id], self.sched_hours[t] * 60, dur, "planned_maintenance", "Preventive service")
                if ev:
                    label = f"{P.FAILURE_MODES[found]['label']} found early and repaired" if found else "Routine service, no fault found"
                    parts = P.FAILURE_MODES[found]["cost"] * rng.uniform(0.25, 0.4) if found else rng.uniform(1500, 5200)
                    self.record(m.id, ev["startMin"], "condition_based" if found else "preventive", label, ev["minutes"], ev["minutes"] / 60 * 1.5, parts)
            for t, mode in h.failures:
                start = self.sched_hours[t] * 60 + int(rng.integers(0, 60))
                dur = int(np.clip(rng.lognormal(np.log(215), 0.4), 90, 460))
                fm = P.FAILURE_MODES[mode]
                ev = self.place([m.id], start, dur, "breakdown", fm["label"], mode=mode)
                if ev:
                    self.record(m.id, ev["startMin"], "corrective", f"{fm['label']}: component failed in service", ev["minutes"], ev["minutes"] / 60 * 2.2, fm["cost"] * rng.uniform(0.8, 1.35))
                    if rng.random() < 0.55:  # the wait for a part or a technician follows on directly
                        self.place([m.id], start, int(rng.integers(45, 210)), "maintenance_delay", pick(rng, DELAY), mode=mode)
            t = rng.exponential(48)
            while t < n:  # short stops with no sensor precursor
                dur = int(np.clip(rng.lognormal(np.log(34), 0.62), 6, 160))
                ev = self.place([m.id], self.sched_hours[int(t)] * 60 + int(rng.integers(0, 60)), dur, "breakdown", pick(rng, SUDDEN))
                if ev and dur > 30:
                    self.record(m.id, ev["startMin"], "corrective", ev["cause"], ev["minutes"], ev["minutes"] / 60, rng.uniform(400, 4200))
                t += rng.exponential(48)

    def line_losses(self):
        rng = self.rng
        change_p = {"L1": 0.42, "L2": 0.62, "L3": 0.36, "L4": 0.30, "L5": 0.58, "L6": 0.34}
        for line in P.LINES:
            ids = [m.id for m in line.machines if m.cycle]
            for day in range(P.DAYS):
                for s in range(3):
                    if not P.is_scheduled(day, s):
                        continue
                    a = day * MIN_PER_DAY + s * 480
                    if rng.random() < change_p[line.id]:
                        # Line 2 changeovers got slower in the final five weeks (a new die set).
                        slow = 1.45 if line.id == "L2" and day > 55 else 1.0
                        self.place(ids, a + int(rng.integers(20, 380)), int(rng.normal(32, 7) * slow), "changeover", "Product changeover", "line")
                    # Line 3 had a supplier problem in the last ten days.
                    if rng.random() < (0.30 if line.id == "L3" and day >= 80 else 0.085):
                        self.place(ids, a + int(rng.integers(0, 380)), int(np.clip(rng.lognormal(np.log(44), 0.5), 12, 150)), "material_shortage",
                                   "Supplier delivery late" if line.id == "L3" and day >= 80 else pick(rng, MATERIAL), "line")
                    for mid in ids:
                        if rng.random() < (0.34 if s == 2 else 0.22):
                            self.place([mid], a + int(rng.integers(0, 440)), int(np.clip(rng.lognormal(np.log(19), 0.5), 5, 70)), "operator", pick(rng, OPERATOR))

    # ---- telemetry ------------------------------------------------------------------------------
    def telemetry(self):
        H, rng = P.HOURS, self.rng
        self.run_share = np.zeros((len(P.MACHINES), H))
        self.readings, self.tel, self.kw = {}, {}, np.zeros((len(P.MACHINES), H))
        hours = np.arange(H)
        for m in P.MACHINES:
            i, kind = self.idx[m.id], P.KINDS[m.kind]
            r = np.random.default_rng([P.SEED, int(m.id[2:]), 999])
            rd = running_readings(self.hist[m.id], self.base[m.id], r)
            self.readings[m.id] = rd
            run = (self.sched & (self.occ[i] < 0)).reshape(H, 60).mean(axis=1)
            self.run_share[i] = run
            on = np.zeros(H, bool)
            on[self.sched_hours] = True
            full = {}
            idle = {"vib": 0.12, "cur": self.base[m.id]["cur"] * 0.08, "pres": None, "temp": None}
            for s in ("vib", "temp", "pres", "cur"):
                if rd[s] is None:
                    full[s] = None
                    continue
                x = np.zeros(H)
                x[self.sched_hours] = rd[s]
                if s in ("vib", "cur"):
                    x = x * run + idle[s] * (1 - run) * r.uniform(0.9, 1.1, H)
                elif s == "pres":
                    stopped = ~on
                    x[stopped] = self.base[m.id]["pres"] * 0.35 * r.uniform(0.98, 1.02, int(stopped.sum()))
                else:  # temperature decays towards the hall when stopped
                    cur = 21.0
                    for h in range(H):
                        aim = x[h] if on[h] and run[h] > 0.3 else 21.5
                        cur += (aim - cur) * (0.75 if aim > cur else 0.28)
                        x[h] = cur if not (on[h] and run[h] > 0.3 and abs(aim - cur) < 2.5) else aim
                full[s] = x
            self.tel[m.id] = full

            load = np.ones(H)
            load[self.sched_hours] = 1 + 0.10 * self.hist[m.id].d + np.repeat(r.normal(0, 0.02, len(self.sched_hours) // 8 + 1), 8)[: len(self.sched_hours)]
            idle_share = min(kind.idle * m.idle_factor, 0.8)
            closed = np.where(on, 1.0, 0.72)  # some equipment is switched off outside shifts
            if m.id == "M-206":  # a compressed-air leak that has grown over the last four weeks
                leak = np.clip((hours - (H - 28 * 24)) / (28 * 24), 0, 1)
                load, closed = load * (1 + 0.16 * leak), closed * (1 + 0.55 * leak)
            if m.id == "M-202":  # heater left at holding temperature over the last weekend
                sel = (hours >= 84 * 24 + 8) & (hours < 86 * 24)
                closed = np.where(sel, closed * 2.1, closed)
            self.kw[i] = kind.kw * (load * run + idle_share * closed * (1 - run)) * r.normal(1, 0.018, H)

    # ---- production -----------------------------------------------------------------------------
    def production(self):
        rng = self.rng
        self.prod, self.targets, self.defects = [], [], []
        for line in P.LINES:
            makers = [m for m in line.machines if m.cycle]
            slowest = max(m.cycle for m in makers)
            for day in range(P.DAYS):
                for s in range(3):
                    if not P.is_scheduled(day, s):
                        continue
                    a = day * MIN_PER_DAY + s * 480
                    op = int(np.searchsorted(self.sched_hours, a // 60 + 4))
                    rows, cap = [], []
                    for m in line.machines:
                        i = self.idx[m.id]
                        counts = np.bincount(self.occ[i, a : a + 480] + 1, minlength=7)
                        run = int(counts[0])
                        d = float(self.hist[m.id].d[op])
                        rows.append((m, counts, run, d))
                        if m.cycle:
                            speed = rng.normal(0.935, 0.02) - 0.09 * d - (0.02 if s == 2 else 0)
                            cap.append(run * 60 / m.cycle * min(speed, 0.995))
                    units = int(min(cap))
                    self.targets.append([day, s, line.id, int(480 * 60 / slowest * 0.80), None, None])
                    started = units
                    for m, counts, run, d in rows:
                        count = rejects = scrap = 0
                        if m.cycle:
                            count = units
                            rate = 0.0048 * rng.uniform(0.6, 1.4) + 0.024 * d + (0.0015 if s == 2 else 0)
                            rejects = int(rng.binomial(count, min(rate, 0.3))) if count else 0
                            scrap = int(rng.binomial(rejects, 0.62)) if rejects else 0
                            units = count - scrap
                            if rejects:
                                split = rng.multinomial(rejects, [w for _, w in DEFECTS[m.kind]])
                                for (name, _), q in zip(DEFECTS[m.kind], split):
                                    if q:
                                        self.defects.append([day, s, self.idx[m.id], name, int(q)])
                        self.prod.append([day, s, self.idx[m.id], 480, *[int(c) for c in counts[1:7]], run, count, rejects, scrap])
                    self.targets[-1][4], self.targets[-1][5] = started, units

    # ---- predictions ----------------------------------------------------------------------------
    def predictions(self):
        self.pred = {}
        w = {"vib": 0.35, "temp": 0.25, "pres": 0.20, "cur": 0.20}
        self.health_weights = w
        ends = [int(np.searchsorted(self.sched_hours, (d + 1) * 24)) - 1 for d in range(P.DAYS)]
        for m in P.MACHINES:
            h, base, lim = self.hist[m.id], self.base[m.id], self.limits[m.id]
            X = build_features(self.readings[m.id], base, h.since)[ends]
            prob, contrib, rul, lo, hi = self.model.score(X)
            level = {"vib": X[:, 0], "temp": X[:, 2], "pres": X[:, 4], "cur": X[:, 5]}
            span = {"vib": 180.0, "temp": 20.0, "pres": 20.0, "cur": 20.0}
            sev = {s: np.clip(level[s] / span[s], 0, 1) for s in w}
            use = {s: v for s, v in w.items() if base[s] is not None}
            mean = sum(sev[s] * v for s, v in use.items()) / sum(use.values())
            top = np.max([sev[s] for s in use], axis=0)
            health = 100 * (1 - 0.6 * top - 0.4 * mean)
            self.pred[m.id] = {
                "prob": [round(float(x), 4) for x in prob],
                "health": [round(float(x), 1) for x in health],
                "rul": [int(x) for x in rul],
                "rulLow": int(lo[-1]), "rulHigh": int(hi[-1]),
                "features": [round(float(x), 2) for x in X[-1]],
                "contributions": [round(float(x), 3) for x in contrib[-1]],
                "mode": self.likely_mode(X[-1], prob[-1]),
                "operatingHoursSinceService": int(h.since[-1]),
            }

    @staticmethod
    def likely_mode(x, prob):
        """Match the pattern of sensor changes to the closest known failure signature (cosine similarity)."""
        if prob < 0.15:
            return None
        v = np.array([x[0] / 100, x[2] / 20, max(x[4], 0) / 20, max(x[5], 0) / 20])
        best, score = None, -1.0
        for key, fm in P.FAILURE_MODES.items():
            e = fm["effect"]
            u = np.array([e["vib"], e["temp"] / 20, -e["pres"] / 0.2, e["cur"] / 0.2])
            if not u.any():
                continue
            c = float(v @ u / (np.linalg.norm(v) * np.linalg.norm(u) + 1e-9))
            if c > score:
                best, score = key, c
        return {"key": best, "match": round(score, 2)}

    # ---- alerts and work orders -----------------------------------------------------------------
    def alerts_and_orders(self):
        A, W, rng = [], [], np.random.default_rng([P.SEED, 5])
        clock = TOTAL_MIN
        staff = {"equipment": "Maja Holm", "maintenance": "Maja Holm", "energy": "Johan Nyberg", "production": "Erik Sandberg", "downtime": "Erik Sandberg"}

        def add(minute, kind, sev, title, detail, factory, line, machine, rule, closes=None):
            age = clock - minute
            status, who, acked, done = "open", None, None, None
            if closes is not None:
                status, who = "resolved", staff[kind]
                acked, done = minute + int(rng.integers(6, 70)), max(int(closes), minute + 75)
            elif kind in ("production", "downtime") and age > 2 * MIN_PER_DAY:
                status, who = "resolved", staff[kind]
                acked, done = minute + int(rng.integers(6, 70)), minute + int(rng.integers(90, 900))
            elif age > 2 * MIN_PER_DAY:
                status, who, acked = "acknowledged", staff[kind], minute + int(rng.integers(10, 120))
            A.append({"at": iso(minute), "type": kind, "severity": sev, "title": title, "detail": detail, "factory": factory, "line": line,
                      "machine": machine, "rule": rule, "status": status, "assignee": who,
                      "acknowledgedAt": iso(acked) if acked else None, "resolvedAt": iso(done) if done else None})

        for m in P.MACHINES:
            line, pr = P.LINE_BY_ID[m.line], self.pred[m.id]["prob"]
            fixes = sorted(r["startMin"] for r in self.maint if r["machine"] == m.id and (r["type"] != "corrective" or "component failed" in r["finding"]))
            state = 0
            for d in range(P.DAYS):
                lvl = 2 if pr[d] >= 0.6 else 1 if pr[d] >= 0.25 else 0
                at = (d + 1) * MIN_PER_DAY - 20
                if lvl > state:
                    closes = next((x for x in fixes if x > at), None)
                    add(at, "equipment", "critical" if lvl == 2 else "warning", f"{m.id} failure risk reached {pr[d]:.0%}",
                        f"{m.name}: the model puts the chance of failure within {HORIZON} operating hours at {pr[d]:.0%}.",
                        line.factory, line.id, m.id, f"Failure risk at or above {'60' if lvl == 2 else '25'}%", closes)
                if lvl == 0 or lvl > state:
                    state = lvl
            since = self.pred[m.id]["operatingHoursSinceService"]
            if since > 420 and m.id != P.IN_MAINTENANCE:
                add(clock - 60 * int(rng.integers(3, 60)), "maintenance", "warning" if since > 520 else "info", f"{m.id} service {'overdue' if since > 520 else 'due soon'}",
                    f"{m.name} has run {since} operating hours since its last service. The service interval is 520 hours.", line.factory, line.id, m.id, "Service interval 520 operating hours")

        for ev in self.events:
            if ev["category"] in ("breakdown", "material_shortage", "maintenance_delay") and ev["minutes"] >= 110 and ev["scope"] == "machine" or ev["category"] == "material_shortage" and ev["minutes"] >= 80:
                line = P.LINE_BY_ID[ev["line"]]
                where = ev["machine"] or line.name
                add(ev["startMin"] + 30, "downtime", "critical" if ev["minutes"] >= 240 else "warning", f"{where} stopped for {ev['minutes']} min",
                    f"{ev['cause']}. Logged as {ev['category'].replace('_', ' ')}.", line.factory, line.id, ev["machine"], "Unplanned stop of 110 min or more (80 min for a whole line)")

        for day, s, lid, target, _, out in self.targets:
            if out < target * 0.55:
                line = P.LINE_BY_ID[lid]
                add(day * MIN_PER_DAY + s * 480 + 470, "production", "warning", f"{line.name} output {1 - out / target:.0%} below target",
                    f"{P.SHIFTS[s]['name']} shift made {out} good units against a target of {target}.", line.factory, lid, None, "Shift output below 55% of target")

        H = P.HOURS
        closed = np.ones(H, bool)
        closed[self.sched_hours] = False
        for m in P.MACHINES:
            i, line = self.idx[m.id], P.LINE_BY_ID[m.line]
            wk = [self.kw[i, w * 168 : (w + 1) * 168][closed[w * 168 : (w + 1) * 168]].mean() for w in range(13)]
            for w in range(4, 13):
                ref = np.median(wk[max(0, w - 6) : w])
                if wk[w] > ref * 1.25 and wk[w] - ref > 3:
                    # Week w starts on a Saturday; the closed hours are the weekend that opens it.
                    at = w * 168 * 60 + 2 * MIN_PER_DAY + 30
                    add(at, "energy", "warning", f"{m.id} closed-hours load {wk[w] / ref - 1:.0%} above normal",
                        f"{m.name} averaged {wk[w]:.0f} kW while the plant was closed. The previous weeks' median was {ref:.0f} kW.", line.factory, line.id, m.id,
                        "Closed-hours load more than 25% above the six-week median", at + 3 * MIN_PER_DAY if w < 11 else None)

        A.sort(key=lambda a: a["at"], reverse=True)
        for n, a in enumerate(reversed(A)):
            a["id"] = f"A-{1001 + n}"
        self.alerts = A

        for r in sorted(self.maint, key=lambda r: r["startMin"]):
            if r["minutes"] < 60:
                continue
            W.append({"machine": r["machine"], "title": r["finding"], "type": r["type"], "priority": "high" if r["type"] == "corrective" else "normal", "status": "done",
                      "assignee": r["technician"], "createdAt": iso(max(0, r["startMin"] - (15 if r["type"] == "corrective" else 4 * MIN_PER_DAY))),
                      "dueAt": iso(r["startMin"] + r["minutes"]), "completedAt": iso(r["startMin"] + r["minutes"]), "source": "schedule" if r["type"] == "preventive" else "stop", "alertId": None, "notes": ""})
        W.append({"machine": P.IN_MAINTENANCE, "title": "Preventive service and ram straightness check", "type": "preventive", "priority": "normal", "status": "in_progress",
                  "assignee": "Oskar Lund", "createdAt": iso(clock - 6 * MIN_PER_DAY), "dueAt": iso(clock + 240), "completedAt": None, "source": "schedule", "alertId": None, "notes": "Started at shift change."})
        W.append({"machine": "M-206", "title": "Ultrasonic leak survey on the compressed-air ring main", "type": "inspection", "priority": "normal", "status": "open",
                  "assignee": "Nils Forsberg", "createdAt": iso(clock - 3 * MIN_PER_DAY), "dueAt": iso(clock + 5 * MIN_PER_DAY), "completedAt": None, "source": "alert", "alertId": None, "notes": ""})
        for n, w in enumerate(W):
            w["id"] = f"WO-{2001 + n}"
        self.work_orders = W

    # ---- output ---------------------------------------------------------------------------------
    def build(self) -> dict:
        self.equipment()
        self.line_losses()
        self.telemetry()
        self.production()
        self.predictions()
        self.alerts_and_orders()
        scale = {"vib": 100, "temp": 10, "pres": 10, "cur": 10}
        shared = lambda name: json.loads((ROOT / "shared" / name).read_text())
        modes = {k: {"label": v["label"], "action": v["action"], "typicalRepairCost": v["cost"]} for k, v in P.FAILURE_MODES.items()}
        self.events.sort(key=lambda e: e["startMin"])
        self.maint.sort(key=lambda r: r["startMin"])
        units = {"vib": "mm/s", "temp": "°C", "pres": "bar", "cur": "A", "kw": "kW"}
        names = {"vib": "Vibration", "temp": "Temperature", "pres": "Pressure", "cur": "Motor current", "kw": "Electrical power"}
        sensors = [{"id": f"{m.id}-{k}", "machine": m.id, "kind": k, "name": names[k], "unit": units[k]}
                   for m in P.MACHINES for k in names if k == "kw" or self.base[m.id][k] is not None]
        return {
            "meta": {"demo": True, "seed": P.SEED, "start": P.START, "clock": P.CLOCK, "days": P.DAYS, "hours": P.HOURS, "shifts": P.SHIFTS,
                     "scheduled": [[int(P.is_scheduled(d, s)) for s in range(3)] for d in range(P.DAYS)], "scale": {**scale, "kw": 10},
                     "serviceIntervalHours": 520, "healthWeights": self.health_weights},
            "factories": P.FACTORIES,
            "lines": [{"id": l.id, "factory": l.factory, "name": l.name, "product": l.product, "targetOee": l.target_oee, "marginSek": l.margin, "priceSek": l.price} for l in P.LINES],
            "machines": [{"id": m.id, "name": m.name, "kind": m.kind, "line": m.line, "cycle": m.cycle, "installed": m.installed, "x": m.x, "y": m.y,
                          "ratedKw": P.KINDS[m.kind].kw, "baseline": self.base[m.id], "limits": self.limits[m.id],
                          "underMaintenance": m.id == P.IN_MAINTENANCE} for m in P.MACHINES],
            "sensors": sensors,
            "telemetry": {m.id: {**{s: None if self.tel[m.id][s] is None else [int(round(v)) for v in self.tel[m.id][s] * scale[s]] for s in scale},
                                 "kw": [int(round(v)) for v in self.kw[self.idx[m.id]] * 10]} for m in P.MACHINES},
            "production": {"columns": ["day", "shift", "machine", "scheduled", *CATS, "run", "count", "rejects", "scrap"], "rows": self.prod},
            "targets": {"columns": ["day", "shift", "line", "target", "started", "good"], "rows": self.targets},
            "defects": {"columns": ["day", "shift", "machine", "type", "qty"], "rows": self.defects},
            "downtime": [{"id": f"D-{3001 + n}", **e, "at": iso(e["startMin"])} for n, e in enumerate(self.events)],
            "maintenance": [{"id": f"R-{4001 + n}", **r, "at": iso(r["startMin"])} for n, r in enumerate(self.maint)],
            "failureModes": modes,
            "predictions": self.pred,
            "modelCard": self.model.card,
            "alerts": self.alerts,
            "workOrders": self.work_orders,
            "users": [{"id": u, "name": n, "role": r} for u, n, r in P.USERS],
            "technicians": P.TECHNICIANS,
            "assumptions": shared("assumptions.json"),
        }


def main():
    data = Builder().build()
    out = ROOT / "backend" / "artifacts" / "dataset.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print(f"{out} {out.stat().st_size / 1e6:.2f} MB")
    return data


if __name__ == "__main__":
    main()
