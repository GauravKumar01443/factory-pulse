# Architecture

## Shape

```
sim (seeded generator + model training)
        │ dataset.json
        ├──────────────► web demo (static snapshot, changes kept in the browser)
        ▼
PostgreSQL / SQLite ◄── ingestion (HTTP, MQTT)
        │
     FastAPI ── /dataset, /kpis, actions, audit ──► web client (sign-in)
```

The web client works from one dataset object and computes every figure in `web/src/lib`. In the demo the object comes from a file; in the full stack `/api/v1/dataset` rebuilds the identical object from the database (a test checks that nothing is lost).

**Why calculate in the client?** Filters respond in about a millisecond and the demo needs no server. The API offers the main KPIs separately at `/api/v1/kpis` for other systems. That means two implementations, so `web/tests/parity.test.ts` compares them on eight scopes. When a site outgrows sending the whole dataset (roughly 100 machines or a year of hourly data), move the calculations behind the API and page the telemetry.

## Data model

factories → production_lines → machines → sensors → sensor_readings. Hanging off machines or lines: production_records, line_shift_output, defect_records, energy_consumption, downtime_events, maintenance_records, predictions, alerts, work_orders. Also users, ai_recommendations (decisions people took), assumptions, audit_log.

`sensor_readings` has the key (sensor_id, ts). On TimescaleDB, convert it with `SELECT create_hypertable('sensor_readings', 'ts', migrate_data => true);` and add a retention policy.

## Definitions

- **Production day** runs 06:00 to 06:00. Weekdays have three shifts, Saturday one, Sunday none.
- **Planned production time** = scheduled time − planned maintenance.
- **Availability** = run time ÷ planned production time. Changeovers reduce it.
- **Performance** = ideal cycle × units made ÷ run time. Waiting for the bottleneck counts as a performance loss.
- **Quality** = ideal time of good units ÷ ideal time of all units, per station.
- **OEE** = availability × performance × quality, weighted by machine time at every level.
- **Rejection rate** = rejects at any station ÷ units started on the line. It is higher than 1 − quality because it accumulates along the line.
- **MTBF** = running hours ÷ breakdowns. **MTTR** = mean breakdown length. Short stops are included.
- **Downtime cost** = lost line minutes × (planned rate × contribution margin + idle labour). Whole-line stops count in full; machine stops are multiplied by an editable pass-through share.

## Failure model

Seven features from vibration, temperature, pressure and current feed a logistic regression for failure within 120 operating hours, and a ridge regression for remaining life. The training fleet shares the demo plant's physics but not its machines or seed. Results on 160 held-out simulated machines are in the app under Predictive maintenance > How the model works. A gradient-boosted model ranked about equally well, so the explainable one was kept.

Before using this on a real site: collect labelled failures, retrain, and validate per machine type.

## Assistant

The assistant matches a question to one of about 18 analyses, runs the same functions the pages use, and shows its evidence. It declines anything else. In the version hosted on claude.ai, people can also pass a question to Claude with a sheet of calculated facts. That answer is labelled as model-written. The self-hosted version has no language model connected.

## Security

Passwords are hashed with scrypt, sessions use signed tokens, and every change checks a permission on the server and writes to `audit_log`. With `FP_ENV=production` the service refuses to start on default secrets.

## Not built yet

- An OPC UA client. A node-mapping template is in `backend/app/ingest/opcua_map.example.json`.
- Jobs that roll up new readings, rescore machines and raise alerts as data arrives. Ingested readings are stored and can be queried, but dashboards show the seeded period.
- Several tenants, single sign-on, user administration, login rate limiting, database migrations.
- Alert delivery by email or chat.
