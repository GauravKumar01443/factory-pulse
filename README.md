# Factory Pulse

[![ci](https://github.com/GauravKumar01443/factory-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/GauravKumar01443/factory-pulse/actions/workflows/ci.yml)

Manufacturing intelligence for plant, maintenance, energy and management teams, built around a live 3D model of the factory.

**[Open the live demo](https://gauravkumar01443.github.io/factory-pulse/)**. It runs in the browser, with no sign-in.

![The overview: a 3D model of the plant with machine health on every station](docs/screenshots/overview.jpg)

The plant runs live. Machines wear, stop, fail and get repaired as time passes. Work orders repair machines, and accepted recommendations change how the plant runs, with their effect measured before and after.

> **All data is simulated.** The plants, people, prices and failures are fictional. The failure model is trained and tested on simulated machines, so its scores say nothing about real equipment.

## What it does

- **Overview:** the 3D plant, with health, energy and downtime shown on the machines, and a guided tour. Browsers without WebGL get a drawn floor plan with the same functions.
- **Predictive maintenance:** failure risk within 120 operating hours, remaining life, the readings behind each score, and work orders.
- **Energy:** load, cost and carbon, plus savings such as standby load and compressed-air leaks.
- **Production:** OEE split into availability, performance and quality, bottlenecks and shift comparison.
- **Downtime:** Pareto of losses, root causes and an event timeline.
- **Assistant:** answers plant questions from the same calculations as the pages, with its evidence.
- **Reports, simulator and business case:** PDF and CSV exports, what-if scenarios and return on investment with editable assumptions.
- **Roles:** seven demo users, each with their own headline, 3D view, menu order and first figures. Switch from the account menu, top right. The server checks every change against their permissions and writes it to an audit log.

| | |
|---|---|
| ![Machine page](docs/screenshots/machine-m-104.jpg) | ![Predictive maintenance](docs/screenshots/maintenance.jpg) |
| ![Energy](docs/screenshots/energy.jpg) | ![Downtime](docs/screenshots/downtime.jpg) |

## Built with

- **Web:** React 19, TypeScript, Vite, Tailwind CSS 4, three.js, Recharts
- **API:** Python 3.13, FastAPI, SQLAlchemy, PostgreSQL 16 or SQLite, MQTT
- **Model:** scikit-learn logistic and ridge regression, trained offline

## Run it

Demo in the browser, no server:

```bash
cd backend && pip install -r requirements.txt && python -m sim.generate
cd ../web && npm install && npm run dev        # http://localhost:5173
```

Full stack with sign-in (SQLite by default, PostgreSQL through `DATABASE_URL`):

```bash
cd backend && python -m app.seed && uvicorn app.main:app --reload      # http://localhost:8000/docs
cd web && VITE_API_URL=http://localhost:8000 npm run dev
cd web && npm run plant      # simulated machines sending hourly reports to the API
```

Sign in as `anna.lindqvist` (plant manager), `maja.holm` (maintenance), `johan.nyberg` (energy), `erik.sandberg` (production), `karin.dahl` (director), `lars.berg` (executive) or `sara.ekman` (analyst). The development password is `factory-demo`, or whatever `FP_DEMO_PASSWORD` was when you seeded.

With containers: copy `.env.example` to `.env`, fill it in, run `docker compose --profile demo up --build`, open http://localhost:8080.

## Test it

```bash
cd backend && python -m pytest          # dataset integrity, API, permissions, ingestion
cd web && npm run reports               # plant hours that both sides replay
cd backend && python -m app.seed --reset && python -m app.export_kpis && python -m app.seed --reset
cd web && npm test                      # KPIs, live plant, assistant, reports, parity with the API
```

Set `TEST_DATABASE_URL` to run the backend tests on PostgreSQL. It drops and recreates all tables there.

## Where things are

| Path | What it holds |
|---|---|
| `backend/sim` | Plant definition, degradation physics, dataset generator, model training |
| `backend/app` | FastAPI service: models, auth, KPIs, actions with audit log, ingestion |
| `web/src/lib/plant.ts` | The simulated factory, used by the demo and by `npm run plant` |
| `web/src/lib/pipeline.ts`, `backend/app/pipeline.py` | What happens to each hour of data: store, score, raise alerts |
| `web/src/lib` | Calculations: `analytics`, `health`, `recommend`, `business`, `assistant`, `report` |
| `web/src/pages`, `web/src/ui` | Screens and shared components |
| `web/src/ui/twinScene.ts`, `web/src/ui/models.ts` | The 3D plant and its machine models |
| `shared` | Roles, permissions and financial assumptions, read by both sides |
| `docs/ARCHITECTURE.md` | Design decisions, data model, KPI and model definitions, what is missing |
