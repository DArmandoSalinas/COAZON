"""Shared pytest fixtures: a fresh temp SQLite DB and an authenticated client."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

# Configure the environment BEFORE importing the app (database.py reads env at import).
_TMP_DB = Path(tempfile.gettempdir()) / "coazon_test.db"
os.environ["COAZON_ENV"] = "development"
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-1234567890"
# Default: throwaway SQLite. Set COAZON_TEST_DATABASE_URL to a disposable
# Postgres (e.g. docker) to run the same suite with Postgres type checks,
# such as VARCHAR lengths that SQLite does not enforce.
os.environ["DATABASE_URL"] = os.environ.get("COAZON_TEST_DATABASE_URL") or f"sqlite:///{_TMP_DB}"
# Tests must never call OpenAI, even if the developer has a real key in
# backend/.env (load_dotenv does not override pre-set env vars).
os.environ["OPENAI_API_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
import rate_limit  # noqa: E402
from database import Base, engine  # noqa: E402
from tests.helpers import register_payload  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_db():
    """Recreate all tables (including rate-limit tables) before each test."""
    # Limit tables are dropped and recreated with every other table below.
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def client():
    with TestClient(main.app) as c:
        yield c


@pytest.fixture
def auth_client(client):
    """A client with a registered + authenticated user."""
    res = client.post("/auth/register", json=register_payload("papa@coazon.app", "corazon123"))
    assert res.status_code == 201, res.text
    token = res.json()["access_token"]
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client
