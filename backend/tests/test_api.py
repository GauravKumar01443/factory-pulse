import pytest

V = "/api/v1"


def test_login_rejects_bad_password(client):
    assert client.post(f"{V}/auth/login", data={"username": "anna.lindqvist", "password": "no"}).status_code == 401


@pytest.mark.parametrize("path", ["dataset", "kpis?factory=F1&day_from=0&day_to=1", "readings?sensor=M-104-vib&since=2026-12-01&until=2026-12-02"])
def test_data_needs_a_token(client, path):
    assert client.get(f"{V}/{path}").status_code == 401


def test_dataset_round_trips_through_the_database(client, auth, data):
    got = client.get(f"{V}/dataset", headers=auth("sara.ekman")).json()
    assert set(got) == set(data)
    by_id = lambda rows: sorted(rows, key=lambda r: r["id"])
    for key in data:
        if key in ("alerts", "users", "workOrders", "sensors"):
            assert by_id(got[key]) == by_id(data[key]), key
        else:
            assert got[key] == data[key], key


def test_roles_are_enforced(client, auth):
    body = {"machine": "M-104", "title": "Inspect bearing", "type": "inspection", "priority": "urgent"}
    for user, code in (("sara.ekman", 403), ("lars.berg", 403), ("johan.nyberg", 403), ("maja.holm", 201)):
        assert client.post(f"{V}/work-orders", json=body, headers=auth(user)).status_code == code, user
    assert client.put(f"{V}/assumptions", json={"energyPriceSekPerKwh": 2}, headers=auth("maja.holm")).status_code == 403


def test_work_order_from_alert_acknowledges_it(client, auth, data):
    h = auth("anna.lindqvist")
    alert = next(a for a in data["alerts"] if a["status"] == "open" and a["machine"])
    r = client.post(f"{V}/work-orders", json={"machine": alert["machine"], "title": "Follow up alert", "type": "corrective", "priority": "high", "alertId": alert["id"], "source": "alert"}, headers=h)
    assert r.status_code == 201 and r.json()["alertId"] == alert["id"]
    now = {a["id"]: a for a in client.get(f"{V}/dataset", headers=h).json()["alerts"]}[alert["id"]]
    assert now["status"] == "acknowledged" and now["assignee"]
    done = client.patch(f"{V}/work-orders/{r.json()['id']}", json={"status": "done"}, headers=h).json()
    assert done["completedAt"]


def test_alert_lifecycle(client, auth, data):
    h = auth("johan.nyberg")
    aid = next(a["id"] for a in data["alerts"] if a["type"] == "energy" and a["status"] != "resolved")
    r = client.patch(f"{V}/alerts/{aid}", json={"status": "resolved"}, headers=h).json()
    assert r["status"] == "resolved" and r["resolvedAt"]
    r = client.patch(f"{V}/alerts/{aid}", json={"status": "open"}, headers=h).json()
    assert r["resolvedAt"] is None and r["acknowledgedAt"] is None
    assert client.patch(f"{V}/alerts/{aid}", json={"status": "nonsense"}, headers=h).status_code == 422


def test_assumptions_change_the_cost(client, auth):
    h = auth("anna.lindqvist")
    q = f"{V}/kpis?factory=F1&day_from=84&day_to=90"
    before = client.get(q, headers=h).json()
    assert client.put(f"{V}/assumptions", json={"energyPriceSekPerKwh": 99}, headers=h).status_code == 422
    client.put(f"{V}/assumptions", json={"energyPriceSekPerKwh": 2.2}, headers=h)
    after = client.get(q, headers=h).json()
    client.put(f"{V}/assumptions", json={"energyPriceSekPerKwh": 1.1}, headers=h)
    assert after["energyCostSek"] == pytest.approx(before["energyCostSek"] * 2)
    assert client.get(f"{V}/audit", headers=h).json()[0]["action"] == "assumptions.update"


def test_oee_is_the_product_of_its_parts(client, auth):
    k = client.get(f"{V}/kpis?factory=F1&day_from=60&day_to=90", headers=auth("sara.ekman")).json()
    assert k["oee"] == pytest.approx(k["availability"] * k["performance"] * k["quality"])


KEY = {"X-Ingest-Key": "local-ingest-key"}


