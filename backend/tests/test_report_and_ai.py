from datetime import datetime, timezone

import pytest

from database import SessionLocal
from models import Medication, User


@pytest.fixture
def patient(auth_client):
    auth_client.post("/profile", json={"full_name": "Manuel Salinas", "language": "es"})
    return auth_client


def _backdate_account(when: datetime) -> None:
    db = SessionLocal()
    try:
        for row in db.query(User).all():
            row.created_at = when
        for row in db.query(Medication).all():
            row.created_at = when
        db.commit()
    finally:
        db.close()


def test_report_summary(patient):
    patient.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "form": "tablet",
        "schedule_type": "every_x_hours", "times": ["08:00"], "interval_hours": 12, "course_type": "continuous",
    })
    patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 128, "value_secondary": 82})
    patient.post("/metrics/entries", json={"metric_key": "weight", "value": 78.0})

    res = patient.get("/report/summary?days=30")
    assert res.status_code == 200
    data = res.json()
    assert data["patient_name"] == "Manuel Salinas"
    assert len(data["medications"]) == 1
    assert data["medications"][0]["schedule"] == "cada 12 horas"
    keys = {m["metric_key"] for m in data["metrics"]}
    assert {"blood_pressure", "weight"}.issubset(keys)
    assert "disclaimer" in data and data["disclaimer"]


def test_appointments_and_contacts(patient):
    a = patient.post("/appointments", json={"title": "Cardiología", "location": "Christus", "scheduled_at": "2026-09-01T10:00:00"})
    assert a.status_code == 201
    appt_id = a.json()["id"]
    assert len(patient.get("/appointments").json()) == 1

    upd = patient.put(
        f"/appointments/{appt_id}",
        json={"title": "Cardiología seguimiento", "location": "Christus Sur", "scheduled_at": "2026-09-15T11:00:00", "note": ""},
    )
    assert upd.status_code == 200
    assert upd.json()["title"] == "Cardiología seguimiento"
    assert upd.json()["location"] == "Christus Sur"

    assert patient.put("/appointments/99999", json={"title": "x", "location": "", "scheduled_at": "2026-09-01T10:00:00", "note": ""}).status_code == 404

    c = patient.post("/contacts", json={"name": "Diego", "phone": "8112345678", "relationship_label": "Hijo"})
    assert c.status_code == 201
    contacts = patient.get("/contacts").json()
    assert contacts[0]["name"] == "Diego"

    assert patient.delete(f"/contacts/{contacts[0]['id']}").status_code == 204
    assert patient.get("/contacts").json() == []

    assert patient.delete(f"/appointments/{appt_id}").status_code == 204
    assert patient.get("/appointments").json() == []


def test_studies_crud(patient):
    s = patient.post("/studies", json={"name": "Ecocardiograma", "status": "requested", "result_note": ""})
    assert s.status_code == 201
    sid = s.json()["id"]
    upd = patient.put(f"/studies/{sid}", json={"name": "Ecocardiograma", "status": "done", "result_note": "Normal"})
    assert upd.json()["status"] == "done"


def test_report_includes_adherence_breakdown_and_appointments(patient):
    med = patient.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "form": "tablet",
        "schedule_type": "daily", "times": ["08:00"], "course_type": "continuous",
    }).json()
    today = "2026-08-26"
    patient.post("/medications/dose-events", json={
        "medication_id": med["id"], "scheduled_for": f"{today}T08:00:00", "status": "taken",
    })
    patient.post("/appointments", json={"title": "Cardiología", "location": "", "scheduled_at": "2099-09-01T10:00:00"})
    _backdate_account(datetime(2026, 8, 26, tzinfo=timezone.utc))

    data = patient.get(f"/report/summary?days=1&local_date={today}&local_hour=10").json()
    assert data["adherence"]["taken"] == 1
    assert data["adherence"]["expected"] >= 1
    assert data["adherence"]["percent"] == 100
    assert data["readiness"]["status"] in ("insufficient", "partial", "ready")
    assert len(data["appointments"]) == 1


