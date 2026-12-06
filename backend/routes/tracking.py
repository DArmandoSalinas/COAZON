"""1.1 tracking additions: notes around a dose and per-medication dose counts.

Additive only: new paths, new table. Nothing here is sent to the AI provider,
and care-sharing views do not include dose notes.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from consent import require_processing
from database import get_db
from models import DoseEvent, DoseNote, Medication, User
from schedule import parse_local_date, per_medication_stats
from schemas import DoseNoteIn, DoseNoteOut, MedicationAdherence
from security import get_current_user

router = APIRouter(prefix="/tracking", tags=["tracking"], dependencies=[Depends(require_processing)])

MAX_NOTES_PER_DAY = 50


def note_out(n: DoseNote) -> DoseNoteOut:
    try:
        tags = [t for t in json.loads(n.tags or "[]") if isinstance(t, str)]
    except ValueError:
        tags = []
    return DoseNoteOut(
        id=n.id, medication_id=n.medication_id, scheduled_for=n.scheduled_for,
        noted_at=n.noted_at, tags=tags, note=n.note or "",
    )


@router.post("/dose-notes", response_model=DoseNoteOut, status_code=status.HTTP_201_CREATED)
def add_dose_note(
    body: DoseNoteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DoseNoteOut:
    med = db.get(Medication, body.medication_id)
    if not med or med.user_id != user.id:
        raise HTTPException(status_code=404, detail="Medication not found.")
    text = (body.note or "").strip()
    tags = list(dict.fromkeys(body.tags))
    if not tags and not text:
        raise HTTPException(status_code=422, detail="Elige una opción o escribe una nota.")
    since = datetime.now(timezone.utc) - timedelta(days=1)
    recent = db.query(DoseNote).filter(DoseNote.user_id == user.id, DoseNote.noted_at >= since).count()
    if recent >= MAX_NOTES_PER_DAY:
        raise HTTPException(status_code=429, detail="Demasiadas notas hoy.")
    row = DoseNote(
        user_id=user.id,
        medication_id=med.id,
        scheduled_for=body.scheduled_for,
        noted_at=body.noted_at or datetime.now(timezone.utc),
        tags=json.dumps(tags),
        note=text,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return note_out(row)


@router.get("/dose-notes", response_model=list[DoseNoteOut])
def list_dose_notes(
    days: int = 90,
    medication_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DoseNoteOut]:
    since = datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))
    q = db.query(DoseNote).filter(DoseNote.user_id == user.id, DoseNote.noted_at >= since)
    if medication_id is not None:
        q = q.filter(DoseNote.medication_id == medication_id)
    return [note_out(n) for n in q.order_by(DoseNote.noted_at.desc()).limit(300).all()]


@router.delete("/dose-notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dose_note(
    note_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    row = db.get(DoseNote, note_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Note not found.")
    db.delete(row)
    db.commit()


@router.get("/adherence", response_model=list[MedicationAdherence])
def medication_adherence(
    days: int = 30,
    local_date: str | None = None,
    local_hour: int | None = None,
    tz: str | None = Query(default=None, max_length=64),
    tz_offset: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MedicationAdherence]:
    days = max(1, min(days, 365))
    today = parse_local_date(local_date) or datetime.now(timezone.utc).date()
    hour = 12 if local_hour is None else max(0, min(int(local_hour), 23))
    meds = (
        db.query(Medication)
        .filter(Medication.user_id == user.id, Medication.archived.is_(False))
        .order_by(Medication.created_at.asc())
        .all()
    )
    since = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc) - timedelta(days=days + 1)
    events = (
        db.query(DoseEvent)
        .join(Medication, Medication.id == DoseEvent.medication_id)
        .filter(Medication.user_id == user.id, DoseEvent.scheduled_for >= since)
        .all()
    )
    rows = per_medication_stats(user=user, meds=meds, events=events, period_days=days, today=today, local_hour=hour)
    return [MedicationAdherence(**r) for r in rows]
