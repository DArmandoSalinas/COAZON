"""Patient profile — the single patient (v1) is the authenticated user."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import MetricEntry, User
from schemas import TRACKABLE_METRICS, ProfileIn, ProfileOut
from consent import require_processing
from security import get_current_user
from seed import seed_defaults

router = APIRouter(prefix="/profile", tags=["profile"], dependencies=[Depends(require_processing)])


def _is_complete(user: User) -> bool:
    return bool(user.full_name and user.full_name.strip())


def _conditions_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x) for x in data if str(x).strip()]
    except Exception:  # noqa: BLE001
        pass
    return [s.strip() for s in raw.split(",") if s.strip()]


def tracked_metrics(user: User) -> list[str]:
    """Metrics the person tracks; anything unreadable falls back to blood pressure."""
    try:
        data = json.loads(user.tracked_metrics or "")
    except Exception:  # noqa: BLE001
        data = None
    if not isinstance(data, list):
        return ["blood_pressure"]
    out = [k for k in TRACKABLE_METRICS if k in data]
    return out or ["blood_pressure"]


def _to_out(user: User) -> ProfileOut:
    return ProfileOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        birth_date=user.birth_date,
        sex=user.sex,
        language=user.language,
        height_cm=user.height_cm,
        weight_kg=user.weight_kg,
        conditions=_conditions_list(user.conditions),
        allergies=user.allergies or "",
        cardiologist_name=user.cardiologist_name or "",
        smoking_status=user.smoking_status or "",
        tracked_metrics=tracked_metrics(user),
        weight_unit=user.weight_unit or "",
    )


@router.get("", response_model=ProfileOut)
def get_profile(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileOut:
    # 404 signals the mobile route guard to show onboarding.
    if not _is_complete(user):
        raise HTTPException(status_code=404, detail="Profile not set up yet.")
    # Keep default metrics/alarms current for existing patients (e.g. glucose).
    seed_defaults(db, user.id)
    return _to_out(user)


@router.post("", response_model=ProfileOut)
def upsert_profile(
    body: ProfileIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProfileOut:
    first_time = not _is_complete(user)
    user.full_name = body.full_name.strip()
    user.birth_date = body.birth_date
    user.sex = body.sex
    user.language = body.language
    user.height_cm = body.height_cm
    user.weight_kg = body.weight_kg
    user.conditions = json.dumps(body.conditions, ensure_ascii=False)
    user.allergies = body.allergies.strip()
    user.cardiologist_name = body.cardiologist_name.strip()
    user.smoking_status = body.smoking_status
    if body.tracked_metrics is not None:
        user.tracked_metrics = json.dumps(body.tracked_metrics)
    if body.weight_unit is not None:
        user.weight_unit = body.weight_unit
    db.add(user)
    db.commit()
    db.refresh(user)

    # Seed default metrics + alarm rules on first completion.
    if first_time:
        seed_defaults(db, user.id)

    # Baseline weight → first diary entry (descriptive log, not advice).
    if body.weight_kg is not None:
        already = (
            db.query(MetricEntry)
            .filter(MetricEntry.user_id == user.id, MetricEntry.metric_key == "weight")
            .count()
        )
        if already == 0:
            db.add(
                MetricEntry(
                    user_id=user.id,
                    metric_key="weight",
                    value=body.weight_kg,
                    measured_at=datetime.now(timezone.utc),
                    note="Peso inicial (perfil)",
                )
            )
            db.commit()

    return _to_out(user)