def test_sparse_logging_is_not_reported_as_complete(patient):
    """Two remembered 'taken' taps must not look like a consistent register."""
    med = patient.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "form": "tablet",
        "schedule_type": "daily", "times": ["08:00"], "course_type": "continuous",
    }).json()
    patient.post("/medications/dose-events", json={
        "medication_id": med["id"], "scheduled_for": "2026-08-10T08:00:00", "status": "taken",
    })
    patient.post("/medications/dose-events", json={
        "medication_id": med["id"], "scheduled_for": "2026-08-11T08:00:00", "status": "taken",
    })
    patient.post("/metrics/entries", json={
        "metric_key": "blood_pressure", "value": 128, "value_secondary": 82,
        "context": "am", "measured_at": "2026-08-10T08:00:00",
    })
    _backdate_account(datetime(2026, 7, 1, tzinfo=timezone.utc))

    data = patient.get("/report/summary?days=30&local_date=2026-08-26&local_hour=20").json()
    assert data["adherence"]["taken"] == 2
    assert data["adherence"]["expected"] >= 20
    assert data["adherence"]["unrecorded"] >= 18
    assert data["adherence"]["percent"] is not None and data["adherence"]["percent"] < 20
    assert data["readiness"]["status"] == "insufficient"
    bp = data["readiness"]["blood_pressure"]
    assert bp["expected_slots"] >= 40
    assert bp["filled_slots"] == 1
    assert bp["coverage_percent"] is not None and bp["coverage_percent"] < 15


def test_dose_event_idempotent_upsert(patient):
    med = patient.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "form": "tablet",
        "schedule_type": "daily", "times": ["08:00"], "course_type": "continuous",
    }).json()
    body = {"medication_id": med["id"], "scheduled_for": "2099-01-01T08:00:00", "status": "taken"}
    first = patient.post("/medications/dose-events", json=body)
    second = patient.post("/medications/dose-events", json={**body, "status": "skipped"})
    assert first.status_code == 201 and second.status_code == 201
    events = patient.get("/medications/dose-events").json()
    assert len(events) == 1
    assert events[0]["status"] == "skipped"


def test_dose_event_can_be_undone(patient):
    med = patient.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "form": "tablet",
        "schedule_type": "daily", "times": ["08:00"], "course_type": "continuous",
    }).json()
    scheduled = "2099-01-02T08:00:00"
    assert patient.post("/medications/dose-events", json={
        "medication_id": med["id"], "scheduled_for": scheduled, "status": "taken",
    }).status_code == 201
    deleted = patient.post("/medications/dose-events/undo", json={
        "medication_id": med["id"], "scheduled_for": scheduled, "status": "taken",
    })
    assert deleted.status_code == 204
    events = patient.get("/medications/dose-events").json()
    assert not any(e["medication_id"] == med["id"] and "2099-01-02" in e["scheduled_for"] for e in events)


def test_delete_missing_resources_return_404(patient):
    assert patient.delete("/metrics/entries/999").status_code == 404
    assert patient.delete("/studies/999").status_code == 404
    assert patient.delete("/appointments/999").status_code == 404
    assert patient.delete("/contacts/999").status_code == 404


def test_schedule_consistency_validation(patient):
    bad = patient.post("/medications", json={
        "name": "X", "schedule_type": "every_x_hours", "times": ["08:00"], "course_type": "continuous",
    })
    assert bad.status_code == 422

    bad2 = patient.post("/medications", json={
        "name": "X", "schedule_type": "weekly", "times": ["08:00"], "course_type": "continuous",
    })
    assert bad2.status_code == 422

    bad3 = patient.post("/medications", json={
        "name": "X", "schedule_type": "fixed_times", "times": [], "course_type": "continuous",
    })
    assert bad3.status_code == 422


