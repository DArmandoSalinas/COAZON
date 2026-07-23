"""COAZON data model.

Designed to be fully generic: any medication, any schedule, and any measured
metric can be created, edited, or archived as the doctor changes the plan.
Nothing here is hardcoded to a specific prescription.
"""

from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    # Profile basics for the single patient (v1).
    full_name: Mapped[str] = mapped_column(String(120), default="")
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    sex: Mapped[str] = mapped_column(String(16), default="")
    language: Mapped[str] = mapped_column(String(8), default="es")
    # Baseline body + patient-reported history (never a diagnosis — what the
    # patient already knows / was told by their doctor).
    height_cm: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    conditions: Mapped[str] = mapped_column(Text, default="[]")  # JSON string list
    allergies: Mapped[str] = mapped_column(Text, default="")
    cardiologist_name: Mapped[str] = mapped_column(String(120), default="")
    smoking_status: Mapped[str] = mapped_column(String(24), default="")  # never|former|current|""
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    medications: Mapped[list["Medication"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    metric_entries: Mapped[list["MetricEntry"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    studies: Mapped[list["Study"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    appointments: Mapped[list["Appointment"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    emergency_contacts: Mapped[list["EmergencyContact"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Medication(Base):
    """A medication and its dosing schedule.

    `schedule_type` drives the reminder engine:
      fixed_times   -> `times` holds "HH:MM" entries (e.g. 08:00, 14:00)
      every_x_hours -> `interval_hours` (e.g. 12)
      daily         -> once a day at `times[0]`
      weekly        -> `weekday` (0=Mon..6=Sun) at `times[0]`
      custom        -> free-form, `notes` describes it
    """

    __tablename__ = "medications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)

    name: Mapped[str] = mapped_column(String(160))
    brand: Mapped[str] = mapped_column(String(160), default="")
    form: Mapped[str] = mapped_column(String(32), default="tablet")  # tablet|capsule|injection|drops|other
    dose: Mapped[str] = mapped_column(String(80), default="")        # free text e.g. "40 mg"
    notes: Mapped[str] = mapped_column(Text, default="")             # e.g. "with food"

    schedule_type: Mapped[str] = mapped_column(String(24), default="daily")
    times: Mapped[str] = mapped_column(Text, default="[]")           # JSON list of "HH:MM"
    interval_hours: Mapped[int | None] = mapped_column(Integer, nullable=True)
    weekday: Mapped[int | None] = mapped_column(Integer, nullable=True)

    course_type: Mapped[str] = mapped_column(String(16), default="continuous")  # continuous|short
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    refill_threshold: Mapped[int | None] = mapped_column(Integer, nullable=True)

    is_injection: Mapped[bool] = mapped_column(Boolean, default=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    user: Mapped["User"] = relationship(back_populates="medications")
    dose_changes: Mapped[list["DoseChange"]] = relationship(back_populates="medication", cascade="all, delete-orphan")
    dose_events: Mapped[list["DoseEvent"]] = relationship(back_populates="medication", cascade="all, delete-orphan")
    injection_logs: Mapped[list["InjectionLog"]] = relationship(back_populates="medication", cascade="all, delete-orphan")


class DoseChange(Base):
    """A scheduled future dose change (e.g. 2.5 mg for 4 weeks -> then 5 mg)."""

    __tablename__ = "dose_changes"

    id: Mapped[int] = mapped_column(primary_key=True)
    medication_id: Mapped[int] = mapped_column(ForeignKey("medications.id", ondelete="CASCADE"), index=True)
    effective_date: Mapped[date] = mapped_column(Date)
    new_dose: Mapped[str] = mapped_column(String(80))
    note: Mapped[str] = mapped_column(Text, default="")
    applied: Mapped[bool] = mapped_column(Boolean, default=False)

    medication: Mapped["Medication"] = relationship(back_populates="dose_changes")


class DoseEvent(Base):
    """A single scheduled intake and whether it was taken/missed/skipped."""

    __tablename__ = "dose_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    medication_id: Mapped[int] = mapped_column(ForeignKey("medications.id", ondelete="CASCADE"), index=True)
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    status: Mapped[str] = mapped_column(String(12), default="pending")  # pending|taken|missed|skipped
    acted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    medication: Mapped["Medication"] = relationship(back_populates="dose_events")


class InjectionLog(Base):
    """Injection-site rotation history for injectable meds."""

    __tablename__ = "injection_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    medication_id: Mapped[int] = mapped_column(ForeignKey("medications.id", ondelete="CASCADE"), index=True)
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    site: Mapped[str] = mapped_column(String(24))  # abdomen|thigh|arm
    note: Mapped[str] = mapped_column(Text, default="")

    medication: Mapped["Medication"] = relationship(back_populates="injection_logs")


class MetricType(Base):
    """A configurable metric the patient measures (BP, HR, weight, ...)."""

    __tablename__ = "metric_types"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(32))          # blood_pressure|heart_rate|weight|glucose|spo2|custom
    label: Mapped[str] = mapped_column(String(80))
    unit: Mapped[str] = mapped_column(String(24), default="")
    target_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    target_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class MetricEntry(Base):
    """A recorded measurement.

    Blood pressure uses `value` (systolic) + `value_secondary` (diastolic).
    Single-value metrics (weight, HR) use `value` only. `context` distinguishes
    the doctor's morning/evening protocol readings.
    """

    __tablename__ = "metric_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    metric_key: Mapped[str] = mapped_column(String(32), index=True)
    value: Mapped[float] = mapped_column(Float)
    value_secondary: Mapped[float | None] = mapped_column(Float, nullable=True)
    heart_rate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    context: Mapped[str] = mapped_column(String(16), default="")  # am|pm|""
    note: Mapped[str] = mapped_column(Text, default="")
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)

    user: Mapped["User"] = relationship(back_populates="metric_entries")


class AlarmRule(Base):
    """Deterministic red-flag threshold. Evaluated by rule logic, never AI."""

    __tablename__ = "alarm_rules"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    metric_key: Mapped[str] = mapped_column(String(32))
    comparator: Mapped[str] = mapped_column(String(4))  # gt|lt|gte|lte
    threshold: Mapped[float] = mapped_column(Float)
    message: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class Study(Base):
    """A requested clinical study (echocardiogram, labs, imaging, ...)."""

    __tablename__ = "studies"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    status: Mapped[str] = mapped_column(String(16), default="requested")  # requested|scheduled|done
    requested_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    scheduled_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    result_note: Mapped[str] = mapped_column(Text, default="")

    user: Mapped["User"] = relationship(back_populates="studies")


class Appointment(Base):
    __tablename__ = "appointments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160), default="")
    location: Mapped[str] = mapped_column(String(200), default="")
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str] = mapped_column(Text, default="")

    user: Mapped["User"] = relationship(back_populates="appointments")


class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(40))
    relationship_label: Mapped[str] = mapped_column(String(60), default="")

    user: Mapped["User"] = relationship(back_populates="emergency_contacts")
