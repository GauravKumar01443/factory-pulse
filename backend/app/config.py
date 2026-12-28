"""Settings read from the environment. Defaults suit local development only."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHARED = ROOT / "shared"
DATASET = ROOT / "backend" / "artifacts" / "dataset.json"

ENV = os.getenv("FP_ENV", "development")
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT / 'backend' / 'factory_pulse.db'}")
JWT_SECRET = os.getenv("FP_JWT_SECRET", "local-development-secret-do-not-deploy")
TOKEN_HOURS = int(os.getenv("FP_TOKEN_HOURS", "8"))
DEMO_PASSWORD = os.getenv("FP_DEMO_PASSWORD", "factory-demo")
CORS_ORIGINS = os.getenv("FP_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
INGEST_KEY = os.getenv("FP_INGEST_KEY", "local-ingest-key")
MQTT_HOST = os.getenv("MQTT_HOST", "")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_TOPIC = os.getenv("MQTT_TOPIC", "factorypulse/+/+/+/+")


def check():
    """Refuse to start in production with the development secret or demo password."""
    if ENV == "production" and any(k not in os.environ for k in ("FP_JWT_SECRET", "FP_DEMO_PASSWORD", "FP_INGEST_KEY")):
        raise RuntimeError("Set FP_JWT_SECRET, FP_DEMO_PASSWORD and FP_INGEST_KEY before running with FP_ENV=production")
