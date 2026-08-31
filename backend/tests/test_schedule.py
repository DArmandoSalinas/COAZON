"""Unit tests for expected-slot / diary-readiness math."""

from __future__ import annotations

from datetime import date, datetime, timezone
from types import SimpleNamespace

from schedule import assess_readiness, diary_stats, expected_dose_keys, reading_day_part, times_for_med_on_day


def _med(**kwargs):
    defaults = dict(
        id=1,
        schedule_type="daily",
        times='["08:00"]',
        interval_hours=None,
        weekday=None,
        start_date=None,
        end_date=None,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        archived=False,
    )
    defaults.update(kwargs)
    return SimpleNamespace(**defaults)


def _user(created=date(2026, 1, 1)):
    return SimpleNamespace(created_at=datetime(created.year, created.month, created.day, tzinfo=timezone.utc))


def _event(med_id, when: datetime, status="taken"):
    return SimpleNamespace(medication_id=med_id, scheduled_for=when, status=status)


def _bp(day: date, hour: int, context: str = ""):
    return SimpleNamespace(
        metric_key="blood_pressure",
        context=context,
        measured_at=datetime(day.year, day.month, day.day, hour, 0, tzinfo=timezone.utc),
    )


def test_daily_expected_slots_exclude_future_today():
    med = _med()
    keys = expected_dose_keys([med], date(2026, 8, 1), date(2026, 8, 3), now_hm="10:00")
    # 1st, 2nd full; 3rd only 08:00 (before 10:00)
    assert len(keys) == 3
    assert (1, date(2026, 8, 3), "08:00") in keys


def test_sparse_taken_is_not_100_percent():
    med = _med()
    user = _user(date(2026, 7, 1))
    events = [_event(1, datetime(2026, 8, 20, 8, 0), "taken")]
    stats = diary_stats(
        user=user,
        meds=[med],
        events=events,
        bp_entries=[],
        period_days=30,
        today=date(2026, 8, 26),
        local_hour=20,
    )
    assert stats["expected"] >= 20
    assert stats["taken"] == 1
    assert stats["unrecorded"] == stats["expected"] - 1
    assert stats["percent"] is not None and stats["percent"] < 15
    assert stats["readiness"] == "insufficient"


def test_logged_taken_only_must_not_look_ready():
    """The old formula (taken/logged) would be 100% here."""
    med = _med()
    user = _user(date(2026, 7, 1))
    events = [
        _event(1, datetime(2026, 8, 10, 8, 0), "taken"),
        _event(1, datetime(2026, 8, 11, 8, 0), "taken"),
    ]
    stats = diary_stats(
        user=user,
        meds=[med],
        events=events,
        bp_entries=[],
        period_days=30,
        today=date(2026, 8, 26),
        local_hour=20,
    )
    assert stats["coverage_percent"] is not None and stats["coverage_percent"] < 20
    assert stats["readiness"] != "ready"


def test_full_week_of_logging_can_be_ready():
    med = _med()
    user = _user(date(2026, 8, 1))
    today = date(2026, 8, 14)
    events = [
        _event(1, datetime(2026, 8, d, 8, 0), "taken")
        for d in range(1, 15)
    ]
    bp = []
    for d in range(1, 15):
        bp.append(_bp(date(2026, 8, d), 8, "am"))
        bp.append(_bp(date(2026, 8, d), 20, "pm"))
    stats = diary_stats(
        user=user,
        meds=[med],
        events=events,
        bp_entries=bp,
        period_days=14,
        today=today,
        local_hour=21,
    )
    assert stats["coverage_percent"] == 100
    assert stats["bp_coverage_percent"] == 100
    assert stats["readiness"] == "ready"


def test_first_days_never_called_ready_even_if_complete():
    assert assess_readiness(
        elapsed_days=3, dose_expected=3, dose_recorded=3, bp_expected=4, bp_filled=4,
    ) == "partial"


def test_midday_reading_does_not_fill_protocol():
    entry = _bp(date(2026, 8, 26), 13, "")
    assert reading_day_part(entry) is None
    assert reading_day_part(_bp(date(2026, 8, 26), 8, "")) == "am"
    assert reading_day_part(_bp(date(2026, 8, 26), 20, "")) == "pm"
    assert reading_day_part(_bp(date(2026, 8, 26), 13, "pm")) == "pm"


def test_weekly_only_on_matching_weekday():
    # 2026-08-26 is Wednesday (weekday 2)
    med = _med(schedule_type="weekly", weekday=2, times='["10:00"]')
    wed = times_for_med_on_day(med, date(2026, 8, 26))
    thu = times_for_med_on_day(med, date(2026, 8, 27))
    assert wed == ["10:00"]
    assert thu == []


def test_start_date_excludes_earlier_days():
    med = _med(start_date=date(2026, 8, 20))
    keys = expected_dose_keys([med], date(2026, 8, 1), date(2026, 8, 26), now_hm="23:00")
    days = {d for _, d, _ in keys}
    assert min(days) == date(2026, 8, 20)
