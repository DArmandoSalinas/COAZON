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


def test_login_backoff_is_per_account_and_ip(client):
    client.post("/auth/register", json=register_payload("lock@b.com", "latido-seguro-7"))
    attacker = {"X-Forwarded-For": "203.0.113.9"}
    for _ in range(5):
        assert client.post("/auth/login", json={"email": "lock@b.com", "password": "wrong-pass"}, headers=attacker).status_code == 401
    blocked = client.post("/auth/login", json={"email": "lock@b.com", "password": "latido-seguro-7"}, headers=attacker)
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0
    # The owner, on another network, can still sign in.
    owner = client.post("/auth/login", json={"email": "lock@b.com", "password": "latido-seguro-7"},
                        headers={"X-Forwarded-For": "198.51.100.4"})
    assert owner.status_code == 200


def test_login_backoff_grows_and_expires(client):
    import time as _time

    from database import SessionLocal
    from rate_limit import LoginGuard

    client.post("/auth/register", json=register_payload("grow@b.com", "latido-seguro-7"))
    for _ in range(5):
        client.post("/auth/login", json={"email": "grow@b.com", "password": "wrong-pass"})
    waits = []
    for _ in range(3):
        # End the current backoff so the next wrong password is counted.
        with SessionLocal() as db:
            row = db.query(LoginGuard).one()
            row.blocked_until = _time.time() - 1
            db.commit()
        r = client.post("/auth/login", json={"email": "grow@b.com", "password": "wrong-pass"})
        assert r.status_code == 401
        with SessionLocal() as db:
            row = db.query(LoginGuard).one()
            waits.append(round(row.blocked_until - _time.time()))
    assert waits == sorted(waits) and waits[0] < waits[-1], waits


def test_rate_limit_counters_are_shared_through_the_database(client):
    """Counters live in tables, so separate API instances count together."""
    from database import SessionLocal
    from models import User  # noqa: F401
    from rate_limit import RateLimitHit

    for _ in range(3):
        client.post("/auth/login", json={"email": "nobody@b.com", "password": "wrong-pass"})
    with SessionLocal() as db:
        assert db.query(RateLimitHit).filter(RateLimitHit.bucket.like("ip:login:%")).count() == 3
        buckets = [b for (b,) in db.query(RateLimitHit.bucket).all()]
    assert not any("nobody" in b for b in buckets)


def test_rate_limit_buckets_fit_the_column(client):
    """rate_limit_hits.bucket is VARCHAR(64): Postgres refuses longer keys with a 500."""
    from database import SessionLocal
    from rate_limit import BUCKET_MAX, RateLimitHit, _bucket

    client.post("/auth/register", json={"email": "x"})
    client.post("/auth/login", json={"email": "long-address-for-bucket@example.com", "password": "wrong-pass"})
    with SessionLocal() as db:
        buckets = [b for (b,) in db.query(RateLimitHit.bucket).all()]
    assert buckets and all(len(b) <= BUCKET_MAX for b in buckets), buckets
    for scope in ("register", "login", "refresh", "export", "ai-ocr", "ai-summary", "confirm-password"):
        assert len(_bucket("fail", scope, "203.0.113.7")) <= BUCKET_MAX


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
