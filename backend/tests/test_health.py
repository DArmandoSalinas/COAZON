def test_health(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_ready(client):
    res = client.get("/ready")
    assert res.status_code == 200
    assert res.json()["database"] is True


def test_health_reports_build_commit(client, monkeypatch):
    monkeypatch.delenv("GIT_COMMIT_SHA", raising=False)
    monkeypatch.setenv("RAILWAY_GIT_COMMIT_SHA", "51B92A9C0FFEE1234567890ABCDEF12345678901")
    assert client.get("/health").json()["commit"] == "51b92a9"


def test_health_commit_absent_or_invalid(client, monkeypatch):
    monkeypatch.delenv("RAILWAY_GIT_COMMIT_SHA", raising=False)
    monkeypatch.delenv("GIT_COMMIT_SHA", raising=False)
    assert client.get("/health").json()["commit"] is None
    monkeypatch.setenv("GIT_COMMIT_SHA", "not-a-sha; rm -rf")
    assert client.get("/health").json()["commit"] is None
