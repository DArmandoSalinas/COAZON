"""Appointments and emergency contacts."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models import Appointment, EmergencyContact, User
from schemas import (
    AppointmentIn,
    AppointmentOut,
    EmergencyContactIn,
    EmergencyContactOut,
)
from consent import require_processing
from security import get_current_user

router = APIRouter(tags=["appointments"], dependencies=[Depends(require_processing)])


# --- Appointments ------------------------------------------------------------

@router.get("/appointments", response_model=list[AppointmentOut])
def list_appointments(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Appointment]:
    return db.query(Appointment).filter(Appointment.user_id == user.id).order_by(Appointment.scheduled_at.asc()).all()


@router.post("/appointments", response_model=AppointmentOut, status_code=status.HTTP_201_CREATED)
def create_appointment(body: AppointmentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Appointment:
    appt = Appointment(user_id=user.id, title=body.title, location=body.location, scheduled_at=body.scheduled_at, note=body.note)
    db.add(appt)
    db.commit()
    db.refresh(appt)
    return appt


@router.put("/appointments/{appt_id}", response_model=AppointmentOut)
def update_appointment(
    appt_id: int,
    body: AppointmentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Appointment:
    appt = db.get(Appointment, appt_id)
    if not appt or appt.user_id != user.id:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    appt.title = body.title
    appt.location = body.location
    appt.scheduled_at = body.scheduled_at
    appt.note = body.note
    db.commit()
    db.refresh(appt)
    return appt


@router.delete("/appointments/{appt_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_appointment(appt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    appt = db.get(Appointment, appt_id)
    if not appt or appt.user_id != user.id:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    db.delete(appt)
    db.commit()


# --- Emergency contacts ------------------------------------------------------

@router.get("/contacts", response_model=list[EmergencyContactOut])
def list_contacts(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[EmergencyContact]:
    return db.query(EmergencyContact).filter(EmergencyContact.user_id == user.id).order_by(EmergencyContact.id.asc()).all()


@router.post("/contacts", response_model=EmergencyContactOut, status_code=status.HTTP_201_CREATED)
def create_contact(body: EmergencyContactIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> EmergencyContact:
    contact = EmergencyContact(user_id=user.id, name=body.name, phone=body.phone, relationship_label=body.relationship_label)
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(contact_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    contact = db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != user.id:
        raise HTTPException(status_code=404, detail="Contact not found.")
    db.delete(contact)
    db.commit()
