"""Pydantic request/response schemas."""

from __future__ import annotations

import re

from datetime import date, datetime, timezone
from typing import Annotated, Literal, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

def _assume_utc(v: Optional[datetime]) -> Optional[datetime]:
    """Stored timestamps are UTC. SQLite drops tzinfo on read, so tag naive
    values as UTC before they are serialized; the client then shows them in
    the user's own time zone. Postgres timestamptz values pass through."""
    if v is not None and v.tzinfo is None:
        return v.replace(tzinfo=timezone.utc)
    return v


UTCDateTime = Annotated[datetime, AfterValidator(_assume_utc)]


# Passwords seen most often in breach lists (8+ characters). Rejected at sign-up.
COMMON_PASSWORDS = frozenset({
    "12345678", "123456789", "1234567890", "12345678910", "87654321", "11111111",
    "00000000", "88888888", "password", "password1", "password123", "passw0rd",
    "qwertyui", "qwerty123", "qwertyuiop", "1q2w3e4r", "1qaz2wsx", "abcd1234",
    "abc12345", "iloveyou", "sunshine", "princess", "football", "baseball",
    "welcome1", "admin123", "letmein1", "trustno1", "superman", "asdfghjk",
    "contraseña", "contrasena", "contrasena1", "contraseña1", "teamo123",
    "mexico123", "12341234", "123123123",
})


# --- Auth --------------------------------------------------------------------

class ConsentChoice(BaseModel):
    doc_type: str = Field(min_length=1, max_length=40)
    doc_version: str = Field(min_length=1, max_length=32)
    accepted: bool


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    country: str = Field(min_length=2, max_length=2)
    locale: Literal["es", "en"] = "es"
    age_confirmed: bool
    consents: list[ConsentChoice] = Field(default_factory=list)
    app_version: str = Field(default="", max_length=32)
    platform: str = Field(default="", max_length=24)

    @field_validator("country")
    @classmethod
    def _country(cls, v: str) -> str:
        cc = v.strip().upper()
        if len(cc) != 2 or not cc.isalpha():
            raise ValueError("country must be an ISO-2 code")
        return cc

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        return check_new_password(v)


def check_new_password(v: str) -> str:
    """Rules for any new password (sign-up and change)."""
    if len(v.encode("utf-8")) > 72:
        raise ValueError("password_too_long")
    if v.strip().lower() in COMMON_PASSWORDS or len(set(v)) < 3:
        raise ValueError("password_too_common")
    return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    # Older app builds ignore these and sign in again when the access token ends.
    refresh_token: str = ""
    expires_in: int = 0


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=20, max_length=200)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _new_password(cls, v: str) -> str:
        return check_new_password(v)


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class ConsentActionIn(BaseModel):
    doc_type: str = Field(min_length=1, max_length=40)
    action: Literal["granted", "revoked"]
    password: str = Field(default="", max_length=128)
    app_version: str = Field(default="", max_length=32)
    platform: str = Field(default="", max_length=24)
    country: str | None = Field(default=None, max_length=2)
    # Re-consent asks for the same age confirmation as sign-up. None = older
    # app build that did not send it; False is rejected for required documents.
    age_confirmed: bool | None = None


class LimitIn(BaseModel):
    metric_key: str = Field(min_length=1, max_length=40)
    lower: Optional[float] = None
    upper: Optional[float] = None
    delta_max: Optional[float] = None
    window_days: Optional[int] = Field(default=None, ge=1, le=30)
    enabled: bool = True


class LimitsUpdate(BaseModel):
    limits: list[LimitIn]


class PrivacyRequestIn(BaseModel):
    request_type: Literal["access", "rectify", "delete", "object", "restrict", "appeal", "revoke"]
    message: str = Field(default="", max_length=2000)
    email: Optional[EmailStr] = None


class PreferencesIn(BaseModel):
    hide_med_names: Optional[bool] = None
    # App language, used for alarm text, reports and AI answers.
    language: Optional[Literal["es", "en"]] = None


class WaitlistIn(BaseModel):
    email: EmailStr
    country: str = Field(min_length=2, max_length=2)
    locale: Literal["es", "en"] = "es"
    notify_opt_in: bool


# --- Profile (the single patient) -------------------------------------------

TrackedMetric = Literal["blood_pressure", "glucose", "weight"]
TRACKABLE_METRICS: tuple[str, ...] = ("blood_pressure", "glucose", "weight")


class ProfileIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    birth_date: Optional[date] = None
    sex: str = Field(default="", max_length=16)
    language: Literal["es", "en"] = "es"
    height_cm: Optional[float] = Field(default=None, gt=50, lt=280)
    weight_kg: Optional[float] = Field(default=None, gt=20, lt=400)
    conditions: list[str] = Field(default_factory=list, max_length=20)
    allergies: str = Field(default="", max_length=1000)
    cardiologist_name: str = Field(default="", max_length=120)
    smoking_status: Literal["", "never", "former", "current"] = ""
    # None keeps what is stored (older app builds do not send these).
    tracked_metrics: Optional[list[TrackedMetric]] = Field(default=None, max_length=3)
    weight_unit: Optional[Literal["", "kg", "lb"]] = None

    @field_validator("tracked_metrics")
    @classmethod
    def _clean_tracked(cls, v: Optional[list[str]]) -> Optional[list[str]]:
        if v is None:
            return None
        out = [k for k in TRACKABLE_METRICS if k in v]
        return out or ["blood_pressure"]

    @field_validator("conditions")
    @classmethod
    def _clean_conditions(cls, v: list[str]) -> list[str]:
        out: list[str] = []
        for item in v:
            s = (item or "").strip()[:80]
            if s and s not in out:
                out.append(s)
        return out[:20]


class ProfileOut(BaseModel):
    id: int
    email: EmailStr
    full_name: str
    birth_date: Optional[date]
    sex: str
    language: str
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    conditions: list[str] = Field(default_factory=list)
    allergies: str = ""
    cardiologist_name: str = ""
    smoking_status: str = ""
    tracked_metrics: list[str] = Field(default_factory=lambda: ["blood_pressure"])
    weight_unit: str = ""

    model_config = ConfigDict(from_attributes=True)


# --- Medications -------------------------------------------------------------

ScheduleType = Literal["fixed_times", "every_x_hours", "daily", "weekly", "custom"]
MedForm = Literal["tablet", "capsule", "injection", "drops", "other"]
CourseType = Literal["continuous", "short"]


class MedicationIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    brand: str = Field(default="", max_length=160)
    form: MedForm = "tablet"
    dose: str = Field(default="", max_length=80)
    notes: str = Field(default="", max_length=2000)

    schedule_type: ScheduleType = "daily"
    times: list[str] = Field(default_factory=list)
    interval_hours: Optional[int] = Field(default=None, ge=1, le=24)
    weekday: Optional[int] = Field(default=None, ge=0, le=6)

    course_type: CourseType = "continuous"
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    quantity: Optional[int] = Field(default=None, ge=0)
    refill_threshold: Optional[int] = Field(default=None, ge=0)
    is_injection: bool = False

    @field_validator("times")
    @classmethod
    def _validate_times(cls, v: list[str]) -> list[str]:
        if len(v) > 12:
            raise ValueError("Too many times (max 12 per day).")
        for t in v:
            parts = t.split(":")
            if len(parts) != 2 or not (parts[0].isdigit() and parts[1].isdigit()):
                raise ValueError(f"Invalid time '{t}', expected HH:MM")
            h, m = int(parts[0]), int(parts[1])
            if not (0 <= h <= 23 and 0 <= m <= 59):
                raise ValueError(f"Invalid time '{t}'")
        return v

    @model_validator(mode="after")
    def _validate_schedule_consistency(self) -> "MedicationIn":
        if self.schedule_type == "every_x_hours" and not self.interval_hours:
            raise ValueError("schedule_type 'every_x_hours' requires interval_hours.")
        if self.schedule_type == "weekly" and self.weekday is None:
            raise ValueError("schedule_type 'weekly' requires weekday.")
        if self.schedule_type == "fixed_times" and not self.times:
            raise ValueError("schedule_type 'fixed_times' requires at least one time.")
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date.")
        return self


class DoseChangeOut(BaseModel):
    id: int
    effective_date: date
    new_dose: str
    note: str
    applied: bool

    model_config = ConfigDict(from_attributes=True)


class DoseChangeIn(BaseModel):
    effective_date: date
    new_dose: str = Field(min_length=1, max_length=80)
    note: str = Field(default="", max_length=500)


class MedicationOut(BaseModel):
    id: int
    name: str
    brand: str
    form: str
    dose: str
    notes: str
    schedule_type: str
    times: list[str]
    interval_hours: Optional[int]
    weekday: Optional[int]
    course_type: str
    start_date: Optional[date]
    end_date: Optional[date]
    quantity: Optional[int]
    refill_threshold: Optional[int]
    is_injection: bool
    archived: bool
    dose_changes: list[DoseChangeOut] = Field(default_factory=list)
    # Count of doses recorded as taken (all-time). With `quantity` this lets
    # the app estimate remaining supply for refill visibility — descriptive
    # arithmetic only, never advice.
    doses_taken: int = 0