def test_ingest_needs_the_gateway_key(client, auth):
    assert client.post(f"{V}/ingest/readings", json=[], headers=auth("anna.lindqvist")).status_code == 422
    assert client.get(f"{V}/ingest/instructions", headers={"X-Ingest-Key": "wrong"}).status_code == 401


def test_live_hours_move_the_plant(client, auth):
    """Replay plant hours: the clock, scores and alerts follow, and the live endpoint reports only what is new."""
    import json
    from pathlib import Path

    h = auth("anna.lindqvist")
    reports = json.loads((Path(__file__).parents[1] / "artifacts" / "live_reports.json").read_text())[:8]
    before = client.get(f"{V}/dataset", headers=h).json()
    rev = before["meta"].get("rev", 0)
    assert client.get(f"{V}/live?after=2184&rev={rev}", headers=h).json() == {"changed": False}
    for r in reports:
        assert client.post(f"{V}/ingest/hour", json=r, headers=KEY).status_code == 202
    assert client.post(f"{V}/ingest/hour", json=reports[0], headers=KEY).status_code == 409  # no hour is counted twice
    live = client.get(f"{V}/live?after=2184&rev={rev}", headers=h).json()
    after = client.get(f"{V}/dataset", headers=h).json()
    assert after["meta"]["clock"] == "2026-12-19T14:00" and after["meta"]["hours"] == 2192
    for mid, tel in live["telemetry"].items():
        for k, v in tel.items():
            assert v is None or v == after["telemetry"][mid][k][2184:]
    assert live["predictions"]["M-104"]["prob"][-1] >= before["predictions"]["M-104"]["prob"][-1] - 0.02
    assert len(live["production"]) == 34 and all(r[3] == 480 for r in live["production"])


def test_measures_can_be_accepted_and_withdrawn(client, auth):
    h, url = auth("johan.nyberg"), f"{V}/recommendations/idle-F1/decision"
    assert client.put(url, json={"title": "Standby", "status": "accepted", "targets": ["M-201"], "evidence": [{"label": "Load", "value": "47 kW"}]}, headers=h).status_code == 200
    assert client.get(f"{V}/ingest/instructions", headers=KEY).json()["decisions"]["idle-F1"]["targets"] == ["M-201"]
    client.put(url, json={"title": "Standby", "status": None}, headers=h)
    assert client.get(f"{V}/dataset", headers=h).json()["decisions"] == {}


def test_raw_readings_close_earlier_hours(client, auth):
    h = auth("maja.holm")
    clock = client.get(f"{V}/dataset", headers=h).json()["meta"]["hours"]
    send = lambda rows: client.post(f"{V}/ingest/readings", json=rows, headers=KEY)
    ts = "2026-12-19T14:10:00"
    assert send([{"sensor": "M-104-vib", "ts": ts, "value": 5.0}, {"sensor": "NOPE-vib", "ts": ts, "value": 1}]).json() == {"stored": 1, "rejected": 1}
    send([{"sensor": "M-104-vib", "ts": ts, "value": 5.2}, {"sensor": "M-104-vib", "ts": "2026-12-19T14:40:00", "value": 5.6}])  # a correction and a second reading
    send([{"sensor": "M-104-vib", "ts": "2026-12-19T15:05:00", "value": 5.5}])  # the next hour begins, so 14:00 is finished
    now = client.get(f"{V}/dataset", headers=h).json()
    assert now["meta"]["hours"] == clock + 1
    assert now["telemetry"]["M-104"]["vib"][-1] == 540
    assert send([{"sensor": "M-104-vib", "ts": "2027-06-01T00:00:00", "value": 5}]).status_code == 422


def test_mqtt_messages():
    from app.ingest.mqtt import parse

    sensor, ts, value = parse("factorypulse/F1/L1/M-104/vib", b'{"ts":"2026-12-19T07:00:00","value":4.31}')
    assert (sensor, value, ts.hour) == ("M-104-vib", 4.31, 7)
    for topic, payload in [("other/F1/L1/M-104/vib", b"{}"), ("factorypulse/F1/L1/M-104/humidity", b"{}"), ("factorypulse/F1/L1/M-104/vib", b"nope"), ("factorypulse/F1/L1/M-104/vib", b'{"ts":"2026-12-19","value":"nan"}')]:
        with pytest.raises(ValueError):
            parse(topic, payload)
