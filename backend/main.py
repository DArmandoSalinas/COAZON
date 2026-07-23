"""COAZON FastAPI application entry point."""

from __future__ import annotations

import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

_BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(_BACKEND_DIR / ".env")
load_dotenv()

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

import models  # noqa: F401 — ensure models are registered before create_all
from database import Base, engine
from routes import ai, appointments, auth, medications, metrics, profile, report, studies

log = logging.getLogger("coazon")


def _init_db() -> None:
    """Create tables and add any new columns on existing DBs (pre-Alembic)."""
    Base.metadata.create_all(bind=engine)
    _ensure_user_profile_columns()


def _ensure_user_profile_columns() -> None:
    """Idempotent ADD COLUMN for profile fields introduced after first deploy."""
    from sqlalchemy import inspect

    wanted = {
        "height_cm": "FLOAT",
        "weight_kg": "FLOAT",
        "conditions": "TEXT",
        "allergies": "TEXT",
        "cardiologist_name": "VARCHAR(120)",
        "smoking_status": "VARCHAR(24)",
    }
    try:
        insp = inspect(engine)
        if "users" not in insp.get_table_names():
            return
        existing = {c["name"] for c in insp.get_columns("users")}
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not inspect users table: %s", exc)
        return

    missing = [(name, typ) for name, typ in wanted.items() if name not in existing]
    if not missing:
        return

    with engine.begin() as conn:
        for name, typ in missing:
            conn.execute(text(f"ALTER TABLE users ADD COLUMN {name} {typ}"))
            log.info("Added users.%s", name)


@asynccontextmanager
async def lifespan(app: FastAPI):
    level = getattr(logging, os.getenv("LOG_LEVEL", "INFO").upper(), logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        force=True,
    )

    if (os.getenv("COAZON_ENV") or "").strip().lower() == "production":
        sk = os.getenv("SECRET_KEY", "")
        if len(sk) < 32 or sk.startswith("change-me"):
            raise RuntimeError(
                "COAZON_ENV=production requires a SECRET_KEY of at least 32 random characters."
            )

    last_err: Exception | None = None
    for attempt in range(1, 6):
        try:
            _init_db()
            log.info("Database initialized")
            break
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            log.warning("Database init attempt %d/5 failed: %s", attempt, exc)
            if attempt < 5:
                time.sleep(min(2 * attempt, 10))
    else:
        raise RuntimeError("Database unavailable after retries") from last_err

    yield


app = FastAPI(
    title="COAZON API",
    version="1.0.0",
    description="Heart-health companion — medications, metrics, alarms, and doctor-ready reports.",
    lifespan=lifespan,
)

_IS_PROD = (os.getenv("COAZON_ENV") or "").strip().lower() == "production"
_origins_raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:8081,exp://localhost:8081").strip()
_cors_origins = [o.strip() for o in _origins_raw.split(",") if o.strip()]
_cors_origin_regex = None if _IS_PROD else r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|exp://.*)$"

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=_cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    """Propagate X-Request-ID for log correlation (generate if absent)."""
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    return response


app.include_router(auth.router)
app.include_router(profile.router)
app.include_router(medications.router)
app.include_router(metrics.router)
app.include_router(studies.router)
app.include_router(appointments.router)
app.include_router(report.router)
app.include_router(ai.router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "coazon-api"}


@app.get("/ready", response_model=None)
def ready() -> JSONResponse | dict:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        db_ok = True
    except Exception:  # noqa: BLE001
        db_ok = False

    if not db_ok:
        return JSONResponse(status_code=503, content={"status": "not_ready", "database": False})
    return {"status": "ready", "database": True}
