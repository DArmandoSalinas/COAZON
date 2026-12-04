"""Metric types, entries, user-set limits, and the deterministic alarm engine."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.orm import Session

from alarms import evaluate_limits
from consent import _dt as iso_utc, limits_snapshot, require_processing
from database import get_db
from models import LimitConfirmation, MetricEntry, MetricLimit, MetricType, User
from schemas import (
    LimitsUpdate,
    MetricEntryIn,
    MetricEntryOut,
    MetricEntryResult,
    MetricTypeOut,
)
from security import get_current_user
from seed import seed_defaults

router = APIRouter(prefix="/metrics", tags=["metrics"], dependencies=[Depends(require_processing)])


def _limit_out(row: MetricLimit) -> dict:
    return {
        "metric_key": row.metric_key,
        "unit": row.unit,
        "lower": row.lower,
        "upper": row.upper,
        "delta_max": row.delta_max,
        "window_days": row.window_days,
        "enabled": row.enabled,
        "reference_label": "Valores de referencia generales; confirma con tu médico",
    }


@router.get("/types", response_model=list[MetricTypeOut])
def list_types(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[MetricType]:
    # Ensure newly added defaults (e.g. glucose) appear for existing patients.
    seed_defaults(db, user.id)
    return db.query(MetricType).filter(MetricType.user_id == user.id, MetricType.enabled.is_(True)).all()


@router.get("/entries", response_model=list[MetricEntryOut])
def list_entries(
    metric_key: str | None = None,
    days: int = 90,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MetricEntry]:
    since = datetime.now(timezone.utc) - timedelta(days=min(days, 730))
    q = db.query(MetricEntry).filter(MetricEntry.user_id == user.id, MetricEntry.measured_at >= since)
    if metric_key:
        q = q.filter(MetricEntry.metric_key == metric_key)
    return q.order_by(MetricEntry.measured_at.asc()).all()


@router.post("/entries", response_model=MetricEntryResult, status_code=status.HTTP_201_CREATED)
def create_entry(
    body: MetricEntryIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MetricEntryResult:
    entry = MetricEntry(
        user_id=user.id,
        metric_key=body.metric_key,
        value=body.value,
        value_secondary=body.value_secondary,
        heart_rate=body.heart_rate,
        context=body.context,
        note=body.note,
        measured_at=body.measured_at or datetime.now(timezone.utc),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    alarms = evaluate_limits(db, user, entry)
    return MetricEntryResult(entry=MetricEntryOut.model_validate(entry), alarms=alarms)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(
    entry_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    entry = db.get(MetricEntry, entry_id)
    if not entry or entry.user_id != user.id:
        raise HTTPException(status_code=404, detail="Entry not found.")
    db.delete(entry)
    db.commit()


@router.get("/limits")
def list_limits(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    seed_defaults(db, user.id)
    rows = db.query(MetricLimit).filter(MetricLimit.user_id == user.id).order_by(MetricLimit.id.asc()).all()
    latest = (
        db.query(LimitConfirmation)
        .filter(LimitConfirmation.user_id == user.id)
        .order_by(LimitConfirmation.id.desc())
        .first()
    )
    return {
        "limits": [_limit_out(row) for row in rows],
        "confirmed_at": iso_utc(latest.confirmed_at) if latest else None,
        "reference_label": "Valores de referencia generales; confirma con tu médico",
    }


@router.put("/limits")
def update_limits(
    body: LimitsUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    seed_defaults(db, user.id)
    by_key = {
        row.metric_key: row
        for row in db.query(MetricLimit).filter(MetricLimit.user_id == user.id).all()
    }
    for item in body.limits:
        row = by_key.get(item.metric_key)
        if row is None:
            row = MetricLimit(user_id=user.id, metric_key=item.metric_key, unit="")
            db.add(row)
            by_key[item.metric_key] = row
        row.lower = item.lower
        row.upper = item.upper
        row.delta_max = item.delta_max
        row.window_days = item.window_days
        row.enabled = item.enabled
    db.commit()
    return list_limits(user, db)


@router.post("/limits/confirm")
def confirm_limits(
    body: LimitsUpdate | None = Body(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Record that the user reviewed the limits. Optional body updates them first."""
    if body is not None and body.limits:
        update_limits(body, user, db)
    seed_defaults(db, user.id)
    db.add(LimitConfirmation(
        user_id=user.id,
        confirmed_at=datetime.now(timezone.utc),
        snapshot=limits_snapshot(db, user.id),
    ))
    db.commit()
    return list_limits(user, db)
