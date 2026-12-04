"""Doctor-ready report — aggregates meds, adherence, metrics, and studies."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import Appointment, DoseEvent, Medication, MetricEntry, MetricType, Study, User
from schemas import (
    AdherenceSummary,
    AppointmentOut,
    BpLoggingSummary,
    DiaryReadiness,
    MetricSummary,
    ReportMedication,
    ReportPatientInfo,
    ReportSummary,
    StudyOut,
)
from consent import require_processing
from schedule import diary_stats, parse_local_date
from security import get_current_user

router = APIRouter(prefix="/report", tags=["report"], dependencies=[Depends(require_processing)])

_WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

DISCLAIMER = (
    "COAZON no diagnostica, no prescribe y no es un dispositivo médico. "
    "Esta información es un resumen de los datos que registraste. Consulta a tu médico."
)


def _conditions_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x) for x in data if str(x).strip()]
    except Exception:  # noqa: BLE001
        pass
    return [s.strip() for s in str(raw).split(",") if s.strip()]


def _schedule_text(med: Medication) -> str:
    times = json.loads(med.times or "[]")
    if med.schedule_type == "fixed_times":
        return " y ".join(times) if times else "horario fijo"
    if med.schedule_type == "every_x_hours":
        return f"cada {med.interval_hours} horas"
    if med.schedule_type == "weekly":
        wd = _WEEKDAYS[med.weekday] if med.weekday is not None and 0 <= med.weekday < 7 else "semanal"
        return f"{wd} {times[0] if times else ''}".strip()
    return f"una vez al día {times[0] if times else ''}".strip()


@router.get("/summary", response_model=ReportSummary)
def report_summary(
    days: int = 30,
    local_date: str | None = None,
    local_hour: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportSummary:
    days = max(1, min(days, 365))
    today = parse_local_date(local_date) or datetime.now(timezone.utc).date()
    hour = 12 if local_hour is None else max(0, min(int(local_hour), 23))
    since = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc) - timedelta(days=days)

    meds = (
        db.query(Medication)
        .filter(Medication.user_id == user.id, Medication.archived.is_(False))
        .order_by(Medication.created_at.asc())
        .all()
    )
    report_meds = [
        ReportMedication(
            name=m.name + (f" ({m.brand})" if m.brand else ""),
            dose=m.dose,
            schedule=_schedule_text(m),
            is_injection=m.is_injection,
            course_type=m.course_type,
        )
        for m in meds
    ]

    events = (
        db.query(DoseEvent)
        .join(Medication, Medication.id == DoseEvent.medication_id)
        .filter(Medication.user_id == user.id, DoseEvent.scheduled_for >= since)
        .all()
    )

    types = {t.key: t for t in db.query(MetricType).filter(MetricType.user_id == user.id).all()}
    entries = (
        db.query(MetricEntry)
        .filter(MetricEntry.user_id == user.id, MetricEntry.measured_at >= since)
        .order_by(MetricEntry.measured_at.asc())
        .all()
    )
    bp_entries = [e for e in entries if e.metric_key == "blood_pressure"]
    stats = diary_stats(
        user=user,
        meds=meds,
        events=events,
        bp_entries=bp_entries,
        period_days=days,
        today=today,
        local_hour=hour,
    )
    adherence = AdherenceSummary(
        taken=stats["taken"],
        missed=stats["missed"],
        skipped=stats["skipped"],
        unrecorded=stats["unrecorded"],
        total_events=stats["recorded"],
        expected=stats["expected"],
        percent=stats["percent"],
        coverage_percent=stats["coverage_percent"],
    )
    readiness = DiaryReadiness(
        status=stats["readiness"],
        blood_pressure=BpLoggingSummary(
            expected_slots=stats["bp_expected"],
            filled_slots=stats["bp_filled"],
            complete_days=stats["bp_complete_days"],
            coverage_percent=stats["bp_coverage_percent"],
        ),
    )
    by_key: dict[str, list[MetricEntry]] = {}
    for e in entries:
        by_key.setdefault(e.metric_key, []).append(e)

    summaries: list[MetricSummary] = []
    for key, items in by_key.items():
        values = [i.value for i in items]
        secondary = [i.value_secondary for i in items if i.value_secondary is not None]
        latest = items[-1]
        mt = types.get(key)
        summaries.append(MetricSummary(
            metric_key=key,
            label=mt.label if mt else key,
            unit=mt.unit if mt else "",
            count=len(items),
            avg=round(sum(values) / len(values), 1) if values else None,
            avg_secondary=round(sum(secondary) / len(secondary), 1) if secondary else None,
            min=min(values) if values else None,
            max=max(values) if values else None,
            latest=latest.value,
            latest_secondary=latest.value_secondary,
            latest_at=latest.measured_at,
        ))

    studies = db.query(Study).filter(Study.user_id == user.id).order_by(Study.id.desc()).all()

    upcoming = (
        db.query(Appointment)
        .filter(Appointment.user_id == user.id, Appointment.scheduled_at >= datetime.now(timezone.utc) - timedelta(days=1))
        .order_by(Appointment.scheduled_at.asc())
        .limit(10)
        .all()
    )

    return ReportSummary(
        patient_name=user.full_name or user.email,
        generated_at=datetime.now(timezone.utc),
        period_days=days,
        patient=ReportPatientInfo(
            birth_date=user.birth_date,
            sex=user.sex or "",
            height_cm=user.height_cm,
            weight_kg=user.weight_kg,
            conditions=_conditions_list(user.conditions),
            allergies=user.allergies or "",
            cardiologist_name=user.cardiologist_name or "",
            smoking_status=user.smoking_status or "",
        ),
        medications=report_meds,
        metrics=summaries,
        adherence=adherence,
        readiness=readiness,
        studies=[StudyOut.model_validate(s) for s in studies],
        appointments=[AppointmentOut.model_validate(a) for a in upcoming],
        disclaimer=DISCLAIMER,
    )
