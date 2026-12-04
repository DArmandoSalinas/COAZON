"""Authentication, registration consents, export, and account deletion."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

import legal_versions
from consent import export_user, missing_required, record_consent, write_deletion_receipt
from database import get_db
from models import AuthSession, ConsentRecord, LimitConfirmation, User
from rate_limit import (
    check_failures,
    check_login_backoff,
    clear_failures,
    clear_login_failures,
    enforce_ip,
    note_failure,
    note_login_failure,
)
from regions import normalize_country, public_profile, unavailable_message
from schemas import (
    ChangePasswordRequest,
    DeleteAccountRequest,
    LoginRequest,
    PreferencesIn,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
)
from security import (
    get_current_session,
    get_current_user,
    hash_password,
    refresh_session,
    revoke,
    revoke_all,
    start_session,
    verify_password,
)
from seed import seed_defaults

router = APIRouter(prefix="/auth", tags=["auth"])


def _required_docs(country: str) -> list[str]:
    docs = list(legal_versions.REQUIRED_AT_SIGNUP)
    if country == "US":
        docs.append("consumer_health_policy")
    return docs


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    enforce_ip(request, "register", limit=8)
    country = normalize_country(body.country)
    profile = public_profile(country)
    if not profile["enabled"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "region_unavailable",
                "message": unavailable_message(body.locale),
            },
        )
    if not body.age_confirmed:
        raise HTTPException(
            status_code=422,
            detail=f"Debes confirmar que tienes al menos {profile['min_age']} años.",
        )

    accepted = {c.doc_type: c for c in body.consents if c.accepted}
    required = _required_docs(country)
    missing = [doc for doc in required if doc not in accepted]
    if missing:
        raise HTTPException(status_code=422, detail={"code": "consent_missing", "missing": missing})
    stale = [
        doc for doc in required
        if accepted[doc].doc_version != legal_versions.CURRENT[doc]
    ]
    if stale:
        raise HTTPException(status_code=422, detail={"code": "stale_consent", "stale": stale})

    email = body.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con este correo.")

    user = User(
        email=email,
        password_hash=hash_password(body.password),
        country=country,
        locale=body.locale,
        language=body.locale,
    )
    db.add(user)
    db.flush()

    for choice in body.consents:
        if not choice.accepted:
            continue
        if choice.doc_type not in legal_versions.CURRENT:
            db.rollback()
            raise HTTPException(status_code=422, detail=f"Tipo de documento desconocido: {choice.doc_type}")
        if choice.doc_version != legal_versions.CURRENT[choice.doc_type]:
            db.rollback()
            raise HTTPException(status_code=422, detail={"code": "stale_consent", "stale": [choice.doc_type]})
        record_consent(
            db,
            user=user,
            doc_type=choice.doc_type,
            action="granted",
            request=request,
            method="checkbox+password_auth",
            app_version=body.app_version,
            platform=body.platform,
            locale=body.locale,
        )
    record_consent(
        db,
        user=user,
        doc_type="age_confirmation",
        action="granted",
        request=request,
        method="checkbox",
        app_version=body.app_version,
        platform=body.platform,
        locale=body.locale,
    )
    seed_defaults(db, user.id, commit=False)
    tokens = start_session(db, user)
    db.commit()
    return TokenResponse(**tokens)


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    enforce_ip(request, "login", limit=40)
    email = body.email.lower().strip()
    # Backoff on failed sign-ins for this account from this IP only, so a
    # stranger cannot lock the owner out from another network.
    check_login_backoff("login", email, request)
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(body.password, user.password_hash):
        note_login_failure("login", email, request)
        raise HTTPException(status_code=401, detail="Correo o contraseña incorrectos.")
    clear_login_failures("login", email, request)
    tokens = start_session(db, user)
    db.commit()
    return TokenResponse(**tokens)


@router.post("/refresh", response_model=TokenResponse)
def refresh(body: RefreshRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    enforce_ip(request, "refresh", limit=120)
    tokens = refresh_session(db, body.refresh_token)
    db.commit()
    return TokenResponse(**tokens)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(session: AuthSession = Depends(get_current_session), db: Session = Depends(get_db)) -> None:
    """End this device's session. Its access and refresh tokens stop working now."""
    revoke(db, session, "logout")
    db.commit()


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: ChangePasswordRequest,
    session: AuthSession = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Change the password and sign out every other device."""
    check_failures("confirm-password", str(user.id), limit=5)
    if not verify_password(body.current_password, user.password_hash):
        note_failure("confirm-password", str(user.id))
        raise HTTPException(status_code=403, detail="Contraseña incorrecta.")
    clear_failures("confirm-password", str(user.id))
    user.password_hash = hash_password(body.new_password)
    db.add(user)
    revoke_all(db, user.id, "password_change", keep=session.id)
    db.commit()


@router.get("/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    missing, revoked = missing_required(db, user)
    confirmed = (
        db.query(LimitConfirmation.id).filter(LimitConfirmation.user_id == user.id).first() is not None
    )
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "language": user.language,
        "locale": user.locale,
        "country": user.country,
        "hide_med_names": user.hide_med_names,
        "disclaimer_acknowledged": user.disclaimer_acknowledged_at is not None,
        "limits_confirmed": confirmed,
        "consent": {"ok": not missing and not revoked, "missing": missing, "revoked": revoked},
    }


@router.get("/export")
def export_account(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Portable copy of the account. Reachable even when re-consent is pending."""
    enforce_ip(request, "export", limit=5, window_seconds=3600)
    return export_user(db, user)


@router.delete("/account", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    body: DeleteAccountRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    check_failures("confirm-password", str(user.id), limit=5)
    if not verify_password(body.password, user.password_hash):
        note_failure("confirm-password", str(user.id))
        # 403, not 401: the session is valid, only the confirmation failed.
        # A 401 makes the app sign the person out instead of showing the error.
        raise HTTPException(status_code=403, detail="Contraseña incorrecta.")
    # Receipt has a hash and a timestamp only — no health data, no email.
    write_deletion_receipt(db, user.id)
    db.delete(user)
    db.commit()


@router.put("/preferences")
def update_preferences(
    body: PreferencesIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if body.hide_med_names is not None:
        user.hide_med_names = body.hide_med_names
    if body.language is not None:
        user.language = body.language
    db.add(user)
    db.commit()
    return {"hide_med_names": user.hide_med_names, "language": user.language}


@router.post("/disclaimer", status_code=status.HTTP_204_NO_CONTENT)
def acknowledge_disclaimer(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Record the one-time medical-disclaimer acknowledgment."""
    user.disclaimer_acknowledged_at = datetime.now(timezone.utc)
    record_consent(
        db,
        user=user,
        doc_type="medical_disclaimer",
        action="granted",
        request=None,
        method="acknowledgment",
        locale=user.locale or "es",
    )
    db.add(user)
    db.commit()


def _consent_count(db: Session, user_id: int) -> int:
    return db.query(ConsentRecord).filter(ConsentRecord.user_id == user_id).count()
