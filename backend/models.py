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
    UniqueConstraint,
    event,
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
    # Explicit country from sign-up (ISO-2). Not inferred from IP.
    country: Mapped[str | None] = mapped_column(String(2), nullable=True)
    locale: Mapped[str] = mapped_column(String(8), default="es")
    disclaimer_acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Lock-screen privacy: omit medication names from notifications by default.
    hide_med_names: Mapped[bool] = mapped_column(Boolean, default=True)
    # Baseline body + patient-reported history (never a diagnosis — what the
    # patient already knows / was told by their doctor).
    height_cm: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    conditions: Mapped[str] = mapped_column(Text, default="[]")  # JSON string list
    allergies: Mapped[str] = mapped_column(Text, default="")
    cardiologist_name: Mapped[str] = mapped_column(String(120), default="")
    smoking_status: Mapped[str] = mapped_column(String(24), default="")  # never|former|current|""
    # What the person chose to track (JSON list of metric keys). Existing
    # accounts default to blood pressure only.
    tracked_metrics: Mapped[str | None] = mapped_column(Text, nullable=True, default='["blood_pressure"]', server_default='["blood_pressure"]')
    # Display unit for weight; values are always stored in kg. "" = by locale.
    weight_unit: Mapped[str | None] = mapped_column(String(4), nullable=True, default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    medications: Mapped[list["Medication"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    metric_entries: Mapped[list["MetricEntry"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    studies: Mapped[list["Study"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    appointments: Mapped[list["Appointment"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    emergency_contacts: Mapped[list["EmergencyContact"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    consents: Mapped[list["ConsentRecord"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    metric_limits: Mapped[list["MetricLimit"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    limit_confirmations: Mapped[list["LimitConfirmation"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    privacy_requests: Mapped[list["PrivacyRequest"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    sessions: Mapped[list["AuthSession"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    # Family / caregiver sharing. Rows on both sides go with the account.
    care_invites: Mapped[list["CareInvite"]] = relationship(cascade="all, delete-orphan", foreign_keys="CareInvite.owner_id")
    care_shares_owned: Mapped[list["CareShare"]] = relationship(cascade="all, delete-orphan", foreign_keys="CareShare.owner_id")
    care_shares_following: Mapped[list["CareShare"]] = relationship(cascade="all, delete-orphan", foreign_keys="CareShare.caregiver_id")
    care_audit_owned: Mapped[list["CareAuditLog"]] = relationship(cascade="all, delete-orphan", foreign_keys="CareAuditLog.owner_id")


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
    dose_notes: Mapped[list["DoseNote"]] = relationship(back_populates="medication", cascade="all, delete-orphan")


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


class DoseNote(Base):
    """Something the person noticed around a dose (e.g. dizziness), in their words.

    Tags are fixed keys so the doctor report can group them; the free text is
    optional. Never sent to the AI provider. Deleted with the medication/account.
    """

    __tablename__ = "dose_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    medication_id: Mapped[int] = mapped_column(ForeignKey("medications.id", ondelete="CASCADE"), index=True)
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    noted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)
    tags: Mapped[str] = mapped_column(Text, default="[]")  # JSON list of DOSE_NOTE_TAGS keys
    note: Mapped[str] = mapped_column(Text, default="")

    medication: Mapped["Medication"] = relationship(back_populates="dose_notes")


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


class MetricLimit(Base):
    """Optional upper/lower limit the user sets for one metric.

    Reference defaults are seeded and stay inactive for alarms until the user
    confirms them in ``limit_confirmations``.
    """

    __tablename__ = "metric_limits"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    metric_key: Mapped[str] = mapped_column(String(40))
    unit: Mapped[str] = mapped_column(String(24), default="")
    lower: Mapped[float | None] = mapped_column(Float, nullable=True)
    upper: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Optional change-over-window (used for weight). Not a clinical interpretation.
    delta_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    window_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    user: Mapped["User"] = relationship(back_populates="metric_limits")


class LimitConfirmation(Base):
    """Append-only record that the user reviewed their limits."""

    __tablename__ = "limit_confirmations"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    snapshot: Mapped[str] = mapped_column(Text, default="[]")

    user: Mapped["User"] = relationship(back_populates="limit_confirmations")


class ConsentRecord(Base):
    """Append-only consent grant or revocation. Updates are rejected."""

    __tablename__ = "consent_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    doc_type: Mapped[str] = mapped_column(String(40))
    doc_version: Mapped[str] = mapped_column(String(32))
    doc_sha256: Mapped[str] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(16))  # granted|revoked
    method: Mapped[str] = mapped_column(String(64), default="checkbox+password_auth")
    country: Mapped[str] = mapped_column(String(2), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    app_version: Mapped[str] = mapped_column(String(32), default="")
    platform: Mapped[str] = mapped_column(String(24), default="")
    locale: Mapped[str] = mapped_column(String(8), default="es")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    user: Mapped["User"] = relationship(back_populates="consents")


class PrivacyRequest(Base):
    """Rights request logged from the app (access, delete, appeal, ...)."""

    __tablename__ = "privacy_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255), default="")
    request_type: Mapped[str] = mapped_column(String(24))
    message: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(24), default="received")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    user: Mapped["User"] = relationship(back_populates="privacy_requests")


class AuthSession(Base):
    """One signed-in device. Access tokens carry its id; revoking it ends them.

    Only a SHA-256 of the refresh token is stored. ``prev_refresh_hash`` keeps
    the previous one so a replayed (stolen) refresh token revokes the session.
    """

    __tablename__ = "auth_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    prev_refresh_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    rotated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoke_reason: Mapped[str] = mapped_column(String(24), default="")

    user: Mapped["User"] = relationship(back_populates="sessions")


class RateLimitHit(Base):
    """One counted request or failed attempt. Keys are SHA-256 hashes (no raw email or IP stored)."""

    __tablename__ = "rate_limit_hits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bucket: Mapped[str] = mapped_column(String(64), index=True)
    at: Mapped[float] = mapped_column(Float, index=True)  # epoch seconds


class LoginGuard(Base):
    """Failed sign-ins for one account from one IP, with its backoff."""

    __tablename__ = "login_guards"
    __table_args__ = (UniqueConstraint("scope", "subject_hash", "ip_hash", name="uq_login_guard"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    scope: Mapped[str] = mapped_column(String(32))
    subject_hash: Mapped[str] = mapped_column(String(64))
    ip_hash: Mapped[str] = mapped_column(String(64))
    failures: Mapped[int] = mapped_column(Integer, default=0)
    window_started_at: Mapped[float] = mapped_column(Float, default=0.0)
    blocked_until: Mapped[float] = mapped_column(Float, default=0.0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class DeletionReceipt(Base):
    """Non-health proof that an account was deleted. No email, no health values."""

    __tablename__ = "deletion_receipts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id_hash: Mapped[str] = mapped_column(String(64), index=True)
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class RegionWaitlist(Base):
    """Opt-in email for a country that is not open yet. Not health data."""

    __tablename__ = "region_waitlist"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), index=True)
    country: Mapped[str] = mapped_column(String(2))
    locale: Mapped[str] = mapped_column(String(8), default="es")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


@event.listens_for(ConsentRecord, "before_update")
def _consent_records_are_append_only(mapper, connection, target) -> None:  # noqa: ARG001
    raise ValueError("consent_records are append-only")


class CareInvite(Base):
    """One-time, expiring invitation to follow someone's diary (read-only).

    Only a SHA-256 of the code is stored; the code itself is shown once.
    """

    __tablename__ = "care_invites"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    scopes: Mapped[str] = mapped_column(Text, default="[]")  # JSON list: adherence|readings|alerts
    consent_version: Mapped[str] = mapped_column(String(32), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CareShare(Base):
    """An active (or ended) read-only share from owner to caregiver."""

    __tablename__ = "care_shares"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    caregiver_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    scopes: Mapped[str] = mapped_column(Text, default="[]")
    consent_version: Mapped[str] = mapped_column(String(32), default="")
    # Caregiver's own choice; only effective for scopes the owner granted.
    notify_missed: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_alerts: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    # Nothing is visible to the caregiver until the owner approves who accepted.
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_by: Mapped[str] = mapped_column(String(12), default="")  # owner|caregiver


class CareAuditLog(Base):
    """What happened to the owner's sharing, visible to the owner. No health values."""

    __tablename__ = "care_audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    share_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    actor: Mapped[str] = mapped_column(String(12), default="owner")  # owner|caregiver
    action: Mapped[str] = mapped_column(String(32))
    detail: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

