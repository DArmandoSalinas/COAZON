"""Doctor-ready report — aggregates meds, adherence, metrics, and studies."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models import Appointment, DoseEvent, DoseNote, Medication, MetricEntry, MetricType, Study, User
from schemas import (
    AdherenceSummary,
    AppointmentOut,
    BpLoggingSummary,
    DiaryReadiness,
    GlucoseContextSummary,
    MedicationAdherence,
    ReportDoseNote,
    WeightSummary,
    MetricSummary,
    ReportMedication,
    ReportPatientInfo,
    ReportSummary,
    StudyOut,
)
from consent import require_processing
from schedule import client_tz, diary_stats, parse_local_date, per_medication_stats
from security import get_current_user
from routes.profile import tracked_metrics

router = APIRouter(prefix="/report", tags=["report"], dependencies=[Depends(require_processing)])

_WEEKDAYS = {
    "es": ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"],
    "en": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
}

DISCLAIMER = {
    "es": (
        "COAZON no diagnostica, no prescribe y no es un dispositivo médico. "
        "Esta información es un resumen de los datos que registraste. Consulta a tu médico."
    ),
    "en": (
        "COAZON does not diagnose, prescribe, or act as a medical device. "
        "This is a summary of the data you logged. Talk to your doctor."
    ),
}

# Seeded metric types are stored in Spanish. Known keys get a fixed English
# label; a metric the person created keeps the name they typed.
_METRIC_LABELS_EN = {
    "blood_pressure": "Blood pressure",
    "blood_pressure_diastolic": "Diastolic blood pressure",
    "heart_rate": "Heart rate",
    "weight": "Weight",
    "glucose": "Glucose",
    "temperature": "Temperature",
    "oxygen_saturation": "Oxygen saturation",
}
_UNIT_EN = {"lpm": "bpm"}


_GLUCOSE_CONTEXT_LABELS = {
    "es": {
        "fasting": "En ayunas", "before_meal": "Antes de comer", "after_meal": "Después de comer",
        "bedtime": "Al acostarse", "random": "Otro momento", "": "Sin momento indicado",
    },
    "en": {
        "fasting": "Fasting", "before_meal": "Before a meal", "after_meal": "After a meal",
        "bedtime": "At bedtime", "random": "Other time", "": "Time not stated",
    },
}
_GLUCOSE_ORDER = ["fasting", "before_meal", "after_meal", "bedtime", "random", ""]


def bmi(weight_kg: float | None, height_cm: float | None) -> float | None:
    """Body-mass index, one decimal. Descriptive; no category label."""
    if not weight_kg or not height_cm or height_cm <= 0:
        return None
    m = height_cm / 100.0
    return round(weight_kg / (m * m), 1)


def glucose_by_context(items: list[MetricEntry], lang: str) -> list[GlucoseContextSummary]:
    groups: dict[str, list[float]] = {}
    for e in items:
        ctx = e.context if e.context in _GLUCOSE_CONTEXT_LABELS["es"] else ""
        groups.setdefault(ctx, []).append(e.value)
    out: list[GlucoseContextSummary] = []
    for ctx in _GLUCOSE_ORDER:
        vals = groups.get(ctx)
        if not vals:
            continue
        out.append(GlucoseContextSummary(
            context=ctx,
            label=_GLUCOSE_CONTEXT_LABELS[lang][ctx],
            count=len(vals),
            avg=round(sum(vals) / len(vals), 1),
            min=min(vals),
            max=max(vals),
        ))
    return out


def weight_summary(items: list[MetricEntry], height_cm: float | None) -> WeightSummary | None:
    if not items:
        return None
    first, latest = items[0].value, items[-1].value
    return WeightSummary(
        count=len(items),
        first_kg=round(first, 1),
        latest_kg=round(latest, 1),
        change_kg=round(latest - first, 1),
        bmi=bmi(latest, height_cm),
        height_cm=height_cm,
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


def _weekday(weekday: int | None, lang: str) -> str | None:
    if weekday is None or not 0 <= weekday < 7:
        return None
    return _WEEKDAYS[lang][weekday]


def _schedule_text(med: Medication, lang: str = "es") -> str:
    times = json.loads(med.times or "[]")
    en = lang == "en"
    if med.schedule_type == "fixed_times":
        if not times:
            return "fixed times" if en else "horario fijo"
        if len(times) == 1:
            return times[0]
        joiner = " and " if en else " y "
        return ", ".join(times[:-1]) + joiner + times[-1]
    if med.schedule_type == "every_x_hours":
        return f"every {med.interval_hours} hours" if en else f"cada {med.interval_hours} horas"
    if med.schedule_type == "weekly":
        wd = _weekday(med.weekday, lang) or ("weekly" if en else "semanal")
        return f"{wd} {times[0] if times else ''}".strip()
    once = "once a day" if en else "una vez al día"
    return f"{once} {times[0] if times else ''}".strip()


def _metric_label(key: str, stored: str, lang: str) -> str:
    if lang == "en":
        return _METRIC_LABELS_EN.get(key, stored)
    return stored


def _unit(unit: str, lang: str) -> str:
    return _UNIT_EN.get(unit, unit) if lang == "en" else unit


@router.get("/summary", response_model=ReportSummary)
def report_summary(
    days: int = 30,
    local_date: str | None = None,
    local_hour: int | None = None,
    lang: str | None = Query(default=None, pattern="^(es|en)$"),
    tz: str | None = Query(default=None, max_length=64),
    tz_offset: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportSummary:
    days = max(1, min(days, 365))
    report_lang = lang or ("en" if (user.language or "").lower().startswith("en") else "es")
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
            schedule=_schedule_text(m, report_lang),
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
        tz=client_tz(tz, tz_offset),
    )
    per_med = [
        MedicationAdherence(**row)
        for row in per_medication_stats(
            user=user, meds=meds, events=events, period_days=days, today=today, local_hour=hour,
        )
    ]
    med_names = {m.id: m.name + (f" ({m.brand})" if m.brand else "") for m in meds}
    note_rows = (
        db.query(DoseNote)
        .filter(DoseNote.user_id == user.id, DoseNote.noted_at >= since)
        .order_by(DoseNote.noted_at.desc())
        .limit(60)
        .all()
    )
    dose_notes = []
    for n in note_rows:
        try:
            tags = [t for t in json.loads(n.tags or "[]") if isinstance(t, str)]
        except ValueError:
            tags = []
        dose_notes.append(ReportDoseNote(
            medication=med_names.get(n.medication_id, ""), noted_at=n.noted_at, tags=tags, note=n.note or "",
        ))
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
            label=_metric_label(key, mt.label if mt else key, report_lang),
            unit=_unit(mt.unit if mt else "", report_lang),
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
        glucose_by_context=glucose_by_context(by_key.get("glucose", []), report_lang),
        weight=weight_summary(by_key.get("weight", []), user.height_cm),
        tracked_metrics=tracked_metrics(user),
        medication_adherence=per_med,
        dose_notes=dose_notes,
        disclaimer=DISCLAIMER[report_lang],
    )
