"""SQLAlchemy engine, session factory, and FastAPI dependency."""

from __future__ import annotations

import os

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv()

_env = (os.getenv("COAZON_ENV") or "").strip().lower()
_raw_url = os.getenv("DATABASE_URL", "").strip()

# Production must provide a real DATABASE_URL — SQLite on an ephemeral
# filesystem would silently lose data on every deploy. Fail fast at boot.
if _env == "production":
    if not _raw_url:
        raise RuntimeError(
            "COAZON_ENV=production but DATABASE_URL is not set. "
            "Attach the Railway PostgreSQL plugin (it injects DATABASE_URL)."
        )
    if _raw_url.startswith("sqlite"):
        raise RuntimeError(
            "COAZON_ENV=production requires a PostgreSQL DATABASE_URL, not SQLite."
        )

# Local dev fallback: SQLite in the backend dir.
if not _raw_url:
    _raw_url = "sqlite:///./coazon.db"

# Railway/Heroku export postgres:// but SQLAlchemy 2 requires postgresql://
DATABASE_URL = _raw_url.replace("postgres://", "postgresql://", 1)
# Name the driver: SQLAlchemy 2.1 made psycopg 3 the default for postgresql://, and we ship psycopg2.
if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = "postgresql+psycopg2://" + DATABASE_URL[len("postgresql://"):]

_connect_args = (
    {"check_same_thread": False}
    if DATABASE_URL.startswith("sqlite")
    else {"connect_timeout": 10}
)

_engine_kwargs: dict = {}
if not DATABASE_URL.startswith("sqlite"):
    _engine_kwargs.update(
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=10,
    )

engine = create_engine(DATABASE_URL, connect_args=_connect_args, **_engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    """Yield a DB session; roll back on error, always close."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
