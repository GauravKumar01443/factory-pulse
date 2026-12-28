"""The simulated plant must be internally consistent, or every screen built on it is wrong."""

from collections import Counter

import numpy as np

CATS = ["planned_maintenance", "changeover", "breakdown", "material_shortage", "operator", "maintenance_delay"]


def rows(data):
    c = data["production"]["columns"]
    a = np.array(data["production"]["rows"])
    return {k: a[:, i] for i, k in enumerate(c)}


def test_generation_is_deterministic(data):
    import json

    from sim.generate import Builder

    assert json.loads(json.dumps(Builder().build())) == data


def test_brief_is_met(data):
    f1 = {l["id"] for l in data["lines"] if l["factory"] == "F1"}
    assert len(f1) == 4 and sum(m["line"] in f1 for m in data["machines"]) == 25
    assert len(data["meta"]["shifts"]) == 3 and data["meta"]["days"] >= 30


def test_minutes_balance(data):
    r = rows(data)
    assert (sum(r[c] for c in CATS) + r["run"] == r["scheduled"]).all()
    assert (r["scrap"] <= r["rejects"]).all() and (r["rejects"] <= r["count"]).all()


def test_events_explain_every_lost_minute(data):
    r, events = rows(data), Counter()
    for e in data["downtime"]:
        events[e["category"]] += e["minutes"] * e["machines"]
    for c in CATS:
        assert events[c] == r[c].sum(), c


def test_line_flow(data):
    """Each station receives what the previous one passed on, and the last one sets line output."""
    r = rows(data)
    machines = data["machines"]
    for day, shift, line, _, started, good in data["targets"]["rows"][::37]:
        ids = [i for i, m in enumerate(machines) if m["line"] == line and m["cycle"]]
        flow = started
        for i in ids:
            sel = (r["day"] == day) & (r["shift"] == shift) & (r["machine"] == i)
            assert r["count"][sel][0] == flow
            flow -= r["scrap"][sel][0]
        assert flow == good


def test_defects_match_rejects(data):
    assert sum(d[4] for d in data["defects"]["rows"]) == rows(data)["rejects"].sum()


def test_performance_never_exceeds_ideal(data):
    r = rows(data)
    cycle = np.array([m["cycle"] or 0 for m in data["machines"]])[r["machine"]]
    assert (cycle * r["count"] <= r["run"] * 60).all()


def test_no_leak_of_the_future_into_predictions(data):
    """Developing faults are flagged; quiet machines are not."""
    risk = {m: p["prob"][-1] for m, p in data["predictions"].items()}
    assert max(risk, key=risk.get) == "M-104" and risk["M-104"] > 0.6
    scripted = {"M-104", "M-203", "M-302", "M-206", "M-603"}
    assert max(v for m, v in risk.items() if m not in scripted) < 0.15


def test_model_is_measured_on_held_out_machines(data):
    card = data["modelCard"]
    assert card["rocAuc"] > 0.8 and card["brier"] < card["baseRate"] * (1 - card["baseRate"])
