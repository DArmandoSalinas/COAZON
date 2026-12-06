"""COAZON FastAPI application entry point."""

from __future__ import annotations

import logging
import os
import time
import re
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

_BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(_BACKEND_DIR / ".env")
load_dotenv()

# Sentry activates only when SENTRY_DSN is set; without it this is a no-op and
# the API runs exactly as before. Never let telemetry break the service.
_SENTRY_DSN = os.getenv("SENTRY_DSN", "").strip()
if _SENTRY_DSN:
    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.starlette import StarletteIntegration

        from log_scrub import sentry_init_options

        sentry_sdk.init(
            dsn=_SENTRY_DSN,
            environment=(os.getenv("COAZON_ENV") or "development").strip().lower(),
            release=(os.getenv("GIT_COMMIT_SHA") or os.getenv("RAILWAY_GIT_COMMIT_SHA") or "").strip()[:12] or None,
            traces_sample_rate=0.05,
            # Route templates (/medications/{med_id}), not function names or concrete URLs.
            integrations=[
                StarletteIntegration(transaction_style="url"),
                FastApiIntegration(transaction_style="url"),
            ],
            **sentry_init_options(),  # send_default_pii=False, no locals, no bodies, scrubbed events
        )
    except Exception:  # noqa: BLE001
        logging.getLogger("coazon").warning("Sentry init failed; continuing without it")

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

import models  # noqa: F401 — ensure models are registered before create_all
from database import Base, engine
from consent import ConsentRequired
from log_scrub import install_scrub_filter
from routes import ai, appointments, auth, consents, medications, metrics, privacy, profile, regions, report, sharing, studies, tracking

log = logging.getLogger("coazon")
_REPO_ROOT = _BACKEND_DIR.parent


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
        # Mirrors alembic f3b9d2c4a1e7 so a boot before the migration still works;
        # that migration skips columns that already exist.
        "tracked_metrics": "TEXT DEFAULT '[\"blood_pressure\"]'",
        "weight_unit": "VARCHAR(4) DEFAULT ''",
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
    install_scrub_filter()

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


_PROD_AT_IMPORT = (os.getenv("COAZON_ENV") or "").strip().lower() == "production"

app = FastAPI(
    # No interactive API docs in production: they list every route and schema.
    docs_url=None if _PROD_AT_IMPORT else "/docs",
    redoc_url=None if _PROD_AT_IMPORT else "/redoc",
    openapi_url=None if _PROD_AT_IMPORT else "/openapi.json",
    title="COAZON API",
    version="1.0.0",
    description="COAZON — heart-health companion: medications, metrics, alarms, and doctor-ready reports.",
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
    # The app authenticates with a Bearer header, never cookies.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if _IS_PROD:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if not request.url.path.startswith("/legal"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    """Propagate X-Request-ID for log correlation (generate if absent)."""
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    return response


@app.exception_handler(ConsentRequired)
async def _consent_required(request: Request, exc: ConsentRequired) -> JSONResponse:
    return JSONResponse(
        status_code=428,
        content={"code": "consent_required", "missing": exc.missing, "revoked": exc.revoked},
    )


_LEGAL_CLEAN = re.compile(r"/legal/([a-z0-9-]+)/?")


@app.middleware("http")
async def legal_clean_urls(request: Request, call_next):
    """/legal/terms serves terms.html (the site and store listings use both forms)."""
    m = _LEGAL_CLEAN.fullmatch(request.scope.get("path", ""))
    if m and _legal_dir is not None and (_legal_dir / f"{m.group(1)}.html").is_file():
        request.scope["path"] = f"/legal/{m.group(1)}.html"
    return await call_next(request)


@app.middleware("http")
async def https_only_in_production(request: Request, call_next):
    """Railway terminates TLS and sets X-Forwarded-Proto. Reject plain HTTP in production."""
    if _IS_PROD and request.url.path not in ("/health", "/ready"):
        proto = (request.headers.get("x-forwarded-proto") or "https").split(",")[0].strip()
        if proto == "http":
            return JSONResponse(status_code=400, content={"detail": "HTTPS required"})
    return await call_next(request)


app.include_router(auth.router)
app.include_router(regions.router)
app.include_router(consents.router)
app.include_router(privacy.router)
app.include_router(profile.router)
app.include_router(medications.router)
app.include_router(tracking.router)
app.include_router(metrics.router)
app.include_router(studies.router)
app.include_router(appointments.router)
app.include_router(report.router)
app.include_router(ai.router)
app.include_router(sharing.status_router)
app.include_router(sharing.router)


@app.get("/legal/versions.json")
def legal_versions_json() -> dict:
    import legal_versions

    return legal_versions.versions_payload()


def _resolve_legal_dir() -> Path | None:
    """Legal pages: `backend/legal` ships with Railway; repo `legal/` for local monorepo runs."""
    for candidate in (_BACKEND_DIR / "legal", _REPO_ROOT / "legal"):
        if candidate.is_dir():
            return candidate
    return None


_legal_dir = _resolve_legal_dir()
if _legal_dir is not None:
    app.mount(
        "/legal",
        StaticFiles(directory=str(_legal_dir), html=True),
        name="legal",
    )


def _build_commit() -> str | None:
    """Short git commit of the running build (Railway sets RAILWAY_GIT_COMMIT_SHA).

    Lets the operator confirm a redeploy picked up the pushed code. No secrets.
    """
    raw = (os.environ.get("RAILWAY_GIT_COMMIT_SHA") or os.environ.get("GIT_COMMIT_SHA") or "").strip()
    if not raw or not all(c in "0123456789abcdefABCDEF" for c in raw):
        return None
    return raw[:7].lower()


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "coazon-api", "commit": _build_commit()}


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
