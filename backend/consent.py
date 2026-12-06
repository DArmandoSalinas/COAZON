"""Consent writes, the re-consent gate, and export assembly.

Consent rows are append-only. Grant and revoke insert a new row.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

import legal_versions
from database import get_db
from models import (
    DoseNote,
    Appointment,
    ConsentRecord,
    DeletionReceipt,
    DoseEvent,
    EmergencyContact,
    InjectionLog,
    LimitConfirmation,
    Medication,
    MetricEntry,
    MetricLimit,
    MetricType,
    Study,
    User,
)
from rate_limit import client_ip
from security import SECRET_KEY, get_current_user


class ConsentRequired(Exception):
    def __init__(self, missing: list[str], revoked: list[str] | None = None):
        self.missing = missing
        self.revoked = revoked or []


def latest_consents(db: Session, user_id: int) -> dict[str, ConsentRecord]:
    rows = (
        db.query(ConsentRecord)
        .filter(ConsentRecord.user_id == user_id)
        .order_by(ConsentRecord.created_at.asc(), ConsentRecord.id.asc())
        .all()
    )
    latest: dict[str, ConsentRecord] = {}
    for row in rows:
        latest[row.doc_type] = row
    return latest


def has_current_grant(db: Session, user_id: int, doc_type: str) -> bool:
    row = latest_consents(db, user_id).get(doc_type)
    if row is None:
        return False
    return row.action == "granted" and row.doc_version == legal_versions.CURRENT[doc_type]


def missing_required(db: Session, user: User) -> tuple[list[str], list[str]]:
    latest = latest_consents(db, user.id)
    missing: list[str] = []
    revoked: list[str] = []
    if not (user.country or "").strip():
        missing.append("country")
    required = list(legal_versions.REQUIRED_FOR_PROCESSING)
    if (user.country or "").upper() == "US":
        required.append("consumer_health_policy")
    for doc in required:
        row = latest.get(doc)
        current = legal_versions.CURRENT[doc]
        if row is None or row.doc_version != current or row.action != "granted":
            missing.append(doc)
            if row is not None and row.action == "revoked":
                revoked.append(doc)
    return missing, revoked


def require_processing(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    """Block health-data routes until required consents match the current versions."""
    missing, revoked = missing_required(db, user)
    if missing or revoked:
        raise ConsentRequired(missing, revoked)
    return user


def record_consent(
    db: Session,
    *,
    user: User,
    doc_type: str,
    action: str,
    request: Request | None,
    method: str,
    app_version: str = "",
    platform: str = "",
    locale: str = "",
) -> ConsentRecord:
    if doc_type not in legal_versions.CURRENT:
        raise HTTPException(status_code=422, detail=f"Tipo de documento desconocido: {doc_type}")
    if action not in ("granted", "revoked"):
        raise HTTPException(status_code=422, detail="La acción debe ser granted o revoked.")
    row = ConsentRecord(
        user_id=user.id,
        doc_type=doc_type,
        doc_version=legal_versions.CURRENT[doc_type],
        doc_sha256=legal_versions.document_sha256(doc_type),
        action=action,
        method=method,
        country=(user.country or "")[:2],
        ip=client_ip(request) if request is not None else "",
        user_agent=(request.headers.get("user-agent", "")[:300] if request is not None else ""),
        app_version=(app_version or "")[:32],
        platform=(platform or "")[:24],
        locale=(locale or user.locale or "es")[:8],
        created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    return row


def deletion_hash(user_id: int) -> str:
    payload = f"{SECRET_KEY}:{user_id}".encode()
    return hashlib.sha256(payload).hexdigest()


def write_deletion_receipt(db: Session, user_id: int) -> DeletionReceipt:
    row = DeletionReceipt(user_id_hash=deletion_hash(user_id), deleted_at=datetime.now(timezone.utc))
    db.add(row)
    return row


def _dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:  # SQLite drops tzinfo; stored values are UTC
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def export_user(db: Session, user: User) -> dict:
    """Machine-readable copy of everything stored about this user."""
    meds = db.query(Medication).filter(Medication.user_id == user.id).all()
    med_ids = [m.id for m in meds]
    dose_events = (
        db.query(DoseEvent).filter(DoseEvent.medication_id.in_(med_ids)).all() if med_ids else []
    )
    injections = (
        db.query(InjectionLog).filter(InjectionLog.medication_id.in_(med_ids)).all() if med_ids else []
    )
    dose_notes = db.query(DoseNote).filter(DoseNote.user_id == user.id).all()
    limits = db.query(MetricLimit).filter(MetricLimit.user_id == user.id).all()
    confirmations = db.query(LimitConfirmation).filter(LimitConfirmation.user_id == user.id).all()
    entries = db.query(MetricEntry).filter(MetricEntry.user_id == user.id).all()
    types = db.query(MetricType).filter(MetricType.user_id == user.id).all()
    studies = db.query(Study).filter(Study.user_id == user.id).all()
    appointments = db.query(Appointment).filter(Appointment.user_id == user.id).all()
    contacts = db.query(EmergencyContact).filter(EmergencyContact.user_id == user.id).all()
    consents = (
        db.query(ConsentRecord)
        .filter(ConsentRecord.user_id == user.id)
        .order_by(ConsentRecord.id.asc())
        .all()
    )

    def med_out(m: Medication) -> dict:
        return {
            "id": m.id,
            "name": m.name,
            "brand": m.brand,
            "form": m.form,
            "dose": m.dose,
            "notes": m.notes,
            "schedule_type": m.schedule_type,
            "times": m.times,
            "interval_hours": m.interval_hours,
            "weekday": m.weekday,
            "course_type": m.course_type,
            "start_date": m.start_date.isoformat() if m.start_date else None,
            "end_date": m.end_date.isoformat() if m.end_date else None,
            "quantity": m.quantity,
            "archived": m.archived,
            "is_injection": m.is_injection,
            "dose_changes": [
                {"effective_date": c.effective_date.isoformat(), "new_dose": c.new_dose, "note": c.note, "applied": c.applied}
                for c in m.dose_changes
            ],
        }

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "profile": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "birth_date": user.birth_date.isoformat() if user.birth_date else None,
            "sex": user.sex,
            "language": user.language,
            "locale": user.locale,
            "country": user.country,
            "height_cm": user.height_cm,
            "weight_kg": user.weight_kg,
            "conditions": user.conditions,
            "allergies": user.allergies,
            "cardiologist_name": user.cardiologist_name,
            "smoking_status": user.smoking_status,
            "hide_med_names": user.hide_med_names,
            "disclaimer_acknowledged_at": _dt(user.disclaimer_acknowledged_at),
            "created_at": _dt(user.created_at),
        },
        "medications": [med_out(m) for m in meds],
        "dose_events": [
            {"id": e.id, "medication_id": e.medication_id, "scheduled_for": _dt(e.scheduled_for), "status": e.status, "acted_at": _dt(e.acted_at)}
            for e in dose_events
        ],
        "dose_notes": [
            {"id": n.id, "medication_id": n.medication_id, "scheduled_for": _dt(n.scheduled_for), "noted_at": _dt(n.noted_at), "tags": n.tags, "note": n.note}
            for n in dose_notes
        ],
        "injection_logs": [
            {"id": i.id, "medication_id": i.medication_id, "applied_at": _dt(i.applied_at), "site": i.site, "note": i.note}
            for i in injections
        ],
        "metric_types": [
            {"key": t.key, "label": t.label, "unit": t.unit, "target_min": t.target_min, "target_max": t.target_max}
            for t in types
        ],
        "metric_entries": [
            {
                "id": e.id,
                "metric_key": e.metric_key,
                "value": e.value,
                "value_secondary": e.value_secondary,
                "heart_rate": e.heart_rate,
                "context": e.context,
                "note": e.note,
                "measured_at": _dt(e.measured_at),
            }
            for e in entries
        ],
        "limits": [
            {
                "metric_key": row.metric_key,
                "unit": row.unit,
                "lower": row.lower,
                "upper": row.upper,
                "delta_max": row.delta_max,
                "window_days": row.window_days,
                "enabled": row.enabled,
            }
            for row in limits
        ],
        "limit_confirmations": [
            {"confirmed_at": _dt(c.confirmed_at), "snapshot": c.snapshot} for c in confirmations
        ],
        "studies": [
            {"id": s.id, "name": s.name, "status": s.status, "result_note": s.result_note}
            for s in studies
        ],
        "appointments": [
            {"id": a.id, "title": a.title, "location": a.location, "scheduled_at": _dt(a.scheduled_at), "note": a.note}
            for a in appointments
        ],
        "emergency_contacts": [
            {"id": c.id, "name": c.name, "phone": c.phone, "relationship_label": c.relationship_label}
            for c in contacts
        ],
        "care_sharing": {
            "shared_by_me": [
                {"id": s.id, "scopes": s.scopes, "created_at": _dt(s.created_at), "approved_at": _dt(s.approved_at), "revoked_at": _dt(s.revoked_at)}
                for s in user.care_shares_owned
            ],
            "following": [
                {"id": s.id, "scopes": s.scopes, "created_at": _dt(s.created_at), "revoked_at": _dt(s.revoked_at)}
                for s in user.care_shares_following
            ],
            "audit": [
                {"action": a.action, "actor": a.actor, "share_id": a.share_id, "created_at": _dt(a.created_at)}
                for a in user.care_audit_owned
            ],
        },
        "consents": [
            {
                "doc_type": c.doc_type,
                "doc_version": c.doc_version,
                "doc_sha256": c.doc_sha256,
                "action": c.action,
                "method": c.method,
                "country": c.country,
                "created_at": _dt(c.created_at),
            }
            for c in consents
        ],
    }


def limits_snapshot(db: Session, user_id: int) -> str:
    rows = db.query(MetricLimit).filter(MetricLimit.user_id == user_id).all()
    payload = [
        {"metric_key": r.metric_key, "lower": r.lower, "upper": r.upper, "delta_max": r.delta_max}
        for r in rows
    ]
    return json.dumps(payload, ensure_ascii=False)
