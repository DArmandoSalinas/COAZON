"""Medication CRUD, dose events, injection logs, and dose changes."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from database import get_db
from models import DoseChange, DoseEvent, InjectionLog, Medication, User
from schemas import (
    DoseChangeIn,
    DoseChangeOut,
    DoseEventIn,
    DoseEventOut,
    InjectionLogIn,
    InjectionLogOut,
    MedicationIn,
    MedicationOut,
)
from consent import require_processing
from security import get_current_user

router = APIRouter(prefix="/medications", tags=["medications"], dependencies=[Depends(require_processing)])


def _to_out(med: Medication, doses_taken: int = 0) -> MedicationOut:
    return MedicationOut(
        id=med.id,
        name=med.name,
        brand=med.brand,
        form=med.form,
        dose=med.dose,
        notes=med.notes,
        schedule_type=med.schedule_type,
        times=json.loads(med.times or "[]"),
        interval_hours=med.interval_hours,
        weekday=med.weekday,
        course_type=med.course_type,
        start_date=med.start_date,
        end_date=med.end_date,
        quantity=med.quantity,
        refill_threshold=med.refill_threshold,
        is_injection=med.is_injection,
        archived=med.archived,
        dose_changes=[DoseChangeOut.model_validate(dc) for dc in med.dose_changes],
        doses_taken=doses_taken,
    )


def _owned(med_id: int, user: User, db: Session) -> Medication:
    med = db.get(Medication, med_id)
    if not med or med.user_id != user.id:
        raise HTTPException(status_code=404, detail="Medication not found.")
    return med


@router.get("", response_model=list[MedicationOut])
def list_medications(
    include_archived: bool = False,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MedicationOut]:
    q = db.query(Medication).filter(Medication.user_id == user.id)
    if not include_archived:
        q = q.filter(Medication.archived.is_(False))
    meds = q.order_by(Medication.created_at.asc()).all()

    # Taken-dose counts in one grouped query (for refill estimates client-side).
    counts: dict[int, int] = dict(
        db.query(DoseEvent.medication_id, func.count(DoseEvent.id))
        .join(Medication, Medication.id == DoseEvent.medication_id)
        .filter(Medication.user_id == user.id, DoseEvent.status == "taken")
        .group_by(DoseEvent.medication_id)
        .all()
    )
    return [_to_out(m, counts.get(m.id, 0)) for m in meds]


@router.post("", response_model=MedicationOut, status_code=status.HTTP_201_CREATED)
def create_medication(
    body: MedicationIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MedicationOut:
    med = Medication(
        user_id=user.id,
        name=body.name,
        brand=body.brand,
        form=body.form,
        dose=body.dose,
        notes=body.notes,
        schedule_type=body.schedule_type,
        times=json.dumps(body.times),
        interval_hours=body.interval_hours,
        weekday=body.weekday,
        course_type=body.course_type,
        start_date=body.start_date,
        end_date=body.end_date,
        quantity=body.quantity,
        refill_threshold=body.refill_threshold,
        is_injection=body.is_injection or body.form == "injection",
    )
    db.add(med)
    db.commit()
    db.refresh(med)
    return _to_out(med)


@router.put("/{med_id}", response_model=MedicationOut)
def update_medication(
    med_id: int,
    body: MedicationIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MedicationOut:
    med = _owned(med_id, user, db)
    med.name = body.name
    med.brand = body.brand
    med.form = body.form
    med.dose = body.dose
    med.notes = body.notes
    med.schedule_type = body.schedule_type
    med.times = json.dumps(body.times)
    med.interval_hours = body.interval_hours
    med.weekday = body.weekday
    med.course_type = body.course_type
    med.start_date = body.start_date
    med.end_date = body.end_date
    med.quantity = body.quantity
    med.refill_threshold = body.refill_threshold
    med.is_injection = body.is_injection or body.form == "injection"
    db.commit()
    db.refresh(med)
    return _to_out(med)


@router.post("/{med_id}/archive", response_model=MedicationOut)
def archive_medication(
    med_id: int,
    archived: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MedicationOut:
    med = _owned(med_id, user, db)
    med.archived = archived
    db.commit()
    db.refresh(med)
    return _to_out(med)


@router.delete("/{med_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_medication(
    med_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    med = _owned(med_id, user, db)
    db.delete(med)
    db.commit()


# --- Dose events (adherence) -------------------------------------------------

@router.post("/dose-events", response_model=DoseEventOut, status_code=status.HTTP_201_CREATED)
def record_dose_event(
    body: DoseEventIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DoseEvent:
    """Record (or update) the outcome of a scheduled dose.

    Idempotent per (medication, scheduled_for): tapping "taken" twice or
    correcting a status updates the existing event instead of duplicating it,
    which keeps adherence percentages honest.
    """
    _owned(body.medication_id, user, db)
    event = (
        db.query(DoseEvent)
        .filter(
            DoseEvent.medication_id == body.medication_id,
            DoseEvent.scheduled_for == body.scheduled_for,
        )
        .first()
    )
    if event:
        event.status = body.status
        event.acted_at = datetime.now(timezone.utc)
    else:
        event = DoseEvent(
            medication_id=body.medication_id,
            scheduled_for=body.scheduled_for,
            status=body.status,
            acted_at=datetime.now(timezone.utc),
        )
        db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.get("/dose-events", response_model=list[DoseEventOut])
def list_dose_events(
    limit: int = 200,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DoseEvent]:
    return (
        db.query(DoseEvent)
        .join(Medication, Medication.id == DoseEvent.medication_id)
        .filter(Medication.user_id == user.id)
        .order_by(DoseEvent.scheduled_for.desc())
        .limit(min(limit, 500))
        .all()
    )


@router.post("/dose-events/undo", status_code=status.HTTP_204_NO_CONTENT)
def undo_dose_event(
    body: DoseEventIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Undo a recorded dose (e.g. accidental 'taken' tap)."""
    _owned(body.medication_id, user, db)
    event = (
        db.query(DoseEvent)
        .filter(
            DoseEvent.medication_id == body.medication_id,
            DoseEvent.scheduled_for == body.scheduled_for,
        )
        .first()
    )
    if event:
        db.delete(event)
        db.commit()


# --- Injection logs ----------------------------------------------------------

@router.post("/{med_id}/injections", response_model=InjectionLogOut, status_code=status.HTTP_201_CREATED)
def log_injection(
    med_id: int,
    body: InjectionLogIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InjectionLog:
    _owned(med_id, user, db)
    log = InjectionLog(
        medication_id=med_id,
        site=body.site,
        note=body.note,
        applied_at=body.applied_at or datetime.now(timezone.utc),
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


@router.get("/{med_id}/injections", response_model=list[InjectionLogOut])
def list_injections(
    med_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InjectionLog]:
    _owned(med_id, user, db)
    return (
        db.query(InjectionLog)
        .filter(InjectionLog.medication_id == med_id)
        .order_by(InjectionLog.applied_at.desc())
        .all()
    )


# --- Dose changes ------------------------------------------------------------

@router.post("/{med_id}/dose-changes", response_model=DoseChangeOut, status_code=status.HTTP_201_CREATED)
def add_dose_change(
    med_id: int,
    body: DoseChangeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DoseChange:
    _owned(med_id, user, db)
    dc = DoseChange(
        medication_id=med_id,
        effective_date=body.effective_date,
        new_dose=body.new_dose,
        note=body.note,
    )
    db.add(dc)
    db.commit()
    db.refresh(dc)
    return dc