class InjectionLogIn(BaseModel):
    site: Literal["abdomen", "thigh", "arm"]
    note: str = Field(default="", max_length=300)
    applied_at: Optional[datetime] = None


class InjectionLogOut(BaseModel):
    id: int
    applied_at: UTCDateTime
    site: str
    note: str

    model_config = ConfigDict(from_attributes=True)


class DoseEventIn(BaseModel):
    medication_id: int
    scheduled_for: datetime
    status: Literal["taken", "missed", "skipped"] = "taken"


DOSE_NOTE_TAGS = ("dizziness", "nausea", "headache", "fatigue", "cough", "swelling", "stomach", "sleep", "other")
DoseNoteTag = Literal["dizziness", "nausea", "headache", "fatigue", "cough", "swelling", "stomach", "sleep", "other"]


class DoseNoteIn(BaseModel):
    medication_id: int
    scheduled_for: Optional[datetime] = None
    noted_at: Optional[datetime] = None
    tags: list[DoseNoteTag] = Field(default_factory=list, max_length=len(DOSE_NOTE_TAGS))
    note: str = Field(default="", max_length=500)


class DoseNoteOut(BaseModel):
    id: int
    medication_id: int
    scheduled_for: Optional[UTCDateTime] = None
    noted_at: UTCDateTime
    tags: list[str]
    note: str


class MedicationAdherence(BaseModel):
    """Doses marked for one medication over the period. Counts only, no judgement."""

    medication_id: int
    name: str = ""
    expected: int = 0
    taken: int = 0
    missed: int = 0
    skipped: int = 0
    unrecorded: int = 0
    percent: Optional[int] = None


class DoseEventOut(BaseModel):
    id: int
    medication_id: int
    scheduled_for: UTCDateTime
    status: str
    acted_at: Optional[UTCDateTime]

    model_config = ConfigDict(from_attributes=True)


# --- Metrics -----------------------------------------------------------------

MetricKey = Literal["blood_pressure", "heart_rate", "weight", "glucose", "spo2", "custom"]


GLUCOSE_CONTEXTS: tuple[str, ...] = ("fasting", "before_meal", "after_meal", "bedtime", "random")

# Plausible entry ranges (what a home meter or scale can show), not targets.
METRIC_RANGES: dict[str, tuple[float, float]] = {
    "blood_pressure": (50, 300),   # systolic mmHg
    "heart_rate": (20, 300),       # bpm
    "glucose": (20, 600),          # mg/dL
    "weight": (20, 400),           # kg
}
DIASTOLIC_RANGE: tuple[float, float] = (20, 200)


class MetricEntryIn(BaseModel):
    metric_key: str = Field(max_length=32, pattern=r"^[a-z][a-z0-9_]{1,31}$")
    value: float = Field(gt=0, lt=2000)
    value_secondary: Optional[float] = Field(default=None, gt=0, lt=2000)
    heart_rate: Optional[int] = Field(default=None, ge=20, le=300)
    context: Literal["am", "pm", "", "fasting", "before_meal", "after_meal", "bedtime", "random"] = ""
    note: str = Field(default="", max_length=500)
    measured_at: Optional[datetime] = None

    @model_validator(mode="after")
    def _check_metric(self) -> "MetricEntryIn":
        rng = METRIC_RANGES.get(self.metric_key)
        if rng and not (rng[0] <= self.value <= rng[1]):
            raise ValueError(f"{self.metric_key} must be between {rng[0]:g} and {rng[1]:g}.")
        if self.metric_key == "blood_pressure" and self.value_secondary is not None:
            lo, hi = DIASTOLIC_RANGE
            if not (lo <= self.value_secondary <= hi):
                raise ValueError(f"diastolic must be between {lo:g} and {hi:g}.")
            if self.value_secondary >= self.value:
                raise ValueError("diastolic must be lower than systolic.")
        if self.context in GLUCOSE_CONTEXTS and self.metric_key != "glucose":
            raise ValueError("That context applies to glucose only.")
        return self


class MetricEntryOut(BaseModel):
    id: int
    metric_key: str
    value: float
    value_secondary: Optional[float]
    heart_rate: Optional[int]
    context: str
    note: str
    measured_at: UTCDateTime

    model_config = ConfigDict(from_attributes=True)


