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
MQTT_HOST = os.getenv("MQTT_HOST", "")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_TOPIC = os.getenv("MQTT_TOPIC", "factorypulse/+/+/+/+")


def check():
    """Refuse to start in production with the development secret or demo password."""
    if ENV == "production" and ("FP_JWT_SECRET" not in os.environ or "FP_DEMO_PASSWORD" not in os.environ):
        raise RuntimeError("Set FP_JWT_SECRET and FP_DEMO_PASSWORD before running with FP_ENV=production")
