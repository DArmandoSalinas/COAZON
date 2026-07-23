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


def test_high_bp_triggers_alarm(patient):
    res = patient.post("/metrics/entries", json={
        "metric_key": "blood_pressure", "value": 190, "value_secondary": 115,
    })
    assert res.status_code == 201
    alarms = res.json()["alarms"]
    assert len(alarms) >= 1
    assert any("urgencias" in a["message"].lower() for a in alarms)


def test_low_bp_triggers_alarm(patient):
    res = patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 85, "value_secondary": 55})
    assert len(res.json()["alarms"]) >= 1


def test_rapid_weight_gain_alarm(patient):
    patient.post("/metrics/entries", json={"metric_key": "weight", "value": 78.0})
    res = patient.post("/metrics/entries", json={"metric_key": "weight", "value": 80.5})
    assert any("peso" in a["message"].lower() for a in res.json()["alarms"])


def test_entries_listed_and_filtered(patient):
    patient.post("/metrics/entries", json={"metric_key": "weight", "value": 78.0})
    patient.post("/metrics/entries", json={"metric_key": "blood_pressure", "value": 120, "value_secondary": 80})
    weights = patient.get("/metrics/entries?metric_key=weight").json()
    assert len(weights) == 1
    assert weights[0]["metric_key"] == "weight"