def test_ai_endpoints_degrade_without_key(patient):
    # No OPENAI_API_KEY in the test env -> graceful fallback, never 500.
    assert patient.get("/ai/status").json()["ai_available"] is False

    ocr = patient.post("/ai/parse-prescription", json={"image_base64": "a" * 64})
    assert ocr.status_code == 200
    assert ocr.json()["ai_available"] is False
    assert ocr.json()["medications"] == []

    nl = patient.post("/ai/nl-log", json={"text": "pesé 78 kilos"})
    assert nl.status_code == 200 and nl.json()["ai_available"] is False

    summ = patient.post("/ai/summary?days=30")
    assert summ.status_code == 200 and summ.json()["ai_available"] is False

    ask = patient.post("/ai/ask", json={"question": "¿para qué sirve el bisoprolol?"})
    assert ask.status_code == 200 and ask.json()["ai_available"] is False


def _add_metric(auth_client, key, value):
    from datetime import datetime, timezone

    r = auth_client.post("/metrics/entries", json={
        "metric_key": key, "value": value, "measured_at": datetime.now(timezone.utc).isoformat(),
    })
    assert r.status_code in (200, 201), r.text


def test_report_metric_labels_follow_language(auth_client):
    _add_metric(auth_client, "heart_rate", 72)
    es = auth_client.get("/report/summary?days=30&lang=es").json()["metrics"]
    en = auth_client.get("/report/summary?days=30&lang=en").json()["metrics"]
    assert [(m["label"], m["unit"]) for m in es] == [("Frecuencia cardíaca", "lpm")]
    assert [(m["label"], m["unit"]) for m in en] == [("Heart rate", "bpm")]
    # Default: the account language saved from the app.
    auth_client.put("/auth/preferences", json={"language": "en"})
    auto = auth_client.get("/report/summary?days=30").json()
    assert auto["metrics"][0]["label"] == "Heart rate"
    assert auto["disclaimer"].startswith("COAZON does not diagnose")


def test_report_schedule_text_in_english(auth_client):
    r = auth_client.post("/medications", json={
        "name": "Concor", "dose": "1.25 mg", "schedule_type": "every_x_hours", "interval_hours": 12,
    })
    assert r.status_code in (200, 201), r.text
    en = auth_client.get("/report/summary?days=30&lang=en").json()["medications"]
    es = auth_client.get("/report/summary?days=30&lang=es").json()["medications"]
    assert en[0]["schedule"] == "every 12 hours"
    assert es[0]["schedule"] == "cada 12 horas"


def test_bp_diary_slots_use_the_phone_time_zone(patient):
    """The app sends measured_at in UTC. 8 p.m. in Monterrey is 02:00Z the next day
    and 7:30 a.m. is 13:30Z; with the phone's zone both fill the right slots."""
    for value, at in ((128, "2026-08-26T13:30:00Z"), (131, "2026-08-27T02:00:00Z")):
        patient.post("/metrics/entries", json={
            "metric_key": "blood_pressure", "value": value, "value_secondary": 82,
            "measured_at": at,
        })
    _backdate_account(datetime(2026, 8, 26, tzinfo=timezone.utc))

    q = "/report/summary?days=1&local_date=2026-08-26&local_hour=21"
    zoned = patient.get(q + "&tz=America/Monterrey").json()["readiness"]["blood_pressure"]
    assert (zoned["expected_slots"], zoned["filled_slots"]) == (2, 2)
    offset = patient.get(q + "&tz_offset=-360").json()["readiness"]["blood_pressure"]
    assert offset["filled_slots"] == 2
    # Old app builds send no zone: unchanged behaviour (UTC wall clock).
    legacy = patient.get(q).json()["readiness"]["blood_pressure"]
    assert legacy["filled_slots"] == 0
    bad = patient.get(q + "&tz=Not/AZone").json()["readiness"]["blood_pressure"]
    assert bad["filled_slots"] == 0
