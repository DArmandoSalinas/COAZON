"""Expected-dose and diary-coverage helpers.

Adherence is `taken / expected`, never `taken / logged`. Logging only the
doses you remember must not look like a complete, consistent diary.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone, tzinfo
from typing import Iterable, Literal, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from models import Medication, MetricEntry, User

ReadinessStatus = Literal["insufficient", "partial", "ready"]

# Morning protocol: 05:00–11:59. Evening: 17:00–23:59.
# Midday without an explicit am/pm context does not fill either slot.
_AM_HOURS = range(5, 12)
_PM_HOUR_START = 17


def wall_date_time(dt: datetime) -> tuple[date, str]:
    """Calendar day + HH:MM as stored (client sends local wall clock)."""
    naive = dt.replace(tzinfo=None) if dt.tzinfo is not None else dt
    return naive.date(), f"{naive.hour:02d}:{naive.minute:02d}"


def wall_hour(dt: datetime) -> int:
    naive = dt.replace(tzinfo=None) if dt.tzinfo is not None else dt
    return naive.hour


def client_tz(tz_name: str | None, tz_offset_minutes: int | None) -> tzinfo | None:
    """The phone's zone for readings. IANA name first, then a fixed offset.

    Dose events are stored as wall clock, but ``measured_at`` is a real instant
    (the app sends UTC). Without the zone, an 8 p.m. reading in Mexico lands on
    the next UTC day and fills the wrong diary slot.
    """
    if tz_name:
        try:
            return ZoneInfo(tz_name.strip())
        except (ZoneInfoNotFoundError, ValueError):
            pass
    if tz_offset_minutes is not None and -14 * 60 <= tz_offset_minutes <= 14 * 60:
        return timezone(timedelta(minutes=tz_offset_minutes))
    return None


def reading_local(dt: datetime, tz: tzinfo | None) -> datetime:
    """A reading's local wall clock (naive). Naive input is taken as UTC."""
    if tz is None:
        return dt.replace(tzinfo=None) if dt.tzinfo is not None else dt
    aware = dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    return aware.astimezone(tz).replace(tzinfo=None)


def parse_local_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip()[:10])
    except ValueError:
        return None


def times_for_med_on_day(med: Medication, day: date) -> list[str]:
    """Mirror mobile `todaysSlots` so expected counts match the Today screen."""
    times: list[str] = []
    try:
        parsed = json.loads(med.times or "[]")
        if isinstance(parsed, list):
            times = [str(t) for t in parsed if isinstance(t, str) and ":" in str(t)]
    except Exception:  # noqa: BLE001
        times = []

    if med.schedule_type == "weekly":
        if med.weekday is None or day.weekday() != int(med.weekday):
            return []
        return [times[0] if times else "09:00"]

    if med.schedule_type == "every_x_hours" and med.interval_hours:
        base = times[0] if times else "08:00"
        try:
            h_s, m_s = base.split(":", 1)
            h, m = int(h_s), int(m_s)
        except (ValueError, TypeError):
            h, m = 8, 0
        interval = int(med.interval_hours)
        if interval <= 0:
            return [f"{h:02d}:{m:02d}"]
        out: list[str] = []
        hh = h
        while hh < 24:
            out.append(f"{hh:02d}:{m:02d}")
            hh += interval
        return out

    return times if times else ["08:00"]


def med_active_on(med: Medication, day: date) -> bool:
    start = med.start_date or (med.created_at.date() if med.created_at else None)
    if start and day < start:
        return False
    if med.end_date and day > med.end_date:
        return False
    return True


def expected_dose_keys(
    meds: Sequence[Medication],
    start: date,
    end: date,
    *,
    now_hm: str | None = None,
) -> set[tuple[int, date, str]]:
    """(medication_id, day, HH:MM) scheduled in [start, end], excluding future-today."""
    keys: set[tuple[int, date, str]] = set()
    day = start
    while day <= end:
        for med in meds:
            if not med_active_on(med, day):
                continue
            for hm in times_for_med_on_day(med, day):
                if day == end and now_hm and hm > now_hm:
                    continue
                keys.add((med.id, day, hm))
        day += timedelta(days=1)
    return keys


def reading_day_part(entry: MetricEntry, tz: tzinfo | None = None) -> Literal["am", "pm"] | None:
    ctx = (entry.context or "").strip().lower()
    if ctx == "am":
        return "am"
    if ctx == "pm":
        return "pm"
    hour = reading_local(entry.measured_at, tz).hour
    if hour in _AM_HOURS:
        return "am"
    if hour >= _PM_HOUR_START:
        return "pm"
    return None


def expected_bp_slots(
    start: date,
    end: date,
    *,
    local_hour: int,
) -> set[tuple[date, str]]:
    """AM+PM protocol slots. Today's evening is not expected before 17:00."""
    slots: set[tuple[date, str]] = set()
    day = start
    while day <= end:
        if day < end:
            slots.add((day, "am"))
            slots.add((day, "pm"))
        else:
            if local_hour >= 5:
                slots.add((day, "am"))
            if local_hour >= _PM_HOUR_START:
                slots.add((day, "pm"))
        day += timedelta(days=1)
    return slots


