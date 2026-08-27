"""Local NL metric parser — works without OpenAI."""

from ai_service import parse_nl_log_local


def test_bp_pair_and_sobre():
    r = parse_nl_log_local("130/80")
    assert r and r["understood"]
    assert r["metric_key"] == "blood_pressure"
    assert r["value"] == 130
    assert r["value_secondary"] == 80

    r2 = parse_nl_log_local("presión 130 sobre 85")
    assert r2 and r2["value"] == 130 and r2["value_secondary"] == 85


def test_bare_systolic_for_elders():
    r = parse_nl_log_local("130", hint="blood_pressure")
    assert r and r["understood"]
    assert r["metric_key"] == "blood_pressure"
    assert r["value"] == 130
    assert r["value_secondary"] is None


def test_glucose_pulse_weight():
    assert parse_nl_log_local("glucosa 110")["metric_key"] == "glucose"
    assert parse_nl_log_local("pulso 72")["value"] == 72
    assert parse_nl_log_local("78 kg")["metric_key"] == "weight"


def test_hint_guides_bare_number():
    assert parse_nl_log_local("110", hint="glucose")["metric_key"] == "glucose"
    assert parse_nl_log_local("72", hint="heart_rate")["metric_key"] == "heart_rate"
