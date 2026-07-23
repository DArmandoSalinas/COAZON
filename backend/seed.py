"""Default metric types and deterministic alarm rules for a new patient.

Alarm thresholds mirror the treating physician's written warning signs. These
are deterministic rules — never AI — so a dangerous reading is flagged reliably.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from models import AlarmRule, MetricType


def seed_defaults(db: Session, user_id: int) -> None:
    """Idempotently create the default metrics + alarm rules for a user."""
    existing = db.query(MetricType).filter(MetricType.user_id == user_id).count()
    if existing:
        return

    metrics = [
        MetricType(user_id=user_id, key="blood_pressure", label="Presión arterial", unit="mmHg", target_min=90, target_max=130),
        MetricType(user_id=user_id, key="heart_rate", label="Frecuencia cardíaca", unit="lpm", target_min=50, target_max=100),
        MetricType(user_id=user_id, key="weight", label="Peso", unit="kg"),
    ]
    db.add_all(metrics)

    # Red-flag thresholds from the prescription's "Datos de alarma".
    alarms = [
        AlarmRule(user_id=user_id, metric_key="blood_pressure", comparator="gt", threshold=180,
                  message="Presión sistólica muy alta (>180 mmHg). Si tienes síntomas, acude a urgencias."),
        AlarmRule(user_id=user_id, metric_key="blood_pressure", comparator="lt", threshold=90,
                  message="Presión sistólica muy baja (<90 mmHg). Si tienes síntomas, acude a urgencias."),
    ]
    db.add_all(alarms)
    db.commit()
