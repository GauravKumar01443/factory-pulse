# Factory Pulse

Manufacturing intelligence for plant, maintenance, energy and management teams. It covers predictive maintenance, energy, production, downtime, an operations assistant, reports and a scenario simulator, all calculated from one dataset.

The plant runs live. Machines wear, stop, fail and get repaired as time passes. Work orders repair machines, and accepted recommendations change how the plant runs, with their effect measured before and after.

**All data is simulated.** The plants, people, prices and failures are fictional. The failure model is trained and tested on simulated machines, so its scores say nothing about real equipment.

The overview is a live 3D model of the plant (three.js) with a guided tour. Browsers without WebGL get a drawn floor plan with the same functions.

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
