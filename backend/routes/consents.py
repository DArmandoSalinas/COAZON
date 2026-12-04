"""Read and append consent decisions. Does not require the re-consent gate."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

import legal_versions
from consent import _dt as iso_utc, has_current_grant, latest_consents, missing_required, record_consent
from database import get_db
from models import ConsentRecord, User
from regions import normalize_country, public_profile
from schemas import ConsentActionIn
from rate_limit import check_failures, note_failure
from security import get_current_user, verify_password

router = APIRouter(prefix="/consents", tags=["consents"])


def _out(row: ConsentRecord) -> dict:
    return {
        "id": row.id,
        "doc_type": row.doc_type,
        "doc_version": row.doc_version,
        "doc_sha256": row.doc_sha256,
        "action": row.action,
        "method": row.method,
        "country": row.country,
        "locale": row.locale,
        "app_version": row.app_version,
        "platform": row.platform,
        "created_at": iso_utc(row.created_at),
    }


@router.get("")
def list_consents(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    rows = (
        db.query(ConsentRecord)
        .filter(ConsentRecord.user_id == user.id)
        .order_by(ConsentRecord.id.asc())
        .all()
    )
    missing, revoked = missing_required(db, user)
    return {
        "current_versions": legal_versions.CURRENT,
        "history": [_out(row) for row in rows],
        "latest": {key: _out(row) for key, row in latest_consents(db, user.id).items()},
        "missing": missing,
        "revoked": revoked,
        "ai_processing": has_current_grant(db, user.id, "ai_processing"),
    }


@router.post("")
def act_on_consent(
    body: ConsentActionIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if body.doc_type not in legal_versions.CURRENT:
        raise HTTPException(status_code=422, detail="Tipo de documento desconocido.")
    if body.action == "granted" and body.doc_type == "health_data_consent":
        check_failures("confirm-password", str(user.id), limit=5)
        if not body.password or not verify_password(body.password, user.password_hash):
            note_failure("confirm-password", str(user.id))
            # 403 keeps the session: a 401 would make the app sign the person out.
            raise HTTPException(status_code=403, detail="Confirma tu contraseña para este consentimiento.")
    if body.action == "granted" and body.doc_type in legal_versions.REQUIRED_AT_SIGNUP and body.age_confirmed is False:
        min_age = public_profile(normalize_country(body.country or user.country or ""))["min_age"]
        raise HTTPException(status_code=422, detail=f"Debes confirmar que tienes al menos {min_age} años.")
    if body.country:
        cc = normalize_country(body.country)
        profile = public_profile(cc)
        if not profile["enabled"]:
            raise HTTPException(status_code=403, detail={"code": "region_unavailable"})
        user.country = cc
    if body.action == "revoked" and body.doc_type == "health_data_consent":
        # Revocation is recorded even without a password; deletion still asks for one.
        pass
    record_consent(
        db,
        user=user,
        doc_type=body.doc_type,
        action=body.action,
        request=request,
        method=("checkbox+password_auth" if body.password else "in_app")
        + ("+age_confirmed" if body.age_confirmed else ""),
        app_version=body.app_version,
        platform=body.platform,
        locale=user.locale or "es",
    )
    if body.action == "granted" and body.age_confirmed and body.doc_type != "age_confirmation":
        record_consent(
            db,
            user=user,
            doc_type="age_confirmation",
            action="granted",
            request=request,
            method="checkbox",
            app_version=body.app_version,
            platform=body.platform,
            locale=user.locale or "es",
        )
    db.add(user)
    db.commit()
    missing, revoked = missing_required(db, user)
    return {"ok": True, "missing": missing, "revoked": revoked}
