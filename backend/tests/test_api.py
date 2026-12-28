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


def test_ingest_stores_replaces_and_rejects(client, auth):
    h = auth("maja.holm")
    ts = "2026-12-19T07:00:00"
    r = client.post(f"{V}/ingest/readings", json=[{"sensor": "M-104-vib", "ts": ts, "value": 5.1}, {"sensor": "NOPE-vib", "ts": ts, "value": 1}], headers=h)
    assert r.json() == {"stored": 1, "rejected": 1}
    client.post(f"{V}/ingest/readings", json=[{"sensor": "M-104-vib", "ts": ts, "value": 5.4}], headers=h)
    got = client.get(f"{V}/readings?sensor=M-104-vib&since={ts}&until=2026-12-19T08:00:00", headers=h).json()
    assert got == [{"ts": "2026-12-19T07:00", "value": 5.4}]


def test_mqtt_messages():
    from app.ingest.mqtt import parse

    sensor, ts, value = parse("factorypulse/F1/L1/M-104/vib", b'{"ts":"2026-12-19T07:00:00","value":4.31}')
    assert (sensor, value, ts.hour) == ("M-104-vib", 4.31, 7)
    for topic, payload in [("other/F1/L1/M-104/vib", b"{}"), ("factorypulse/F1/L1/M-104/humidity", b"{}"), ("factorypulse/F1/L1/M-104/vib", b"nope"), ("factorypulse/F1/L1/M-104/vib", b'{"ts":"2026-12-19","value":"nan"}')]:
        with pytest.raises(ValueError):
            parse(topic, payload)
