"""JWT creation/verification and password hashing."""

from __future__ import annotations

import hashlib
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import ExpiredSignatureError, JWTError, jwt
from sqlalchemy.orm import Session

from database import get_db
from models import AuthSession, User

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY", "change-me-in-development")
ALGORITHM = "HS256"
# Short access tokens; the refresh token keeps people signed in.
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))
# Sliding: each refresh extends the session by this much ...
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30"))
# ... up to this hard cap from sign-in.
SESSION_MAX_DAYS = int(os.getenv("SESSION_MAX_DAYS", "180"))
REFRESH_REUSE_GRACE_SECONDS = 30

# auto_error=False so a missing header yields our own uniform 401.
bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


# bcrypt only uses the first 72 bytes. bcrypt>=5 raises instead of truncating,
# so new passwords are capped at 72 bytes (schemas.RegisterRequest) and checks
# truncate the same way bcrypt 4 did, which keeps older hashes valid.
BCRYPT_MAX_BYTES = 72


def _pw_bytes(password: str) -> bytes:
    return password.encode("utf-8")[:BCRYPT_MAX_BYTES]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(_pw_bytes(password), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(_pw_bytes(plain), hashed.encode())
    except ValueError:
        return False


# --- Sessions ----------------------------------------------------------------
# Access tokens are short-lived JWTs that name a session (``sid``). Every
# request checks that the session still exists and is not revoked, so sign-out,
# a password change, or account deletion ends access at once, not when the
# token expires. The refresh token is opaque, stored only as a hash, rotated on
# every use, and a replayed old one revokes the session (token theft).

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime) -> datetime:
    # SQLite returns naive datetimes; the values were written in UTC.
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _hash_refresh(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_access_token(user_id: int, session_id: str) -> str:
    now = _now()
    payload = {
        "sub": str(user_id),
        "sid": session_id,
        "typ": "access",
        "iat": int(now.timestamp()),
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _issue(db: Session, session: AuthSession) -> dict:
    refresh = secrets.token_urlsafe(32)
    now = _now()
    if session.refresh_hash:
        session.prev_refresh_hash = session.refresh_hash
    session.refresh_hash = _hash_refresh(refresh)
    session.rotated_at = now
    hard_cap = _aware(session.created_at) + timedelta(days=SESSION_MAX_DAYS)
    session.expires_at = min(now + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS), hard_cap)
    db.add(session)
    return {
        "access_token": create_access_token(session.user_id, session.id),
        "refresh_token": refresh,
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    }


def start_session(db: Session, user: User) -> dict:
    """Create a session for ``user`` and return the token pair. Caller commits."""
    now = _now()
    session = AuthSession(
        id=uuid.uuid4().hex,
        user_id=user.id,
        refresh_hash="",
        created_at=now,
        rotated_at=now,
        expires_at=now + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
    )
    return _issue(db, session)


def refresh_session(db: Session, refresh_token: str) -> dict:
    """Rotate a refresh token. Caller commits."""
    digest = _hash_refresh(refresh_token)
    session = db.query(AuthSession).filter(AuthSession.refresh_hash == digest).first()
    if session is None:
        replayed = db.query(AuthSession).filter(AuthSession.prev_refresh_hash == digest).first()
        if replayed is not None and replayed.revoked_at is None:
            # A rotated token came back. Within a few seconds it is a client
            # retry after a lost response; later it means the token leaked.
            if _now() - _aware(replayed.rotated_at) > timedelta(seconds=REFRESH_REUSE_GRACE_SECONDS):
                revoke(db, replayed, "refresh_reuse")
                db.commit()
        raise _unauthorized("Session ended. Please sign in again.")
    if session.revoked_at is not None or _aware(session.expires_at) <= _now():
        raise _unauthorized("Session ended. Please sign in again.")
    return _issue(db, session)


def revoke(db: Session, session: AuthSession, reason: str) -> None:
    if session.revoked_at is None:
        session.revoked_at = _now()
        session.revoke_reason = reason[:24]
        db.add(session)


def revoke_all(db: Session, user_id: int, reason: str, *, keep: str | None = None) -> int:
    rows = (
        db.query(AuthSession)
        .filter(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
        .all()
    )
    n = 0
    for row in rows:
        if keep is not None and row.id == keep:
            continue
        revoke(db, row, reason)
        n += 1
    return n


def decode_token(token: str) -> tuple[int, str]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except ExpiredSignatureError:
        raise _unauthorized("Session expired. Please sign in again.")
    except JWTError:
        raise _unauthorized("Invalid authentication token.")

    sub = payload.get("sub")
    sid = payload.get("sid")
    # Tokens from before sessions existed carry no sid and are not accepted:
    # they could not be revoked.
    if sub is None or not isinstance(sid, str) or not sid:
        raise _unauthorized("Session ended. Please sign in again.")
    try:
        return int(sub), sid
    except (TypeError, ValueError):
        raise _unauthorized("Invalid authentication token.")


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthSession:
    if credentials is None or not credentials.credentials:
        raise _unauthorized("Not authenticated.")
    user_id, sid = decode_token(credentials.credentials)
    session = db.get(AuthSession, sid)
    if (
        session is None
        or session.user_id != user_id
        or session.revoked_at is not None
        or _aware(session.expires_at) <= _now()
    ):
        raise _unauthorized("Session ended. Please sign in again.")
    return session


def get_current_user(
    session: AuthSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> User:
    user = db.get(User, session.user_id)
    if not user:
        raise _unauthorized("User not found.")
    return user
