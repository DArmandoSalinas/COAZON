"""Default metric types and deterministic alarm rules for a new patient.

Alarm thresholds mirror common clinical warning signs. These are deterministic
rules — never AI — so a dangerous reading is flagged reliably.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from models import AlarmRule, MetricType

# Additive catalogue — existing users get new metrics on next login/seed call
# without wiping anything they already have.
_DEFAULT_METRICS: list[dict] = [
    {"key": "blood_pressure", "label": "Presión arterial", "unit": "mmHg", "target_min": 90, "target_max": 130},
    {"key": "heart_rate", "label": "Frecuencia cardíaca", "unit": "lpm", "target_min": 50, "target_max": 100},
    {"key": "weight", "label": "Peso", "unit": "kg", "target_min": None, "target_max": None},
    {"key": "glucose", "label": "Glucosa", "unit": "mg/dL", "target_min": 70, "target_max": 140},
]

_DEFAULT_ALARMS: list[dict] = [
    {
        "metric_key": "blood_pressure",
        "comparator": "gt",
        "threshold": 180,
        "message": "Presión sistólica muy alta (>180 mmHg). Si tienes síntomas, acude a urgencias.",
    },
    {
        "metric_key": "blood_pressure",
        "comparator": "lt",
        "threshold": 90,
        "message": "Presión sistólica muy baja (<90 mmHg). Si tienes síntomas, acude a urgencias.",
    },
    {
        "metric_key": "glucose",
        "comparator": "gt",
        "threshold": 250,
        "message": "Glucosa muy alta (>250 mg/dL). Si tienes síntomas, consulta a tu médico o acude a urgencias.",
    },
    {
        "metric_key": "glucose",
        "comparator": "lt",
        "threshold": 54,
        "message": "Glucosa muy baja (<54 mg/dL). Si tienes síntomas, consulta a tu médico o acude a urgencias.",
    },
]


def seed_defaults(db: Session, user_id: int) -> None:
    """Idempotently ensure default metrics + alarm rules exist for a user."""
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

    existing_alarms = {
        (row.metric_key, row.comparator, row.threshold)
        for row in db.query(AlarmRule).filter(AlarmRule.user_id == user_id).all()
    }
    for a in _DEFAULT_ALARMS:
        key = (a["metric_key"], a["comparator"], a["threshold"])
        if key in existing_alarms:
            continue
        db.add(
            AlarmRule(
                user_id=user_id,
                metric_key=a["metric_key"],
                comparator=a["comparator"],
                threshold=a["threshold"],
                message=a["message"],
            )
        )
    db.commit()