class TriggeredAlarm(BaseModel):
    message: str
    metric_key: str


class MetricEntryResult(BaseModel):
    """A created entry plus any deterministic red-flag alarms it triggered."""
    entry: MetricEntryOut
    alarms: list[TriggeredAlarm] = Field(default_factory=list)


class MetricTypeOut(BaseModel):
    id: int
    key: str
    label: str
    unit: str
    target_min: Optional[float]
    target_max: Optional[float]
    enabled: bool

    model_config = ConfigDict(from_attributes=True)


# --- Studies & appointments --------------------------------------------------

class StudyIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    status: Literal["requested", "scheduled", "done"] = "requested"
    requested_date: Optional[date] = None
    scheduled_date: Optional[date] = None
    result_note: str = Field(default="", max_length=2000)


class StudyOut(BaseModel):
    id: int
    name: str
    status: str
    requested_date: Optional[date]
    scheduled_date: Optional[date]
    result_note: str

    model_config = ConfigDict(from_attributes=True)


# --- Emergency contacts ------------------------------------------------------

class EmergencyContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=3, max_length=40)
    relationship_label: str = Field(default="", max_length=60)


class EmergencyContactOut(BaseModel):
    id: int
    name: str
    phone: str
    relationship_label: str

    model_config = ConfigDict(from_attributes=True)


# --- Appointments ------------------------------------------------------------

class AppointmentIn(BaseModel):
    title: str = Field(default="", max_length=160)
    location: str = Field(default="", max_length=200)
    scheduled_at: datetime
    note: str = Field(default="", max_length=1000)


class AppointmentOut(BaseModel):
    id: int
    title: str
    location: str
    scheduled_at: UTCDateTime
    note: str

    model_config = ConfigDict(from_attributes=True)


# --- Report ------------------------------------------------------------------

class MetricSummary(BaseModel):
    metric_key: str
    label: str
    unit: str
    count: int
    avg: Optional[float] = None
    avg_secondary: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None
    latest: Optional[float] = None
    latest_secondary: Optional[float] = None
    latest_at: Optional[UTCDateTime] = None


class ReportMedication(BaseModel):
    name: str
    dose: str
    schedule: str
    is_injection: bool
    course_type: str


class AdherenceSummary(BaseModel):
    taken: int
    missed: int = 0
    skipped: int = 0
    unrecorded: int = 0
    total_events: int
    expected: int = 0
    percent: Optional[int] = None
    coverage_percent: Optional[int] = None


class BpLoggingSummary(BaseModel):
    expected_slots: int
    filled_slots: int
    complete_days: int
    coverage_percent: Optional[int] = None


class DiaryReadiness(BaseModel):
    """Whether the diary is complete enough to describe as consistent.

    `ready` requires a week of history and ≥80% logging coverage.
    Never treat a handful of remembered taps as a full register.
    """
    status: Literal["insufficient", "partial", "ready"] = "insufficient"
    blood_pressure: BpLoggingSummary = Field(
        default_factory=lambda: BpLoggingSummary(
            expected_slots=0, filled_slots=0, complete_days=0
        )
    )


class ReportPatientInfo(BaseModel):
    """Patient-reported profile snapshot for the doctor PDF — not a diagnosis."""
    birth_date: Optional[date] = None
    sex: str = ""
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    conditions: list[str] = Field(default_factory=list)
    allergies: str = ""
    cardiologist_name: str = ""
    smoking_status: str = ""


class GlucoseContextSummary(BaseModel):
    context: str  # fasting|before_meal|after_meal|bedtime|random|"" (not stated)
    label: str
    count: int
    avg: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None


class WeightSummary(BaseModel):
    """Descriptive only: first and latest reading in the period, and BMI if height is known."""
    count: int
    first_kg: Optional[float] = None
    latest_kg: Optional[float] = None
    change_kg: Optional[float] = None
    bmi: Optional[float] = None
    height_cm: Optional[float] = None


