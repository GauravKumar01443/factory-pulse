# Architecture

## Shape

```
Demo:        plant.ts ── hourly report ──► pipeline.ts ──► screens         (all in the browser, saved in IndexedDB)

Self-hosted: plant.ts or real systems ── hourly report / raw readings / MQTT ──► API
                 ▲                                                    pipeline.py ──► PostgreSQL
                 └── work orders and accepted measures ◄──────────────────┘   │
                                                          web client ◄── /live every 2.5 s
```

Each hour the pipeline stores the data, moves the plant clock, scores every machine, and raises or closes alerts. It exists in TypeScript for the demo and in Python for the server. `web/tests/live.test.ts` replays 80 plant hours through both and requires the same scores and the same alerts.

The simulated plant only reads two things from the platform: work orders and accepted measures. An assigned order starts when it falls due, takes the machine offline for two to three hours and resets its wear. An accepted measure changes the matching behaviour, such as standby load or changeover length. The platform then measures the effect from the data alone.

### Connecting real machines

- `POST /api/v1/ingest/hour`: a finished hour with readings, production, stops, maintenance and order progress. The format is `HourReport` in `web/src/lib/pipeline.ts`.
- `POST /api/v1/ingest/readings` or MQTT: raw vibration, temperature, pressure and current. The first reading of a new hour closes the hour before it. This path carries no production, stop or energy data, so those figures need the hourly report.
- `GET /api/v1/ingest/instructions`: open work orders and accepted measures.

All of them use the `X-Ingest-Key` header.

The web client works from one dataset object and computes every figure in `web/src/lib`. In the demo the object comes from a file; in the full stack `/api/v1/dataset` rebuilds the identical object from the database (a test checks that nothing is lost).

**Why calculate in the client?** Filters respond in about a millisecond and the demo needs no server. The API offers the main KPIs separately at `/api/v1/kpis` for other systems. That means two implementations, so `web/tests/parity.test.ts` compares them on eight scopes. When a site outgrows sending the whole dataset (roughly 100 machines or a year of hourly data), move the calculations behind the API and page the telemetry.

## Data model

factories → production_lines → machines → sensors → sensor_readings. Hanging off machines or lines: production_records, line_shift_output, defect_records, energy_consumption, downtime_events, maintenance_records, predictions, alerts, work_orders. Also users, ai_recommendations (measures people accepted or dismissed), assumptions, audit_log.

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

The assistant matches a question to one of about 18 analyses, runs the same functions the pages use, and shows its evidence. It declines anything else. In the version hosted on claude.ai, people can pass a question it has declined to Claude, with a sheet of calculated facts. That answer is labelled as model-written. The self-hosted version has no language model connected.

## Security

Passwords are hashed with scrypt, sessions use signed tokens, and every change checks a permission on the server and writes to `audit_log`. With `FP_ENV=production` the service refuses to start on default secrets.

## Not built yet

- An OPC UA client. A gateway that speaks OPC UA can publish to MQTT or call the ingest API.
- Several tenants, single sign-on, user administration, login rate limiting, database migrations.
- Alert delivery by email or chat.
- A model validated on real failures.
