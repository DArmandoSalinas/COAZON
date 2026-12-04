"""Rights-request log for requests that also go out by email."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from database import get_db
from models import PrivacyRequest, User
from rate_limit import enforce_ip
from schemas import PrivacyRequestIn
from security import bearer_scheme, get_current_session

router = APIRouter(prefix="/privacy", tags=["privacy"])

_TARGET_DAYS = 30


def _optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    if credentials is None or not credentials.credentials:
        return None
    session = get_current_session(credentials, db)
    return db.get(User, session.user_id)


@router.post("/requests", status_code=201)
def create_request(
    body: PrivacyRequestIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User | None = Depends(_optional_user),
) -> dict:
    enforce_ip(request, "privacy-request", limit=10)
    email = (body.email or (user.email if user else "") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=422, detail="Indica un correo para dar seguimiento.")
    # Do not store the free-text message if it is empty; keep the type and status.
    row = PrivacyRequest(
        user_id=user.id if user else None,
        email=email,
        request_type=body.request_type,
        message=(body.message or "")[:2000],
        status="received",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "status": row.status,
        "request_type": row.request_type,
        "target_days": _TARGET_DAYS,
    }
