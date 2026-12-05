"""Region catalogue and the representative gate."""

from regions import public_profile


def test_mexico_is_open(client):
    res = client.get("/regions/MX")
    assert res.status_code == 200
    body = res.json()
    assert body["enabled"] is True
    assert body["emergency_number"] == "911"
    assert body["min_age"] == 18
    assert "mx" in body["legal_supplements"]


def test_us_requires_consumer_health_policy_flag(client):
    body = client.get("/regions/US").json()
    assert body["enabled"] is True
    assert body["consumer_health_policy_required"] is True
    assert body["emergency_number"] == "911"


def test_launch_scope_is_mexico_and_us_only(client, monkeypatch):
    monkeypatch.delenv("LAUNCH_COUNTRIES", raising=False)
    monkeypatch.setenv("EU_REPRESENTATIVE", "someone")
    monkeypatch.setenv("UK_REPRESENTATIVE", "someone")
    for cc in ("DE", "ES", "FR", "GB", "UK", "CA", "BR", "AR"):
        assert client.get(f"/regions/{cc}").json()["enabled"] is False, cc
    for cc in ("MX", "US"):
        assert client.get(f"/regions/{cc}").json()["enabled"] is True, cc


def test_register_outside_launch_scope_is_refused(client, monkeypatch):
    monkeypatch.delenv("LAUNCH_COUNTRIES", raising=False)
    monkeypatch.setenv("EU_REPRESENTATIVE", "someone")
    assert public_profile("DE")["enabled"] is False
    assert public_profile("GB")["enabled"] is False


def test_eu_disabled_until_representative(client, monkeypatch):
    monkeypatch.setenv("LAUNCH_COUNTRIES", "MX,US,DE,GB")
    monkeypatch.delenv("EU_REPRESENTATIVE", raising=False)
    res = client.get("/regions/DE")
    assert res.json()["enabled"] is False
    assert res.json()["requires_representative"] is True
    assert res.json()["representative_configured"] is False
    monkeypatch.setenv("EU_REPRESENTATIVE", "[[EU_REPRESENTATIVE]]")
    opened = public_profile("DE")
    assert opened["enabled"] is True
    assert opened["representative_configured"] is True
    assert opened["emergency_number"] == "112"


def test_uk_uses_its_own_representative(monkeypatch):
    monkeypatch.setenv("LAUNCH_COUNTRIES", "MX,US,DE,GB")
    monkeypatch.delenv("UK_REPRESENTATIVE", raising=False)
    monkeypatch.setenv("EU_REPRESENTATIVE", "someone")
    assert public_profile("GB")["enabled"] is False
    assert public_profile("UK")["country"] == "GB"
    monkeypatch.setenv("UK_REPRESENTATIVE", "[[UK_REPRESENTATIVE]]")
    assert public_profile("GB")["enabled"] is True
    assert public_profile("GB")["emergency_number"] == "999"


def test_unknown_country_is_closed(client):
    body = client.get("/regions/ZZ").json()
    assert body["enabled"] is False
