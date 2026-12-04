"""Revocable sessions: short access tokens, rotating refresh tokens."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from jose import jwt

import security
from database import SessionLocal
from models import AuthSession
from tests.helpers import register_payload

PW = "latido-seguro-7"


def _register(client, email="ses@coazon.app"):
    res = client.post("/auth/register", json=register_payload(email, PW))
    assert res.status_code == 201, res.text
    return res.json()


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_register_returns_short_access_and_refresh_token(client):
    body = _register(client)
    assert body["refresh_token"] and body["expires_in"] == security.ACCESS_TOKEN_EXPIRE_MINUTES * 60
    claims = jwt.get_unverified_claims(body["access_token"])
    assert claims["sid"] and claims["typ"] == "access"
    assert claims["exp"] - claims["iat"] == security.ACCESS_TOKEN_EXPIRE_MINUTES * 60
    assert client.get("/auth/me", headers=_auth(body["access_token"])).status_code == 200


def test_logout_revokes_access_and_refresh(client):
    body = _register(client)
    assert client.post("/auth/logout", headers=_auth(body["access_token"])).status_code == 204
    assert client.get("/auth/me", headers=_auth(body["access_token"])).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401


def test_refresh_rotates_and_replay_revokes_session(client):
    body = _register(client)
    r1 = client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert r1.status_code == 200, r1.text
    new = r1.json()
    assert new["refresh_token"] != body["refresh_token"]
    assert client.get("/auth/me", headers=_auth(new["access_token"])).status_code == 200

    # Replay of the old token right away (client retry) is refused, session kept.
    assert client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401
    assert client.get("/auth/me", headers=_auth(new["access_token"])).status_code == 200

    # Replay after the grace window means theft: the whole session ends.
    with SessionLocal() as db:
        row = db.query(AuthSession).one()
        row.rotated_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()
    assert client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401
    assert client.get("/auth/me", headers=_auth(new["access_token"])).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": new["refresh_token"]}).status_code == 401


def test_password_change_signs_out_other_devices_only(client):
    phone = _register(client)
    tablet = client.post("/auth/login", json={"email": "ses@coazon.app", "password": PW}).json()

    bad = client.post("/auth/password", headers=_auth(phone["access_token"]),
                      json={"current_password": "wrong-one-123", "new_password": "otro-latido-9"})
    assert bad.status_code == 403
    weak = client.post("/auth/password", headers=_auth(phone["access_token"]),
                       json={"current_password": PW, "new_password": "password123"})
    assert weak.status_code == 422

    ok = client.post("/auth/password", headers=_auth(phone["access_token"]),
                     json={"current_password": PW, "new_password": "otro-latido-9"})
    assert ok.status_code == 204, ok.text
    assert client.get("/auth/me", headers=_auth(phone["access_token"])).status_code == 200
    assert client.get("/auth/me", headers=_auth(tablet["access_token"])).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": tablet["refresh_token"]}).status_code == 401
    assert client.post("/auth/login", json={"email": "ses@coazon.app", "password": PW}).status_code == 401
    assert client.post("/auth/login", json={"email": "ses@coazon.app", "password": "otro-latido-9"}).status_code == 200


def test_account_deletion_removes_sessions(client):
    body = _register(client)
    res = client.request("DELETE", "/auth/account", headers=_auth(body["access_token"]), json={"password": PW})
    assert res.status_code == 204
    with SessionLocal() as db:
        assert db.query(AuthSession).count() == 0
    assert client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401


def test_legacy_token_without_session_is_refused(client):
    body = _register(client)
    user_id = jwt.get_unverified_claims(body["access_token"])["sub"]
    legacy = jwt.encode(
        {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=30)},
        security.SECRET_KEY,
        algorithm=security.ALGORITHM,
    )
    assert client.get("/auth/me", headers=_auth(legacy)).status_code == 401


def test_expired_session_is_refused(client):
    body = _register(client)
    with SessionLocal() as db:
        row = db.query(AuthSession).one()
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get("/auth/me", headers=_auth(body["access_token"])).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": body["refresh_token"]}).status_code == 401
