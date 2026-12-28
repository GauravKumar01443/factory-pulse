import json
import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
TEST_DB = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture(scope="session")
def data():
    path = Path(__file__).resolve().parents[1] / "artifacts" / "dataset.json"
    if not path.exists():
        from sim.generate import main

        main()
    return json.loads(path.read_text())


@pytest.fixture(scope="session")
def client(data, tmp_path_factory):
    os.environ["DATABASE_URL"] = TEST_DB or f"sqlite:///{tmp_path_factory.mktemp('db') / 'test.db'}"
    from fastapi.testclient import TestClient

    from app.db import Base, SessionLocal, engine
    from app.main import app
    from app.seed import seed

    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as s:
        seed(s, data, "test-password")
    return TestClient(app)


@pytest.fixture(scope="session")
def auth(client):
    def headers(user):
        r = client.post("/api/v1/auth/login", data={"username": user, "password": "test-password"})
        assert r.status_code == 200
        return {"Authorization": f"Bearer {r.json()['access_token']}"}

    return headers
