"""Default metric types and reference limits for a new patient.

Reference numbers are editable starting points, not a clinical instruction.
Alarms stay deterministic and stay silent until the user confirms the limits.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from models import MetricLimit, MetricType

# Additive catalogue — existing users get new metrics on next login/seed call
# without wiping anything they already have.
_DEFAULT_METRICS: list[dict] = [
    {"key": "blood_pressure", "label": "Presión arterial", "unit": "mmHg", "target_min": 90, "target_max": 130},
    {"key": "heart_rate", "label": "Frecuencia cardíaca", "unit": "lpm", "target_min": 50, "target_max": 100},
    {"key": "weight", "label": "Peso", "unit": "kg", "target_min": None, "target_max": None},
    {"key": "glucose", "label": "Glucosa", "unit": "mg/dL", "target_min": 70, "target_max": 140},
]

# General reference values the user must review. Label in the app:
# "Valores de referencia generales; confirma con tu médico".
_REFERENCE_LIMITS: list[dict] = [
    {"metric_key": "blood_pressure", "unit": "mmHg", "lower": 90, "upper": 180},
    {"metric_key": "blood_pressure_diastolic", "unit": "mmHg", "lower": 60, "upper": 110},
    {"metric_key": "glucose", "unit": "mg/dL", "lower": 54, "upper": 250},
    {"metric_key": "heart_rate", "unit": "lpm", "lower": None, "upper": None},
    {"metric_key": "weight", "unit": "kg", "lower": None, "upper": None, "delta_max": 2.0, "window_days": 3},
]


def seed_defaults(db: Session, user_id: int, *, commit: bool = True) -> None:
    """Idempotently ensure default metrics and reference limits exist."""
    existing_keys = {
        row.key
        for row in db.query(MetricType.key).filter(MetricType.user_id == user_id).all()
    }
    for m in _DEFAULT_METRICS:
        if m["key"] in existing_keys:
            continue
        db.add(
            MetricType(
                user_id=user_id,
                key=m["key"],
                label=m["label"],
                unit=m["unit"],
                target_min=m["target_min"],
                target_max=m["target_max"],
            )
        )

    existing_limits = {
        row.metric_key
        for row in db.query(MetricLimit.metric_key).filter(MetricLimit.user_id == user_id).all()
    }
    for item in _REFERENCE_LIMITS:
        if item["metric_key"] in existing_limits:
            continue
        db.add(
            MetricLimit(
                user_id=user_id,
                metric_key=item["metric_key"],
                unit=item["unit"],
                lower=item.get("lower"),
                upper=item.get("upper"),
                delta_max=item.get("delta_max"),
                window_days=item.get("window_days"),
            )
        )
    if commit:
        db.commit()
