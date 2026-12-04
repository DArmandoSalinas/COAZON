from tests.helpers import register_payload


def test_register_and_login(client):
    r = client.post("/auth/register", json=register_payload("a@b.com", "latido-seguro-7"))
    assert r.status_code == 201
    assert r.json()["access_token"]

    dup = client.post("/auth/register", json=register_payload("a@b.com", "latido-seguro-7"))
    assert dup.status_code == 409

    login = client.post("/auth/login", json={"email": "a@b.com", "password": "latido-seguro-7"})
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


def test_common_and_overlong_passwords_are_rejected(client):
    common = client.post("/auth/register", json=register_payload("c@b.com", "password123"))
    assert common.status_code == 422
    assert "password_too_common" in common.text
    long_pw = "ñ" * 40  # 80 bytes in UTF-8: past bcrypt's 72-byte limit
    res = client.post("/auth/register", json=register_payload("l@b.com", long_pw))
    assert res.status_code == 422
    assert "password_too_long" in res.text


def test_overlong_login_password_is_a_clean_401(client):
    client.post("/auth/register", json=register_payload("x@b.com", "latido-seguro-7"))
    res = client.post("/auth/login", json={"email": "x@b.com", "password": "a" * 120})
    assert res.status_code == 401


def test_login_failures_are_capped_per_account(client):
    client.post("/auth/register", json=register_payload("lock@b.com", "latido-seguro-7"))
    for _ in range(10):
        assert client.post("/auth/login", json={"email": "lock@b.com", "password": "wrong-pass"}).status_code == 401
    blocked = client.post("/auth/login", json={"email": "lock@b.com", "password": "latido-seguro-7"})
    assert blocked.status_code == 429


def test_password_confirmation_failures_are_capped(auth_client):
    for _ in range(5):
        r = auth_client.request("DELETE", "/auth/account", json={"password": "nope-nope"})
        assert r.status_code == 403
    r = auth_client.request("DELETE", "/auth/account", json={"password": "corazon123"})
    assert r.status_code == 429
    assert auth_client.get("/auth/me").status_code == 200


def test_security_headers_and_no_cookie_cors(client):
    res = client.get("/health", headers={"Origin": "http://localhost:8081"})
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert "access-control-allow-credentials" not in {k.lower() for k in res.headers}
