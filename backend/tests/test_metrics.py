import pytest


@pytest.fixture
def patient(auth_client):
    auth_client.post("/profile", json={"full_name": "Manuel", "language": "es"})
    return auth_client


def test_log_normal_bp_no_alarm(patient):
    res = patient.post("/metrics/entries", json={
        "metric_key": "blood_pressure", "value": 128, "value_secondary": 82, "heart_rate": 70, "context": "am",
    })
    assert res.status_code == 201
    assert res.json()["alarms"] == []


def _confirm(patient):
    res = patient.post("/metrics/limits/confirm")
    assert res.status_code == 200, res.text


def test_unconfirmed_limits_do_not_alarm(patient):
    res = patient.post("/metrics/entries", json={
        "metric_key": "blood_pressure", "value": 190, "value_secondary": 115,
    })
    assert res.status_code == 201
    assert res.json()["alarms"] == []


def test_high_bp_triggers_alarm(patient):
    _confirm(patient)
    res = patient.post("/metrics/entries", json={
        "metric_key": "blood_pressure", "value": 190, "value_secondary": 115,
    })
    assert res.status_code == 201
    alarms = res.json()["alarms"]
    assert len(alarms) >= 1
    blob = " ".join(a["message"].lower() for a in alarms)
    assert "configuraste" in blob
    assert "911" in blob
    assert "urgencias" not in blob
    for banned in ("peligro", "crisis", "hipertensión", "riesgo"):
        assert banned not in blob


def test_low_bp_triggers_alarm(patient):
    _confirm(patient)
    res = patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 85, "value_secondary": 55})
    assert len(res.json()["alarms"]) >= 1


def test_rapid_weight_gain_alarm(patient):
    _confirm(patient)
    patient.post("/metrics/entries", json={"metric_key": "weight", "value": 78.0})
    res = patient.post("/metrics/entries", json={"metric_key": "weight", "value": 80.5})
    assert any("peso" in a["message"].lower() for a in res.json()["alarms"])


def test_entries_listed_and_filtered(patient):
    patient.post("/metrics/entries", json={"metric_key": "weight", "value": 78.0})
    patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 120, "value_secondary": 80})
    weights = patient.get("/metrics/entries?metric_key=weight").json()
    assert len(weights) == 1
    assert weights[0]["metric_key"] == "weight"


def test_timestamps_are_serialized_as_utc(patient):
    """Even on SQLite (which drops tzinfo), timestamps leave the API tagged UTC
    so the app can show them in the user's own time zone."""
    patient.post("/metrics/entries", json={
        "metric_key": "heart_rate", "value": 70, "measured_at": "2026-12-04T20:15:00Z",
    })
    rows = patient.get("/metrics/entries").json()
    stamp = rows[0]["measured_at"]
    assert stamp.endswith("Z") or stamp.endswith("+00:00"), stamp
    assert stamp.startswith("2026-12-04T20:15:00")
    _confirm(patient)
    confirmed = patient.get("/metrics/limits").json()["confirmed_at"]
    assert confirmed.endswith("+00:00"), confirmed
    consents = patient.get("/consents").json()
    first = (consents.get("records") or consents.get("history") or [])
    for row in first:
        assert row["created_at"].endswith("+00:00"), row


def test_alarm_follows_app_language_preference(patient):
    _confirm(patient)
    assert patient.put("/auth/preferences", json={"language": "en"}).status_code == 200
    res = patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 190, "value_secondary": 115})
    blob = " ".join(a["message"] for a in res.json()["alarms"])
    assert "configuraste" not in blob.lower()
    assert "911" in blob
