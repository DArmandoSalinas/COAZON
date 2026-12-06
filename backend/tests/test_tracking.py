"""1.1 additions: dose notes, per-medication dose counts, richer label extraction.

All additive: old endpoints and the 1.0 response fields are unchanged.
"""

import base64
import json
from datetime import datetime, timezone

import ai_service
from database import SessionLocal
from models import Medication, User


def _backdate(when: datetime) -> None:
    db = SessionLocal()
    try:
        for row in db.query(User).all():
            row.created_at = when
        for row in db.query(Medication).all():
            row.created_at = when
        db.commit()
    finally:
        db.close()


def _med(client, name="Losartán", times=("08:00", "20:00")):
    r = client.post("/medications", json={
        "name": name, "dose": "50 mg", "form": "tablet",
        "schedule_type": "fixed_times", "times": list(times), "course_type": "continuous",
    })
    assert r.status_code == 201, r.text
    return r.json()


def _jpeg() -> str:
    from tests.test_image_meta import _jpeg_with_exif

    return base64.b64encode(_jpeg_with_exif()).decode()


# --- dose notes ---------------------------------------------------------------

def test_dose_note_roundtrip_and_validation(auth_client):
    med = _med(auth_client)
    ok = auth_client.post("/tracking/dose-notes", json={
        "medication_id": med["id"], "scheduled_for": "2026-12-05T08:00:00",
        "tags": ["dizziness", "dizziness", "headache"], "note": "  después del desayuno ",
    })
    assert ok.status_code == 201, ok.text
    body = ok.json()
    assert body["tags"] == ["dizziness", "headache"]
    assert body["note"] == "después del desayuno"

    assert auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"]}).status_code == 422
    assert auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"], "tags": ["diagnosis"]}).status_code == 422
    assert auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"], "note": "x" * 501}).status_code == 422
    assert auth_client.post("/tracking/dose-notes", json={"medication_id": 9999, "tags": ["cough"]}).status_code == 404

    listed = auth_client.get("/tracking/dose-notes").json()
    assert [n["id"] for n in listed] == [body["id"]]
    assert auth_client.delete(f"/tracking/dose-notes/{body['id']}").status_code == 204
    assert auth_client.get("/tracking/dose-notes").json() == []


def test_dose_notes_are_private_to_the_owner(client, auth_client):
    from tests.helpers import register_payload

    med = _med(auth_client)
    note = auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"], "tags": ["cough"]}).json()
    other = client.post("/auth/register", json=register_payload("otra@coazon.app", "corazon123")).json()["access_token"]
    h = {"Authorization": f"Bearer {other}"}
    assert client.get("/tracking/dose-notes", headers=h).json() == []
    assert client.delete(f"/tracking/dose-notes/{note['id']}", headers=h).status_code == 404
    assert client.post("/tracking/dose-notes", headers=h, json={"medication_id": med["id"], "tags": ["cough"]}).status_code == 404


def test_dose_notes_follow_the_medication_and_the_export(auth_client):
    med = _med(auth_client)
    auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"], "tags": ["nausea"], "note": "leve"})
    export = auth_client.get("/auth/export").json()
    assert export["dose_notes"][0]["note"] == "leve"
    assert auth_client.delete(f"/medications/{med['id']}").status_code == 204
    assert auth_client.get("/tracking/dose-notes").json() == []


def test_dose_notes_in_report_but_never_sent_to_ai(auth_client, monkeypatch):
    med = _med(auth_client)
    auth_client.post("/tracking/dose-notes", json={"medication_id": med["id"], "tags": ["swelling"], "note": "tobillos por la tarde"})
    report = auth_client.get("/report/summary?days=30").json()
    assert report["dose_notes"][0]["medication"] == "Losartán"
    assert report["dose_notes"][0]["tags"] == ["swelling"]

    sent = {}
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    monkeypatch.setattr(ai_service, "summarize_report", lambda payload: sent.setdefault("p", payload) and "Resumen.")
    auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    assert auth_client.post("/ai/summary?days=30").status_code == 200
    assert "tobillos" not in sent["p"] and "dose_notes" not in sent["p"]


# --- per-medication counts -------------------------------------------------------

