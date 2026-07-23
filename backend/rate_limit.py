"""In-memory sliding-window rate limiting.

Suitable for a single-instance deployment (Railway). For horizontal scaling
this would move to Redis, but the interface would stay the same.
"""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

_TRUSTED_PROXY_COUNT = int(os.getenv("TRUSTED_PROXY_COUNT", "1"))
_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)
_last_evict = time.monotonic()


def client_ip(request: Request) -> str:
    """Resolve the client IP, trusting a fixed number of proxy hops."""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            idx = max(0, len(parts) - _TRUSTED_PROXY_COUNT)
            return parts[idx]
    return request.client.host if request.client else "unknown"


def _evict(now: float, window: float) -> None:
    global _last_evict
    if now - _last_evict < 60:
        return
    _last_evict = now
    for key in list(_hits.keys()):
        dq = _hits[key]
        while dq and now - dq[0] > window:
            dq.popleft()
        if not dq:
            del _hits[key]


def _check(key: str, limit: int, window_seconds: float) -> None:
    now = time.monotonic()
    with _lock:
        _evict(now, window_seconds)
        dq = _hits[key]
        while dq and now - dq[0] > window_seconds:
            dq.popleft()
        if len(dq) >= limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Demasiadas solicitudes. Intenta de nuevo en un momento.",
            )
        dq.append(now)


def enforce_ip(request: Request, scope: str, limit: int, window_seconds: float = 900) -> None:
    _check(f"{scope}:{client_ip(request)}", limit, window_seconds)
