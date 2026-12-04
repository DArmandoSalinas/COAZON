"""Rate limiting and login-failure backoff, stored in the application database.

Counters live in ``rate_limit_hits`` so every API instance sees the same
numbers: adding instances on Railway does not multiply the allowed attempts.
No extra service (no Redis) is needed. The app's Postgres is used in
production and SQLite in local development.

Login guesses are limited per account *and* IP, with growing backoff, so a
stranger who knows an email can slow one address down but cannot lock the
account for its owner on another network.
"""

from __future__ import annotations

import hashlib
import logging
import os
import threading
import time
from datetime import datetime, timezone

from fastapi import HTTPException, Request, status
from sqlalchemy import DateTime, Float, Integer, String, delete, func, select
from sqlalchemy.orm import Mapped, mapped_column

from database import SessionLocal
from models import LoginGuard, RateLimitHit

log = logging.getLogger("coazon")

_TRUSTED_PROXY_COUNT = int(os.getenv("TRUSTED_PROXY_COUNT", "1"))
_last_evict = 0.0
_evict_lock = threading.Lock()


def _h(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


BUCKET_MAX = 64  # rate_limit_hits.bucket is VARCHAR(64); Postgres rejects longer values


def _bucket(kind: str, scope: str, value: str) -> str:
    """``kind:scope:<sha256 prefix>``, always within the 64-character column.

    The readable prefix stays for debugging; the hash is cut to fit. Even the
    shortest cut keeps 128+ bits of SHA-256, plenty to keep buckets apart.
    """
    prefix = f"{kind}:{scope}:"
    room = BUCKET_MAX - len(prefix)
    if room < 32:
        raise ValueError(f"rate-limit scope too long: {scope!r}")
    return prefix + _h(value)[:room]


def client_ip(request: Request) -> str:
    """Resolve the client IP, trusting a fixed number of proxy hops."""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            idx = max(0, len(parts) - _TRUSTED_PROXY_COUNT)
            return parts[idx]
    return request.client.host if request.client else "unknown"


def _evict_old(now: float) -> None:
    """Drop rows older than a day, at most every few minutes per process."""
    global _last_evict
    with _evict_lock:
        if now - _last_evict < 300:
            return
        _last_evict = now
    try:
        with SessionLocal() as db:
            db.execute(delete(RateLimitHit).where(RateLimitHit.at < now - 86400))
            db.execute(delete(LoginGuard).where(LoginGuard.window_started_at < now - 86400, LoginGuard.blocked_until < now))
            db.commit()
    except Exception as exc:  # noqa: BLE001
        log.warning("rate-limit cleanup skipped: %s", exc)


def _count(bucket: str, since: float) -> int:
    with SessionLocal() as db:
        return int(db.scalar(select(func.count()).select_from(RateLimitHit).where(RateLimitHit.bucket == bucket, RateLimitHit.at > since)) or 0)


def _add(bucket: str, now: float) -> None:
    with SessionLocal() as db:
        db.add(RateLimitHit(bucket=bucket, at=now))
        db.commit()


def _too_many() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Demasiadas solicitudes. Intenta de nuevo en un momento.",
        headers={"Retry-After": "60"},
    )


def enforce_ip(request: Request, scope: str, limit: int, window_seconds: float = 900) -> None:
    now = time.time()
    _evict_old(now)
    bucket = _bucket("ip", scope, client_ip(request))
    if _count(bucket, now - window_seconds) >= limit:
        raise _too_many()
    _add(bucket, now)


# --- Failed sign-in backoff (per account + IP) --------------------------------

# After GUARD_FREE_FAILURES failures inside GUARD_WINDOW, the next failure
# starts the backoff: BACKOFF_STEPS[0], then the next step, capped at the last.
GUARD_FREE_FAILURES = 5
GUARD_WINDOW = 900.0
BACKOFF_STEPS = (60, 120, 300, 900, 1800)


def _guard_key(scope: str, subject: str, ip: str) -> tuple[str, str]:
    return _h(f"{scope}:{subject.strip().lower()}"), _h(ip)


def check_login_backoff(scope: str, subject: str, request: Request) -> None:
    """Raise 429 while this account+IP pair is in its backoff period."""
    subject_hash, ip_hash = _guard_key(scope, subject, client_ip(request))
    now = time.time()
    with SessionLocal() as db:
        row = db.query(LoginGuard).filter_by(scope=scope, subject_hash=subject_hash, ip_hash=ip_hash).first()
        if row is not None and row.blocked_until > now:
            wait = int(row.blocked_until - now) + 1
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Demasiados intentos. Intenta de nuevo en unos minutos.",
                headers={"Retry-After": str(wait)},
            )


def note_login_failure(scope: str, subject: str, request: Request) -> None:
    subject_hash, ip_hash = _guard_key(scope, subject, client_ip(request))
    now = time.time()
    with SessionLocal() as db:
        row = (
            db.query(LoginGuard)
            .filter_by(scope=scope, subject_hash=subject_hash, ip_hash=ip_hash)
            .with_for_update()
            .first()
        )
        if row is None:
            row = LoginGuard(scope=scope, subject_hash=subject_hash, ip_hash=ip_hash, failures=0, window_started_at=now)
        if now - row.window_started_at > GUARD_WINDOW and row.blocked_until <= now:
            row.failures = 0
            row.window_started_at = now
        row.failures += 1
        over = row.failures - GUARD_FREE_FAILURES  # 0 on the GUARD_FREE_FAILURES-th failure
        if over >= 0:
            step = BACKOFF_STEPS[min(over, len(BACKOFF_STEPS) - 1)]
            row.blocked_until = now + step
        row.updated_at = datetime.now(timezone.utc)
        db.add(row)
        db.commit()


def clear_login_failures(scope: str, subject: str, request: Request) -> None:
    subject_hash, ip_hash = _guard_key(scope, subject, client_ip(request))
    with SessionLocal() as db:
        db.query(LoginGuard).filter_by(scope=scope, subject_hash=subject_hash, ip_hash=ip_hash).delete()
        db.commit()


# --- Password-confirmation failures (delete account, change password, re-grant) --
# The caller is already signed in, so this is keyed on the account only.

def check_failures(scope: str, key: str, limit: int, window_seconds: float = 900) -> None:
    bucket = _bucket("fail", scope, key)
    if _count(bucket, time.time() - window_seconds) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Demasiados intentos. Intenta de nuevo en unos minutos.",
        )


def note_failure(scope: str, key: str) -> None:
    _add(_bucket("fail", scope, key), time.time())


def clear_failures(scope: str, key: str) -> None:
    with SessionLocal() as db:
        db.execute(delete(RateLimitHit).where(RateLimitHit.bucket == _bucket("fail", scope, key)))
        db.commit()


def reset_all() -> None:
    """Tests only."""
    with SessionLocal() as db:
        db.execute(delete(RateLimitHit))
        db.execute(delete(LoginGuard))
        db.commit()
