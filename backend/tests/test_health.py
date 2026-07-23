def test_health(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_ready(client):
    res = client.get("/ready")
    assert res.status_code == 200
    assert res.json()["database"] is True
