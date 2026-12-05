"""Family / caregiver sharing: read-only, granular, revocable, owner-approved.

Safety model
- Off by default per person: nothing is shared until the owner creates an invite.
- Invites are one-time codes, valid 48 hours; only a SHA-256 of the code is stored.
- Accepting a code does not share anything: the owner sees who accepted
  (name and masked email) and must approve. Data flows only after that.
- Scopes are granular (adherence, readings, alerts). The caregiver view is
  read-only; there is no write route for caregivers.
- Owner or caregiver can end a share at any time; access stops immediately.
- Every step is in an audit log the owner can read (no health values in it).
- Consent: creating an invite records share_consent "granted" with the
  current document version; ending the last share records "revoked".
- Server kill switch: FAMILY_SHARING_ENABLED=false hides every route
  (including caregiver views) without an app release.
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import legal_versions
from alarms import evaluate_limits
from consent import _dt as iso_utc, record_consent, require_processing
from database import get_db
from models import CareAuditLog, CareInvite, CareShare, DoseEvent, Medication, MetricEntry, User
from rate_limit import check_failures, enforce_ip, note_failure
from security import get_current_user

Scope = Literal["adherence", "readings", "alerts"]
SCOPES: tuple[str, ...] = ("adherence", "readings", "alerts")
INVITE_TTL = timedelta(hours=48)
MAX_OPEN_INVITES = 5
MAX_SHARES = 10
# No 0/O/1/I/L: codes are read aloud and typed by older relatives.
_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def sharing_enabled() -> bool:
    return (os.getenv("FAMILY_SHARING_ENABLED", "true") or "").strip().lower() not in ("0", "false", "no", "off")


def _require_enabled() -> None:
    if not sharing_enabled():
        raise HTTPException(status_code=404, detail={"code": "feature_disabled"})


status_router = APIRouter(prefix="/sharing", tags=["sharing"])
router = APIRouter(
    prefix="/sharing",
    tags=["sharing"],
    dependencies=[Depends(_require_enabled), Depends(require_processing)],
)


@status_router.get("/status")
def sharing_status() -> dict:
    return {"enabled": sharing_enabled(), "scopes": list(SCOPES), "invite_hours": int(INVITE_TTL.total_seconds() // 3600)}


# ---------- helpers ----------

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def normalize_code(raw: str) -> str:
    return "".join(ch for ch in (raw or "").upper() if ch in _ALPHABET)


def _new_code() -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(8))


def _scopes(raw: str) -> list[str]:
    try:
        vals = json.loads(raw or "[]")
    except ValueError:
        return []
    return [s for s in SCOPES if s in vals]


def _clean_scopes(vals: list[str]) -> list[str]:
    out = [s for s in SCOPES if s in set(vals)]
    if not out:
        raise HTTPException(status_code=422, detail="Elige al menos un tipo de dato para compartir.")
    return out


def mask_email(email: str) -> str:
    local, _, domain = (email or "").partition("@")
    if not domain:
        return "***"
    return f"{local[:1]}***@{domain}"


def _audit(db: Session, owner_id: int, action: str, *, share_id: int | None = None, actor: str = "owner", detail: str = "") -> None:
    db.add(CareAuditLog(owner_id=owner_id, share_id=share_id, actor=actor, action=action, detail=detail[:200], created_at=_now()))


def _active(share: CareShare) -> bool:
    return share.revoked_at is None and share.approved_at is not None


def _owned_share(db: Session, share_id: int, owner: User) -> CareShare:
    share = db.get(CareShare, share_id)
    if not share or share.owner_id != owner.id or share.revoked_at is not None:
        raise HTTPException(status_code=404, detail="No encontrado.")
    return share


def _followed_share(db: Session, share_id: int, caregiver: User) -> CareShare:
    share = db.get(CareShare, share_id)
    # Same 404 for "not yours", "ended" and "not approved yet": no probing.
    if not share or share.caregiver_id != caregiver.id or not _active(share):
        raise HTTPException(status_code=404, detail="No encontrado.")
    return share


def _maybe_revoke_consent(db: Session, owner: User, request: Request | None) -> None:
    open_shares = db.query(CareShare).filter(CareShare.owner_id == owner.id, CareShare.revoked_at.is_(None)).count()
    open_invites = (
        db.query(CareInvite)
        .filter(CareInvite.owner_id == owner.id, CareInvite.used_at.is_(None), CareInvite.revoked_at.is_(None), CareInvite.expires_at > _now())
        .count()
    )
    if open_shares == 0 and open_invites == 0:
        record_consent(db, user=owner, doc_type="share_consent", action="revoked", request=request, method="sharing_ended")


# ---------- schemas ----------

class InviteIn(BaseModel):
    scopes: list[Scope] = Field(min_length=1, max_length=3)
    consent_accepted: bool = False
    consent_version: str = ""


class AcceptIn(BaseModel):
    code: str = Field(min_length=4, max_length=24)


class ScopesIn(BaseModel):
    scopes: list[Scope] = Field(min_length=1, max_length=3)
    consent_accepted: bool = False


class NotifyIn(BaseModel):
    notify_missed: bool = False
    notify_alerts: bool = False


def _invite_out(inv: CareInvite) -> dict:
    return {
        "id": inv.id,
        "scopes": _scopes(inv.scopes),
        "created_at": iso_utc(inv.created_at),
        "expires_at": iso_utc(inv.expires_at),
    }


def _share_for_owner(db: Session, s: CareShare) -> dict:
    cg = db.get(User, s.caregiver_id)
    return {
        "id": s.id,
        "caregiver_name": (cg.full_name if cg else "") or "",
        "caregiver_email": mask_email(cg.email if cg else ""),
        "scopes": _scopes(s.scopes),
        "status": "active" if s.approved_at else "pending",
        "created_at": iso_utc(s.created_at),
        "approved_at": iso_utc(s.approved_at),
    }


def _share_for_caregiver(db: Session, s: CareShare) -> dict:
    owner = db.get(User, s.owner_id)
    return {
        "id": s.id,
        "owner_name": (owner.full_name if owner else "") or "",
        "scopes": _scopes(s.scopes),
        "status": "active" if s.approved_at else "pending",
        "notify_missed": bool(s.notify_missed),
        "notify_alerts": bool(s.notify_alerts),
        "created_at": iso_utc(s.created_at),
    }


# ---------- owner ----------

@router.post("/invites", status_code=status.HTTP_201_CREATED)
def create_invite(body: InviteIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_ip(request, "care-invite", limit=10, window_seconds=3600)
    current = legal_versions.CURRENT["share_consent"]
    if not body.consent_accepted or body.consent_version != current:
        raise HTTPException(status_code=428, detail={"code": "share_consent_required", "version": current})
    scopes = _clean_scopes(list(body.scopes))
    now = _now()
    open_count = (
        db.query(CareInvite)
        .filter(CareInvite.owner_id == user.id, CareInvite.used_at.is_(None), CareInvite.revoked_at.is_(None), CareInvite.expires_at > now)
        .count()
    )
    if open_count >= MAX_OPEN_INVITES:
        raise HTTPException(status_code=429, detail="Tienes demasiadas invitaciones abiertas. Cancela alguna primero.")
    active = db.query(CareShare).filter(CareShare.owner_id == user.id, CareShare.revoked_at.is_(None)).count()
    if active >= MAX_SHARES:
        raise HTTPException(status_code=429, detail="Llegaste al máximo de personas con acceso.")
    code = _new_code()
    while db.query(CareInvite).filter(CareInvite.code_hash == _hash(code)).first():
        code = _new_code()
    inv = CareInvite(
        owner_id=user.id, code_hash=_hash(code), scopes=json.dumps(scopes), consent_version=current,
        created_at=now, expires_at=now + INVITE_TTL,
    )
    db.add(inv)
    db.flush()
    record_consent(db, user=user, doc_type="share_consent", action="granted", request=request, method="checkbox+invite")
    _audit(db, user.id, "invite_created", detail=",".join(scopes))
    db.commit()
    db.refresh(inv)
    pretty = f"{code[:4]}-{code[4:]}"
    return {**_invite_out(inv), "code": pretty, "link": f"coazon://share?code={pretty}"}


@router.get("/invites")
def list_invites(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    now = _now()
    rows = (
        db.query(CareInvite)
        .filter(CareInvite.owner_id == user.id, CareInvite.used_at.is_(None), CareInvite.revoked_at.is_(None))
        .order_by(CareInvite.id.desc())
        .all()
    )
    return [_invite_out(r) for r in rows if _aware(r.expires_at) > now]


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_invite(invite_id: int, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    inv = db.get(CareInvite, invite_id)
    if not inv or inv.owner_id != user.id or inv.used_at or inv.revoked_at:
        raise HTTPException(status_code=404, detail="No encontrado.")
    inv.revoked_at = _now()
    _audit(db, user.id, "invite_cancelled")
    db.flush()
    _maybe_revoke_consent(db, user, request)
    db.commit()


@router.get("/shares")
def list_shares(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = (
        db.query(CareShare)
        .filter(CareShare.owner_id == user.id, CareShare.revoked_at.is_(None))
        .order_by(CareShare.id.desc())
        .all()
    )
    return [_share_for_owner(db, r) for r in rows]


@router.post("/shares/{share_id}/approve")
def approve_share(share_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    share = _owned_share(db, share_id, user)
    if share.approved_at is None:
        share.approved_at = _now()
        _audit(db, user.id, "approved", share_id=share.id)
        db.commit()
    return _share_for_owner(db, share)


@router.put("/shares/{share_id}/scopes")
def update_scopes(share_id: int, body: ScopesIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    share = _owned_share(db, share_id, user)
    new = _clean_scopes(list(body.scopes))
    old = _scopes(share.scopes)
    if set(new) - set(old):
        # Widening needs a fresh, explicit consent.
        if not body.consent_accepted:
            raise HTTPException(status_code=428, detail={"code": "share_consent_required", "version": legal_versions.CURRENT["share_consent"]})
        record_consent(db, user=user, doc_type="share_consent", action="granted", request=request, method="checkbox+scope_change")
        share.consent_version = legal_versions.CURRENT["share_consent"]
    share.scopes = json.dumps(new)
    _audit(db, user.id, "scopes_changed", share_id=share.id, detail=",".join(new))
    db.commit()
    return _share_for_owner(db, share)


@router.delete("/shares/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_share(share_id: int, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    share = _owned_share(db, share_id, user)
    share.revoked_at = _now()
    share.revoked_by = "owner"
    _audit(db, user.id, "revoked" if share.approved_at else "declined", share_id=share.id)
    db.flush()
    _maybe_revoke_consent(db, user, request)
    db.commit()


@router.get("/audit")
def audit_log(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = (
        db.query(CareAuditLog)
        .filter(CareAuditLog.owner_id == user.id)
        .order_by(CareAuditLog.id.desc())
        .limit(100)
        .all()
    )
    return [
        {"id": r.id, "share_id": r.share_id, "actor": r.actor, "action": r.action, "detail": r.detail, "created_at": iso_utc(r.created_at)}
        for r in rows
    ]


# ---------- caregiver ----------

@router.post("/accept", status_code=status.HTTP_201_CREATED)
def accept_invite(body: AcceptIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_ip(request, "care-accept", limit=20, window_seconds=900)
    check_failures("care-accept", str(user.id), limit=8)
    code = normalize_code(body.code)
    inv = db.query(CareInvite).filter(CareInvite.code_hash == _hash(code)).first() if len(code) == 8 else None
    now = _now()
    if not inv or inv.revoked_at or inv.used_at or _aware(inv.expires_at) <= now:
        note_failure("care-accept", str(user.id))
        # One message for unknown, used, cancelled, or expired codes.
        raise HTTPException(status_code=404, detail={"code": "invite_invalid"})
    if inv.owner_id == user.id:
        raise HTTPException(status_code=422, detail={"code": "invite_own"})
    existing = (
        db.query(CareShare)
        .filter(CareShare.owner_id == inv.owner_id, CareShare.caregiver_id == user.id, CareShare.revoked_at.is_(None))
        .first()
    )
    inv.used_at = now
    if existing:
        existing.scopes = inv.scopes
        share = existing
    else:
        share = CareShare(
            owner_id=inv.owner_id, caregiver_id=user.id, scopes=inv.scopes,
            consent_version=inv.consent_version, created_at=now,
        )
        db.add(share)
    db.flush()
    _audit(db, inv.owner_id, "invite_accepted", share_id=share.id, actor="caregiver")
    db.commit()
    return _share_for_caregiver(db, share)


@router.get("/following")
def list_following(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = (
        db.query(CareShare)
        .filter(CareShare.caregiver_id == user.id, CareShare.revoked_at.is_(None))
        .order_by(CareShare.id.desc())
        .all()
    )
    return [_share_for_caregiver(db, r) for r in rows]


@router.put("/following/{share_id}/notifications")
def set_notifications(share_id: int, body: NotifyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    share = _followed_share(db, share_id, user)
    scopes = _scopes(share.scopes)
    share.notify_missed = bool(body.notify_missed) and "adherence" in scopes
    share.notify_alerts = bool(body.notify_alerts) and "alerts" in scopes
    db.commit()
    return _share_for_caregiver(db, share)


@router.delete("/following/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
def leave_share(share_id: int, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    share = db.get(CareShare, share_id)
    if not share or share.caregiver_id != user.id or share.revoked_at is not None:
        raise HTTPException(status_code=404, detail="No encontrado.")
    share.revoked_at = _now()
    share.revoked_by = "caregiver"
    _audit(db, share.owner_id, "left", share_id=share.id, actor="caregiver")
    owner = db.get(User, share.owner_id)
    db.flush()
    if owner:
        _maybe_revoke_consent(db, owner, None)
    db.commit()


def _adherence(db: Session, owner: User, since: datetime) -> dict:
    events = (
        db.query(DoseEvent, Medication)
        .join(Medication, Medication.id == DoseEvent.medication_id)
        .filter(Medication.user_id == owner.id, DoseEvent.scheduled_for >= since, DoseEvent.scheduled_for <= _now())
        .order_by(DoseEvent.scheduled_for.desc())
        .all()
    )
    counts = {"taken": 0, "missed": 0, "skipped": 0, "pending": 0}
    recent = []
    for ev, med in events:
        counts[ev.status if ev.status in counts else "pending"] += 1
        if len(recent) < 20:
            recent.append({
                "scheduled_for": iso_utc(ev.scheduled_for),
                "status": ev.status,
                # The owner's own lock-screen choice also hides names from caregivers.
                "medication": "" if owner.hide_med_names else med.name,
            })
    return {**counts, "recent": recent}


def _alerts(db: Session, owner: User, entries: list[MetricEntry]) -> list[dict]:
    out = []
    for e in entries:
        if evaluate_limits(db, owner, e):
            out.append({"metric_key": e.metric_key, "value": e.value, "value_secondary": e.value_secondary, "measured_at": iso_utc(e.measured_at)})
    return out


def _entry(e: MetricEntry) -> dict:
    return {
        "metric_key": e.metric_key, "value": e.value, "value_secondary": e.value_secondary,
        "heart_rate": e.heart_rate, "context": e.context, "measured_at": iso_utc(e.measured_at),
    }


@router.get("/following/{share_id}/summary")
def caregiver_summary(share_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    share = _followed_share(db, share_id, user)
    owner = db.get(User, share.owner_id)
    if owner is None:
        raise HTTPException(status_code=404, detail="No encontrado.")
    scopes = _scopes(share.scopes)
    since = _now() - timedelta(days=7)
    out: dict = {"share": _share_for_caregiver(db, share), "period_days": 7, "read_only": True}
    entries: list[MetricEntry] = []
    if "readings" in scopes or "alerts" in scopes:
        entries = (
            db.query(MetricEntry)
            .filter(MetricEntry.user_id == owner.id, MetricEntry.measured_at >= since)
            .order_by(MetricEntry.measured_at.desc())
            .limit(200)
            .all()
        )
    if "adherence" in scopes:
        out["adherence"] = _adherence(db, owner, since)
    if "readings" in scopes:
        latest: dict[str, dict] = {}
        for e in entries:
            latest.setdefault(e.metric_key, _entry(e))
        out["readings"] = {"latest": latest, "recent": [_entry(e) for e in entries[:30]]}
    if "alerts" in scopes:
        out["alerts"] = _alerts(db, owner, entries)
    # Audit views at most once an hour per share, so the log stays readable.
    last = (
        db.query(CareAuditLog)
        .filter(CareAuditLog.share_id == share.id, CareAuditLog.action == "viewed")
        .order_by(CareAuditLog.id.desc())
        .first()
    )
    if not last or _aware(last.created_at) < _now() - timedelta(hours=1):
        _audit(db, owner.id, "viewed", share_id=share.id, actor="caregiver")
        db.commit()
    return out


@router.get("/notifications")
def caregiver_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """Missed doses and alerts from the last 48 h, only where the owner granted
    the scope and the caregiver turned the notice on. The app shows them in-app
    (and as a local notification); there is no server push."""
    since = _now() - timedelta(hours=48)
    shares = (
        db.query(CareShare)
        .filter(CareShare.caregiver_id == user.id, CareShare.revoked_at.is_(None), CareShare.approved_at.isnot(None))
        .all()
    )
    out: list[dict] = []
    for s in shares:
        scopes = _scopes(s.scopes)
        owner = db.get(User, s.owner_id)
        if owner is None:
            continue
        name = owner.full_name or ""
        if s.notify_missed and "adherence" in scopes:
            missed = (
                db.query(DoseEvent)
                .join(Medication, Medication.id == DoseEvent.medication_id)
                .filter(Medication.user_id == owner.id, DoseEvent.scheduled_for >= since, DoseEvent.status == "missed")
                .count()
            )
            if missed:
                out.append({"share_id": s.id, "owner_name": name, "kind": "missed", "count": missed})
        if s.notify_alerts and "alerts" in scopes:
            entries = db.query(MetricEntry).filter(MetricEntry.user_id == owner.id, MetricEntry.measured_at >= since).all()
            n = len(_alerts(db, owner, entries))
            if n:
                out.append({"share_id": s.id, "owner_name": name, "kind": "alert", "count": n})
    return out
