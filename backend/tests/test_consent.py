"""Registration consents, the 428 gate, and append-only history."""

import legal_versions
from models import ConsentRecord, User
from tests.helpers import register_payload


def test_register_requires_consents(client):
    body = register_payload("no-consent@coazon.app")
    body["consents"] = []
    res = client.post("/auth/register", json=body)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "consent_missing"


def test_register_rejects_stale_version(client):
    body = register_payload("stale@coazon.app")
    body["consents"][0]["doc_version"] = "1999-01-01"
    res = client.post("/auth/register", json=body)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "stale_consent"
    assert client.post("/auth/login", json={"email": "stale@coazon.app", "password": "latido-seguro-7"}).status_code == 401


def test_register_under_age(client):
    body = register_payload("young@coazon.app", age_confirmed=False)
    res = client.post("/auth/register", json=body)
    assert res.status_code == 422


def test_register_disabled_region(client):
    res = client.post("/auth/register", json=register_payload("de@coazon.app", country="DE"))
    assert res.status_code == 403
    assert res.json()["detail"]["code"] == "region_unavailable"
    assert "no está disponible" in res.json()["detail"]["message"]


def test_register_writes_consents_atomically(client):
    res = client.post("/auth/register", json=register_payload("atomic@coazon.app", country="MX"))
    assert res.status_code == 201, res.text
    token = res.json()["access_token"]
    history = client.get("/consents", headers={"Authorization": f"Bearer {token}"}).json()
    kinds = {row["doc_type"] for row in history["history"]}
    assert {"privacy_policy", "terms", "health_data_consent"} <= kinds
    assert all(row["action"] == "granted" for row in history["history"])
    assert history["history"][0]["doc_sha256"]


def test_us_requires_consumer_health_policy(client):
    body = register_payload("us@coazon.app", country="US")
    body["consents"] = [c for c in body["consents"] if c["doc_type"] != "consumer_health_policy"]
    res = client.post("/auth/register", json=body)
    assert res.status_code == 422
    assert "consumer_health_policy" in res.json()["detail"]["missing"]


def test_version_bump_returns_428(auth_client, monkeypatch):
    legal_versions.CURRENT["privacy_policy"] = "2099-01-01"
    try:
        res = auth_client.get("/profile")
        assert res.status_code == 428, res.text
        body = res.json()
        assert body["code"] == "consent_required"
        assert "privacy_policy" in body["missing"]
        # Auth, export, and consents stay reachable.
        assert auth_client.get("/auth/me").status_code == 200
        assert auth_client.get("/consents").status_code == 200
        assert auth_client.get("/auth/export").status_code == 200
    finally:
        legal_versions.CURRENT["privacy_policy"] = legal_versions.DOC_VERSION


def test_consent_history_is_append_only(auth_client):
    from database import SessionLocal

    first = auth_client.get("/consents").json()["history"]
    assert first
    revoked = auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "revoked"})
    assert revoked.status_code == 200, revoked.text
    second = auth_client.get("/consents").json()["history"]
    assert len(second) == len(first) + 1

    db = SessionLocal()
    try:
        row = db.query(ConsentRecord).first()
        row.action = "granted"
        try:
            db.commit()
            raised = False
        except Exception:
            db.rollback()
            raised = True
        assert raised
    finally:
        db.close()


def test_revoke_health_consent_blocks_data_routes(auth_client):
    res = auth_client.post("/consents", json={"doc_type": "health_data_consent", "action": "revoked"})
    assert res.status_code == 200
    blocked = auth_client.get("/metrics/types")
    assert blocked.status_code == 428
    assert "health_data_consent" in blocked.json()["revoked"]
    assert auth_client.get("/auth/export").status_code == 200


def test_regrant_requires_password(auth_client):
    auth_client.post("/consents", json={"doc_type": "health_data_consent", "action": "revoked"})
    denied = auth_client.post("/consents", json={
        "doc_type": "health_data_consent", "action": "granted", "password": "wrong",
    })
    assert denied.status_code == 403
    assert auth_client.get("/auth/me").status_code == 200
    ok = auth_client.post("/consents", json={
        "doc_type": "health_data_consent", "action": "granted", "password": "corazon123",
    })
    assert ok.status_code == 200, ok.text
    assert auth_client.get("/metrics/types").status_code == 200


def test_ai_blocked_without_consent(auth_client):
    status = auth_client.get("/ai/status").json()
    assert status["ai_available"] is False
    assert status["reason"] == "consent_required"
    ask = auth_client.post("/ai/ask", json={"question": "hola"})
    assert ask.status_code == 200
    assert ask.json()["reason"] == "consent_required"
    nl = auth_client.post("/ai/nl-log", json={"text": "130/80"})
    assert nl.json()["ai_available"] is False
    assert nl.json()["reason"] == "consent_required"
    assert nl.json()["understood"] is True


def test_reconsent_rejects_unconfirmed_age(auth_client):
    auth_client.post("/consents", json={"doc_type": "health_data_consent", "action": "revoked"})
    denied = auth_client.post("/consents", json={
        "doc_type": "health_data_consent", "action": "granted", "password": "corazon123", "age_confirmed": False,
    })
    assert denied.status_code == 422
    assert "18" in denied.json()["detail"]
    ok = auth_client.post("/consents", json={
        "doc_type": "health_data_consent", "action": "granted", "password": "corazon123", "age_confirmed": True,
    })
    assert ok.status_code == 200, ok.text
    latest = auth_client.get("/consents").json()["latest"]["health_data_consent"]
    assert latest["method"] == "checkbox+password_auth+age_confirmed"


def _doc_types(auth_client):
    res = auth_client.get("/consents")
    assert res.status_code == 200, res.text
    body = res.json()
    rows = body["history"] if isinstance(body, dict) and "history" in body else body
    return [r["doc_type"] for r in rows]


def test_signup_age_confirmation_is_its_own_record(auth_client):
    docs = _doc_types(auth_client)
    assert docs.count("age_confirmation") == 1, docs


def test_reconsent_age_confirmation_is_its_own_record(auth_client):
    r = auth_client.post("/consents", json={
        "doc_type": "health_data_consent", "action": "granted", "password": "corazon123", "age_confirmed": True,
    })
    assert r.status_code == 200, r.text
    assert _doc_types(auth_client).count("age_confirmation") == 2
