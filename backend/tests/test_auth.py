from tests.helpers import register_payload


def test_register_and_login(client):
    r = client.post("/auth/register", json=register_payload("a@b.com", "password123"))
    assert r.status_code == 201
    assert r.json()["access_token"]

    dup = client.post("/auth/register", json=register_payload("a@b.com", "password123"))
    assert dup.status_code == 409

    login = client.post("/auth/login", json={"email": "a@b.com", "password": "password123"})
    assert login.status_code == 200

    bad = client.post("/auth/login", json={"email": "a@b.com", "password": "wrongpass"})
    assert bad.status_code == 401


def test_me_requires_auth(client):
    assert client.get("/auth/me").status_code == 401


def test_profile_404_then_created(auth_client):
    assert auth_client.get("/profile").status_code == 404
    r = auth_client.post("/profile", json={
        "full_name": "Manuel Salinas",
        "sex": "M",
        "language": "es",
        "height_cm": 172,
        "weight_kg": 78.5,
        "conditions": ["Presión alta", "Diabetes"],
        "allergies": "Penicilina",
        "cardiologist_name": "Dr. Pérez",
        "smoking_status": "former",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["full_name"] == "Manuel Salinas"
    assert body["height_cm"] == 172
    assert body["weight_kg"] == 78.5
    assert body["conditions"] == ["Presión alta", "Diabetes"]
    assert body["allergies"] == "Penicilina"
    assert body["smoking_status"] == "former"
    assert auth_client.get("/profile").status_code == 200
    # Seeding created default metric types.
    types = auth_client.get("/metrics/types").json()
    keys = {t["key"] for t in types}
    assert {"blood_pressure", "heart_rate", "weight", "glucose"}.issubset(keys)
    # Baseline weight logged as first metric entry.
    weights = auth_client.get("/metrics/entries?metric_key=weight").json()
    assert len(weights) == 1
    assert weights[0]["value"] == 78.5
