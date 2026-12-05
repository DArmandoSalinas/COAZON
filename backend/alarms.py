"""Deterministic alarms against limits the user reviewed.

Copy is factual. It names the reading and the limit the user set, and the
local emergency number. It does not interpret the reading.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from models import LimitConfirmation, MetricEntry, MetricLimit, User
from regions import public_profile
from schemas import TriggeredAlarm


def fmt_number(value: float) -> str:
    if abs(value - round(value)) < 1e-6:
        return str(int(round(value)))
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return text


def limit_message(
    *,
    value: float,
    unit: str,
    limit: float,
    above: bool,
    emergency_number: str,
    language: str,
) -> str:
    shown = fmt_number(value)
    cap = fmt_number(limit)
    if (language or "es").lower().startswith("en"):
        side = "above" if above else "below"
        return (
            f"Your reading ({shown} {unit}) is {side} the limit you set ({cap}). "
            f"If you have symptoms, call {emergency_number}."
        )
    side = "por encima" if above else "por debajo"
    return (
        f"Tu registro ({shown} {unit}) está {side} del límite que configuraste ({cap}). "
        f"Si tienes síntomas, llama al {emergency_number}."
    )


def weight_delta_message(
    *,
    value: float,
    baseline: float,
    delta: float,
    limit: float,
    emergency_number: str,
    language: str,
) -> str:
    if (language or "es").lower().startswith("en"):
        return (
            f"Your weight reading ({fmt_number(value)} kg) is {fmt_number(delta)} kg "
            f"above a recent reading ({fmt_number(baseline)} kg), above the change "
            f"you set ({fmt_number(limit)} kg). If you have symptoms, call {emergency_number}."
        )
    return (
        f"Tu registro de peso ({fmt_number(value)} kg) subió {fmt_number(delta)} kg "
        f"respecto de un registro reciente ({fmt_number(baseline)} kg), por encima del "
        f"límite que configuraste ({fmt_number(limit)} kg). Si tienes síntomas, llama al {emergency_number}."
    )


# Fixed glucose safety thresholds (mg/dL). They fire whether or not the person
# has confirmed limits, and they never change with the person's settings.
# 54 mg/dL is the "clinically significant low" line in common published
# guidance; 400 mg/dL is well above any usual personal target. Both are listed
# in docs/LEGAL_REVIEW_CHECKLIST.md for clinical review. They trigger a factual
# message only: no dose, insulin, food, or treatment suggestion.
GLUCOSE_SAFETY_LOW = 54.0
GLUCOSE_SAFETY_HIGH = 400.0


def glucose_safety_message(
    *,
    value: float,
    threshold: float,
    above: bool,
    own_limit: float | None,
    emergency_number: str,
    language: str,
) -> str:
    shown = fmt_number(value)
    cap = fmt_number(threshold)
    if (language or "es").lower().startswith("en"):
        side = "above" if above else "below"
        own = f" Your own limit is {fmt_number(own_limit)} mg/dL." if own_limit is not None else ""
        return (
            f"Your glucose reading ({shown} mg/dL) is {side} {cap} mg/dL, COAZON's fixed safety threshold.{own} "
            f"If you have symptoms or feel unwell, call {emergency_number}. Follow the plan your doctor gave you."
        )
    side = "por encima" if above else "por debajo"
    own = f" Tu límite es {fmt_number(own_limit)} mg/dL." if own_limit is not None else ""
    return (
        f"Tu registro de glucosa ({shown} mg/dL) está {side} de {cap} mg/dL, el umbral fijo de seguridad de COAZON.{own} "
        f"Si tienes síntomas o te sientes mal, llama al {emergency_number}. Sigue el plan que te dio tu médico."
    )


def glucose_safety_alarms(user: User, entry: MetricEntry, own: "MetricLimit | None") -> list[TriggeredAlarm]:
    """Fixed low/high glucose thresholds. Deterministic; no limits needed."""
    if entry.metric_key != "glucose" or entry.value is None:
        return []
    emergency = public_profile(user.country).get("emergency_number") or "local emergency number"
    lang = user.language or user.locale or "es"
    if entry.value < GLUCOSE_SAFETY_LOW:
        return [TriggeredAlarm(
            message=glucose_safety_message(
                value=entry.value, threshold=GLUCOSE_SAFETY_LOW, above=False,
                own_limit=own.lower if own is not None and own.enabled else None,
                emergency_number=emergency, language=lang,
            ),
            metric_key="glucose",
        )]
    if entry.value > GLUCOSE_SAFETY_HIGH:
        return [TriggeredAlarm(
            message=glucose_safety_message(
                value=entry.value, threshold=GLUCOSE_SAFETY_HIGH, above=True,
                own_limit=own.upper if own is not None and own.enabled else None,
                emergency_number=emergency, language=lang,
            ),
            metric_key="glucose",
        )]
    return []


def limits_confirmed(db: Session, user_id: int) -> bool:
    return (
        db.query(LimitConfirmation.id).filter(LimitConfirmation.user_id == user_id).first()
        is not None
    )


def evaluate_limits(db: Session, user: User, entry: MetricEntry) -> list[TriggeredAlarm]:
    """Compare a new entry with the user's confirmed limits. No AI.

    Glucose also has fixed safety thresholds that apply before any limits are
    confirmed. When one fires, it replaces the same-side personal-limit message
    and quotes the person's own limit.
    """
    if entry.metric_key == "glucose":
        own = (
            db.query(MetricLimit)
            .filter(MetricLimit.user_id == user.id, MetricLimit.metric_key == "glucose")
            .first()
        )
        safety = glucose_safety_alarms(user, entry, own if limits_confirmed(db, user.id) else None)
        if safety:
            return safety
    if not limits_confirmed(db, user.id):
        return []

    rows = (
        db.query(MetricLimit)
        .filter(MetricLimit.user_id == user.id, MetricLimit.enabled.is_(True))
        .all()
    )
    by_key = {row.metric_key: row for row in rows}
    emergency = public_profile(user.country).get("emergency_number") or "local emergency number"
    lang = user.language or user.locale or "es"
    triggered: list[TriggeredAlarm] = []

    def _check(limit: MetricLimit | None, value: float | None, metric_key: str) -> None:
        if limit is None or value is None:
            return
        unit = limit.unit or ""
        if limit.upper is not None and value > limit.upper:
            triggered.append(TriggeredAlarm(
                message=limit_message(
                    value=value, unit=unit, limit=limit.upper, above=True,
                    emergency_number=emergency, language=lang,
                ),
                metric_key=metric_key,
            ))
        if limit.lower is not None and value < limit.lower:
            triggered.append(TriggeredAlarm(
                message=limit_message(
                    value=value, unit=unit, limit=limit.lower, above=False,
                    emergency_number=emergency, language=lang,
                ),
                metric_key=metric_key,
            ))

    _check(by_key.get(entry.metric_key), entry.value, entry.metric_key)
    if entry.metric_key == "blood_pressure":
        _check(by_key.get("blood_pressure_diastolic"), entry.value_secondary, "blood_pressure")
    if entry.heart_rate is not None and entry.metric_key != "heart_rate":
        _check(by_key.get("heart_rate"), float(entry.heart_rate), "heart_rate")

    weight = by_key.get("weight")
    if entry.metric_key == "weight" and weight is not None and weight.delta_max is not None:
        window = weight.window_days or 3
        anchor = entry.measured_at
        since = anchor - timedelta(days=window)
        recent = (
            db.query(MetricEntry)
            .filter(
                MetricEntry.user_id == user.id,
                MetricEntry.metric_key == "weight",
                MetricEntry.measured_at >= since,
                MetricEntry.measured_at <= anchor,
                MetricEntry.id != entry.id,
            )
            .all()
        )
        if recent:
            baseline = min(r.value for r in recent)
            delta = entry.value - baseline
            if delta >= weight.delta_max:
                triggered.append(TriggeredAlarm(
                    message=weight_delta_message(
                        value=entry.value,
                        baseline=baseline,
                        delta=delta,
                        limit=weight.delta_max,
                        emergency_number=emergency,
                        language=lang,
                    ),
                    metric_key="weight",
                ))

    return triggered