class ReportSummary(BaseModel):
    patient_name: str
    generated_at: UTCDateTime
    period_days: int
    patient: ReportPatientInfo = Field(default_factory=ReportPatientInfo)
    medications: list[ReportMedication]
    metrics: list[MetricSummary]
    adherence: AdherenceSummary
    readiness: DiaryReadiness = Field(default_factory=DiaryReadiness)
    studies: list[StudyOut]
    appointments: list[AppointmentOut] = Field(default_factory=list)
    glucose_by_context: list[GlucoseContextSummary] = Field(default_factory=list)
    weight: Optional[WeightSummary] = None
    tracked_metrics: list[str] = Field(default_factory=lambda: ["blood_pressure"])
    # 1.1 additions (older apps ignore them)
    medication_adherence: list[MedicationAdherence] = Field(default_factory=list)
    dose_notes: list["ReportDoseNote"] = Field(default_factory=list)
    disclaimer: str


class ReportDoseNote(BaseModel):
    medication: str
    noted_at: UTCDateTime
    tags: list[str]
    note: str


ReportSummary.model_rebuild()


# --- AI (bounded; never diagnostic) -----------------------------------------

_MEAL_WORDS: tuple[tuple[str, str], ...] = (
    (r"desayuno|breakfast", "08:00"),
    (r"comida|almuerzo|lunch", "14:00"),
    (r"cena|dinner|supper", "20:00"),
    (r"acostarse|dormir|bedtime|noche|night", "21:00"),
    (r"ma[nñ]ana|morning|ayunas", "08:00"),
    (r"tarde|afternoon|evening", "18:00"),
)


def _word_to_time(raw: str) -> Optional[str]:
    """Vision output sometimes uses words ("desayuno") or 12-hour text for times; keep only HH:MM."""
    t = raw.strip().lower()
    m = re.match(r"^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$", t)
    if m and (m.group(2) or m.group(3)):
        h, mm = int(m.group(1)), int(m.group(2) or 0)
        ap = (m.group(3) or "").replace(".", "")
        if ap == "pm" and h < 12:
            h += 12
        if ap == "am" and h == 12:
            h = 0
        if h > 23 or mm > 59:
            return None
        return f"{h:02d}:{mm:02d}"
    for pattern, value in _MEAL_WORDS:
        if re.search(pattern, t):
            return value
    return None


class ParsedMedication(BaseModel):
    name: str = ""
    brand: str = ""
    dose: str = ""
    form: str = "tablet"
    schedule_type: str = "daily"
    times: list[str] = Field(default_factory=list)
    interval_hours: Optional[int] = None
    weekday: Optional[int] = None
    course_type: str = "continuous"
    quantity: Optional[int] = None
    notes: str = ""
    is_injection: bool = False
    # 1.1 additions (older apps ignore them): what the label says, split out.
    active_ingredient: str = ""
    strength: str = ""
    presentation: str = ""
    source_kind: str = ""  # prescription | package | ""

    @model_validator(mode="before")
    @classmethod
    def _defaults_for_blank_enums(cls, data):
        """The model sometimes returns "" or null for enum-like fields (e.g. a box with no schedule)."""
        if isinstance(data, dict):
            data = dict(data)
            for key, default in (("schedule_type", "daily"), ("course_type", "continuous"), ("form", "tablet")):
                if data.get(key) in ("", None):
                    data[key] = default
            for key in ("name", "brand", "dose", "notes", "active_ingredient", "strength", "presentation", "source_kind"):
                if data.get(key) is None:
                    data[key] = ""
            if not isinstance(data.get("times"), list):
                data["times"] = []
            out: list[str] = []
            for t in data["times"]:
                v = _word_to_time(str(t or ""))
                if v and v not in out:
                    out.append(v)
            data["times"] = out
        return data


class ParsePrescriptionRequest(BaseModel):
    # ~6 MB of base64 ≈ a 4.5 MB image — far above what the app sends after
    # client-side resize, but a hard cap against payload/cost abuse.
    image_base64: str = Field(
        min_length=32,
        max_length=6_000_000,
        description="Base64-encoded JPEG/PNG of the prescription",
    )


class ParsePrescriptionResponse(BaseModel):
    medications: list[ParsedMedication]
    ai_available: bool
    notice: str
    reason: str = ""


class NlLogRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    # Current form metric — helps bare numbers like "130" mean systolic BP.
    hint: Optional[str] = Field(default=None, max_length=32)


class NlLogResponse(BaseModel):
    metric_key: Optional[str] = None
    value: Optional[float] = None
    value_secondary: Optional[float] = None
    heart_rate: Optional[int] = None
    understood: bool = False
    ai_available: bool = True
    notice: str = ""
    reason: str = ""


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)


class AskResponse(BaseModel):
    answer: str
    ai_available: bool
    reason: str = ""


class SummaryResponse(BaseModel):
    summary: str
    ai_available: bool
    reason: str = ""