def test_per_medication_adherence_counts_only_what_was_marked(auth_client):
    a = _med(auth_client, "Losartán", ("08:00", "20:00"))
    b = _med(auth_client, "Metformina", ("09:00",))
    for day in ("2026-12-01", "2026-12-02", "2026-12-03"):
        auth_client.post("/medications/dose-events", json={"medication_id": a["id"], "scheduled_for": f"{day}T08:00:00", "status": "taken"})
    auth_client.post("/medications/dose-events", json={"medication_id": a["id"], "scheduled_for": "2026-12-01T20:00:00", "status": "missed"})
    auth_client.post("/medications/dose-events", json={"medication_id": b["id"], "scheduled_for": "2026-12-02T09:00:00", "status": "skipped"})
    # an event at a time the schedule never had does not count
    auth_client.post("/medications/dose-events", json={"medication_id": b["id"], "scheduled_for": "2026-12-02T13:00:00", "status": "taken"})
    _backdate(datetime(2026, 12, 1, tzinfo=timezone.utc))

    rows = auth_client.get("/tracking/adherence?days=30&local_date=2026-12-03&local_hour=23").json()
    by = {r["name"]: r for r in rows}
    assert by["Losartán"] == {**by["Losartán"], "expected": 6, "taken": 3, "missed": 1, "skipped": 0, "unrecorded": 2, "percent": 50}
    assert by["Metformina"]["expected"] == 3 and by["Metformina"]["taken"] == 0 and by["Metformina"]["skipped"] == 1
    assert by["Metformina"]["percent"] == 0

    # later today doses are not expected yet
    early = {r["name"]: r for r in auth_client.get("/tracking/adherence?days=30&local_date=2026-12-03&local_hour=8").json()}
    assert early["Losartán"]["expected"] == 5

    report = auth_client.get("/report/summary?days=30&local_date=2026-12-03&local_hour=23").json()
    assert {r["name"]: r["percent"] for r in report["medication_adherence"]} == {"Losartán": 50, "Metformina": 0}
    # the 1.0 fields are still there, unchanged in shape
    assert {"taken", "expected", "percent", "coverage_percent"} <= set(report["adherence"])


def test_adherence_without_expected_doses_has_no_percent(auth_client):
    _med(auth_client)
    rows = auth_client.get("/tracking/adherence?days=1&local_date=2000-01-01&local_hour=0").json()
    assert rows[0]["percent"] is None


# --- label extraction -----------------------------------------------------------------

def test_parse_prescription_returns_new_label_fields_and_keeps_old_ones(auth_client, monkeypatch):
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    monkeypatch.setattr(ai_service, "parse_prescription", lambda b64: [{
        "name": "Cozaar", "brand": "Cozaar", "dose": "1 tableta", "active_ingredient": "losartán potásico",
        "strength": "50 mg", "presentation": "caja con 30 tabletas", "source_kind": "package",
        "quantity": 30, "times": [], "unknown_field": "dropped",
    }])
    auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    res = auth_client.post("/ai/parse-prescription", json={"image_base64": _jpeg()})
    assert res.status_code == 200, res.text
    med = res.json()["medications"][0]
    assert med["name"] == "Cozaar" and med["dose"] == "1 tableta" and med["quantity"] == 30
    assert med["active_ingredient"] == "losartán potásico" and med["strength"] == "50 mg"
    assert med["source_kind"] == "package" and "unknown_field" not in med
    # extraction never saves anything by itself
    assert auth_client.get("/medications").json() == []


def test_extraction_prompt_asks_for_label_fields_and_no_personal_data():
    text = ai_service._OCR_INSTRUCTIONS
    for key in ("active_ingredient", "strength", "presentation", "source_kind"):
        assert key in text
    assert "datos personales" in text
    assert "No traduzcas" in text


def test_blank_enum_fields_from_the_model_get_safe_defaults():
    from schemas import ParsedMedication

    m = ParsedMedication(**{"name": "Losartán", "schedule_type": "", "course_type": "", "form": None, "times": None, "brand": None})
    assert (m.schedule_type, m.course_type, m.form, m.times, m.brand) == ("daily", "continuous", "tablet", [], "")


def test_parsed_medication_times_words_become_clock_times():
    from schemas import ParsedMedication

    m = ParsedMedication(name="Metformina", times=["desayuno", "cena", "08:00", "8 pm", "cuando duela"])
    assert m.times == ["08:00", "20:00"]
    m2 = ParsedMedication(name="X", times=["7:30 a.m.", "12 am", "25:00", "21:00"])
    assert m2.times == ["07:30", "00:00", "21:00"]
