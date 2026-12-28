from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from . import config
from .routers import actions, auth, data

config.check()
app = FastAPI(title="Factory Pulse API", version="1.0.0")
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])

v1 = APIRouter(prefix="/api/v1")
for router in (auth.router, data.router, data.ingest, actions.router):
    v1.include_router(router)
app.include_router(v1)


@app.get("/healthz")
def healthz():
    return {"status": "ok", "demoData": True}
