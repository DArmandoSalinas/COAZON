"""Metric types, entries, trends, and the deterministic alarm engine."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models import AlarmRule, MetricEntry, MetricType, User
from schemas import (
    MetricEntryIn,
    MetricEntryOut,
    MetricEntryResult,
    MetricTypeOut,
    TriggeredAlarm,
)
from security import get_current_user
from seed import seed_defaults

router = APIRouter(prefix="/metrics", tags=["metrics"])

_COMPARATORS = {
    "gt": lambda a, b: a > b,
    "lt": lambda a, b: a < b,
    "gte": lambda a, b: a >= b,
    "lte": lambda a, b: a <= b,
}


def _evaluate_alarms(db: Session, user_id: int, entry: MetricEntry) -> list[TriggeredAlarm]:
    """Deterministic red-flag evaluation. Never AI — pure threshold rules."""
    triggered: list[TriggeredAlarm] = []

    rules = (
        db.query(AlarmRule)
        .filter(AlarmRule.user_id == user_id, AlarmRule.enabled.is_(True), AlarmRule.metric_key == entry.metric_key)
        .all()
    )
    for rule in rules:
        cmp = _COMPARATORS.get(rule.comparator)
        if cmp and cmp(entry.value, rule.threshold):
            triggered.append(TriggeredAlarm(message=rule.message, metric_key=entry.metric_key))

    # Built-in diastolic checks for blood pressure (doctor's thresholds).
    if entry.metric_key == "blood_pressure" and entry.value_secondary is not None:
        if entry.value_secondary > 110:
            triggered.append(TriggeredAlarm(
                message="Presión diastólica muy alta (>110 mmHg). Si tienes síntomas, acude a urgencias.",
                metric_key="blood_pressure",
            ))
        elif entry.value_secondary < 60:
            triggered.append(TriggeredAlarm(
                message="Presión diastólica muy baja (<60 mmHg). Si tienes síntomas, acude a urgencias.",
                metric_key="blood_pressure",
            ))

    # Rapid weight gain — a heart-failure warning sign. The 3-day window is
    # anchored to the entry's own timestamp so backdated entries compare
    # against their contemporaries, not against "now".
    if entry.metric_key == "weight":
        anchor = entry.measured_at or datetime.now(timezone.utc)
        since = anchor - timedelta(days=3)
        recent = (
            db.query(MetricEntry)
            .filter(
                MetricEntry.user_id == user_id,
                MetricEntry.metric_key == "weight",
                MetricEntry.measured_at >= since,
                MetricEntry.measured_at <= anchor,
                MetricEntry.id != entry.id,
            )
            .all()
        )
        if recent:
            baseline = min(r.value for r in recent)
            if entry.value - baseline >= 2.0:
                triggered.append(TriggeredAlarm(
                    message="Aumento rápido de peso (≥2 kg en pocos días). Coméntalo con tu médico pronto.",
                    metric_key="weight",
                ))

    return triggered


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

    alarms = _evaluate_alarms(db, user.id, entry)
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