def _pct(num: int, den: int) -> int | None:
    if den <= 0:
        return None
    return int(round(100 * num / den))


def assess_readiness(
    *,
    elapsed_days: int,
    dose_expected: int,
    dose_recorded: int,
    bp_expected: int,
    bp_filled: int,
) -> ReadinessStatus:
    """Never call a thin diary 'ready' — that reads as 'they've been consistent'."""
    tracks: list[float] = []
    if dose_expected > 0:
        tracks.append(dose_recorded / dose_expected)
    if bp_expected > 0:
        tracks.append(bp_filled / bp_expected)
    if not tracks:
        return "insufficient"

    coverage = min(tracks)
    if elapsed_days < 7:
        return "partial" if coverage >= 0.8 else "insufficient"
    if coverage >= 0.8 and elapsed_days >= 7:
        return "ready"
    if coverage >= 0.4:
        return "partial"
    return "insufficient"


def diary_stats(
    *,
    user: User,
    meds: Sequence[Medication],
    events: Iterable,
    bp_entries: Sequence[MetricEntry],
    period_days: int,
    today: date,
    local_hour: int,
    tz: tzinfo | None = None,
) -> dict:
    created = user.created_at.date() if user.created_at else today
    start = max(today - timedelta(days=period_days - 1), created)
    if start > today:
        start = today

    now_hm = f"{max(0, min(local_hour, 23)):02d}:59"
    expected = expected_dose_keys(meds, start, today, now_hm=now_hm)

    taken = missed = skipped = 0
    matched: set[tuple[int, date, str]] = set()
    for ev in events:
        key = (ev.medication_id, *wall_date_time(ev.scheduled_for))
        if key not in expected:
            continue
        matched.add(key)
        if ev.status == "taken":
            taken += 1
        elif ev.status == "missed":
            missed += 1
        elif ev.status == "skipped":
            skipped += 1

    recorded = taken + missed + skipped
    unrecorded = max(0, len(expected) - len(matched))

    bp_expected = expected_bp_slots(start, today, local_hour=local_hour)
    filled: set[tuple[date, str]] = set()
    for entry in bp_entries:
        part = reading_day_part(entry, tz)
        if not part:
            continue
        day = reading_local(entry.measured_at, tz).date()
        slot = (day, part)
        if slot in bp_expected:
            filled.add(slot)

    complete_days = 0
    day = start
    while day <= today:
        if (day, "am") in filled and (day, "pm") in filled:
            complete_days += 1
        day += timedelta(days=1)

    elapsed_days = (today - created).days + 1
    status = assess_readiness(
        elapsed_days=elapsed_days,
        dose_expected=len(expected),
        dose_recorded=recorded,
        bp_expected=len(bp_expected),
        bp_filled=len(filled),
    )

    return {
        "expected": len(expected),
        "taken": taken,
        "missed": missed,
        "skipped": skipped,
        "recorded": recorded,
        "unrecorded": unrecorded,
        "percent": _pct(taken, len(expected)),
        "coverage_percent": _pct(recorded, len(expected)),
        "bp_expected": len(bp_expected),
        "bp_filled": len(filled),
        "bp_complete_days": complete_days,
        "bp_coverage_percent": _pct(len(filled), len(bp_expected)),
        "readiness": status,
        "elapsed_days": elapsed_days,
        "window_start": start.isoformat(),
    }


def per_medication_stats(
    *,
    user: User,
    meds: Sequence[Medication],
    events: Iterable,
    period_days: int,
    today: date,
    local_hour: int,
) -> list[dict]:
    """Expected vs. marked doses per medication, same rules as ``diary_stats``.

    Counts only what the person marked. ``percent`` is taken / expected and is
    None until at least one dose was expected.
    """
    created = user.created_at.date() if user.created_at else today
    start = max(today - timedelta(days=period_days - 1), created)
    if start > today:
        start = today
    now_hm = f"{max(0, min(local_hour, 23)):02d}:59"
    expected = expected_dose_keys(meds, start, today, now_hm=now_hm)
    by_med: dict[int, dict] = {
        m.id: {"medication_id": m.id, "name": m.name, "expected": 0, "taken": 0, "missed": 0, "skipped": 0}
        for m in meds
    }
    for med_id, _day, _hm in expected:
        if med_id in by_med:
            by_med[med_id]["expected"] += 1
    seen: set[tuple[int, date, str]] = set()
    for ev in events:
        key = (ev.medication_id, *wall_date_time(ev.scheduled_for))
        if key not in expected or key in seen or ev.medication_id not in by_med:
            continue
        seen.add(key)
        if ev.status in ("taken", "missed", "skipped"):
            by_med[ev.medication_id][ev.status] += 1
    out = []
    for m in meds:
        row = by_med[m.id]
        recorded = row["taken"] + row["missed"] + row["skipped"]
        row["unrecorded"] = max(0, row["expected"] - recorded)
        row["percent"] = _pct(row["taken"], row["expected"])
        out.append(row)
    return out
