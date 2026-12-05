"""Glucose and weight as first-class metrics: ranges, contexts, safety thresholds, report."""

import pytest

from alarms import GLUCOSE_SAFETY_HIGH, GLUCOSE_SAFETY_LOW
from routes.report import bmi


@pytest.fixture
def patient(auth_client):
    res = auth_client.post("/profile", json={"full_name": "Lucía", "language": "es", "height_cm": 160})
    assert res.status_code == 200, res.text
    return auth_client


def _log(client, **body):
    return client.post("/metrics/entries", json=body)


# --- validation ------------------------------------------------------------

@pytest.mark.parametrize("ctx", ["fasting", "before_meal", "after_meal", "bedtime", "random", ""])
def test_glucose_contexts_accepted(patient, ctx):
    res = _log(patient, metric_key="glucose", value=105, context=ctx)
    assert res.status_code == 201, res.text
    assert res.json()["entry"]["context"] == ctx


def test_glucose_context_rejected_on_other_metrics(patient):
    assert _log(patient, metric_key="weight", value=70, context="fasting").status_code == 422
    assert _log(patient, metric_key="glucose", value=100, context="lunch").status_code == 422


@pytest.mark.parametrize("key,value", [
    ("glucose", 19), ("glucose", 601), ("weight", 19.5), ("weight", 401),
    ("heart_rate", 10), ("blood_pressure", 40),
])
def test_out_of_range_rejected(patient, key, value):
    body = {"metric_key": key, "value": value}
    if key == "blood_pressure":
        body["value_secondary"] = 30
    assert _log(patient, **body).status_code == 422


def test_diastolic_must_be_lower_than_systolic(patient):
    assert _log(patient, metric_key="blood_pressure", value=120, value_secondary=125).status_code == 422
    assert _log(patient, metric_key="blood_pressure", value=120, value_secondary=10).status_code == 422
    assert _log(patient, metric_key="blood_pressure", value=120, value_secondary=80).status_code == 201


# --- deterministic alarms --------------------------------------------------

def test_glucose_safety_low_fires_without_confirmed_limits(patient):
    res = _log(patient, metric_key="glucose", value=48, context="fasting")
    alarms = res.json()["alarms"]
    assert len(alarms) == 1
    msg = alarms[0]["message"]
    assert "48 mg/dL" in msg and "54 mg/dL" in msg and "911" in msg
    assert "umbral fijo" in msg


def test_glucose_safety_high_fires_and_quotes_own_limit(patient):
    patient.post("/metrics/limits/confirm")
    res = _log(patient, metric_key="glucose", value=450)
    alarms = res.json()["alarms"]
    assert len(alarms) == 1, alarms  # replaces the same-side personal-limit message
    msg = alarms[0]["message"]
    assert "400 mg/dL" in msg and "Tu límite es 250 mg/dL" in msg


def test_glucose_personal_limit_between_thresholds(patient):
    patient.post("/metrics/limits/confirm")
    res = _log(patient, metric_key="glucose", value=300)
    alarms = res.json()["alarms"]
    assert len(alarms) == 1 and "configuraste (250)" in alarms[0]["message"]
    assert _log(patient, metric_key="glucose", value=110).json()["alarms"] == []


def test_glucose_in_range_without_limits_is_quiet(patient):
    assert _log(patient, metric_key="glucose", value=GLUCOSE_SAFETY_LOW).json()["alarms"] == []
    assert _log(patient, metric_key="glucose", value=GLUCOSE_SAFETY_HIGH).json()["alarms"] == []


def test_glucose_alarm_in_english_and_us_number(client):
    from tests.helpers import register_payload
    tok = client.post("/auth/register", json=register_payload("us@coazon.app", country="US")).json()["access_token"]
    client.headers.update({"Authorization": f"Bearer {tok}"})
    client.post("/profile", json={"full_name": "Sam", "language": "en"})
    msg = client.post("/metrics/entries", json={"metric_key": "glucose", "value": 40}).json()["alarms"][0]["message"]
    assert msg.startswith("Your glucose reading (40 mg/dL) is below 54 mg/dL")
    assert "911" in msg


@pytest.mark.parametrize("word", ["insulin", "insulina", "unidades", "units", "dosis", "dose", "eat", "come ", "azúcar", "sugar"])
def test_glucose_messages_never_suggest_treatment(patient, word):
    patient.post("/metrics/limits/confirm")
    for v in (30, 60, 250, 500):
        for a in _log(patient, metric_key="glucose", value=v).json()["alarms"]:
            assert word not in a["message"].lower()


# --- profile: tracked metrics and weight unit ------------------------------

def test_existing_profile_defaults_to_bp_only(patient):
    body = patient.get("/profile").json()
    assert body["tracked_metrics"] == ["blood_pressure"]
    assert body["weight_unit"] == ""


def test_tracked_metrics_and_unit_saved_and_kept(patient):
    res = patient.post("/profile", json={
        "full_name": "Lucía", "language": "es", "tracked_metrics": ["weight", "glucose", "weight"], "weight_unit": "lb",
    })
    assert res.status_code == 200, res.text
    assert res.json()["tracked_metrics"] == ["glucose", "weight"]
    # An older app build that does not send the fields keeps them.
    res = patient.post("/profile", json={"full_name": "Lucía", "language": "es"})
    assert res.json()["tracked_metrics"] == ["glucose", "weight"]
    assert res.json()["weight_unit"] == "lb"


def test_tracked_metrics_validation(patient):
    assert patient.post("/profile", json={"full_name": "L", "tracked_metrics": ["spo2"]}).status_code == 422
    assert patient.post("/profile", json={"full_name": "L", "weight_unit": "stone"}).status_code == 422
    res = patient.post("/profile", json={"full_name": "L", "tracked_metrics": []})
    assert res.json()["tracked_metrics"] == ["blood_pressure"]


# --- report ----------------------------------------------------------------

def test_bmi_helper():
    assert bmi(64, 160) == 25.0
    assert bmi(None, 160) is None
    assert bmi(70, None) is None


def test_report_has_glucose_by_context_and_weight(patient):
    for v, c in [(95, "fasting"), (105, "fasting"), (150, "after_meal"), (120, "")]:
        _log(patient, metric_key="glucose", value=v, context=c)
    _log(patient, metric_key="weight", value=66.0)
    _log(patient, metric_key="weight", value=64.0)
    rep = patient.get("/report/summary?days=30&lang=es").json()
    ctx = {g["context"]: g for g in rep["glucose_by_context"]}
    assert list(ctx) == ["fasting", "after_meal", ""]
    assert ctx["fasting"]["avg"] == 100.0 and ctx["fasting"]["label"] == "En ayunas"
    assert ctx[""]["label"] == "Sin momento indicado"
    w = rep["weight"]
    assert w["latest_kg"] == 64.0 and w["change_kg"] == -2.0 and w["bmi"] == 25.0
    en = patient.get("/report/summary?days=30&lang=en").json()
    assert en["glucose_by_context"][0]["label"] == "Fasting"


def test_report_without_glucose_or_weight(auth_client):
    auth_client.post("/profile", json={"full_name": "Nadie"})
    rep = auth_client.get("/report/summary").json()
    assert rep["glucose_by_context"] == []
    assert rep["weight"] is None
    assert rep["tracked_metrics"] == ["blood_pressure"]
