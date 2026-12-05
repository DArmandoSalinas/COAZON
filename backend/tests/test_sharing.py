"""Family / caregiver sharing: consent, one-time invites, owner approval,
granular read-only scopes, revocation, audit, kill switch, cascade on deletion."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import legal_versions
import main
from database import SessionLocal
from models import CareAuditLog, CareInvite, CareShare, ConsentRecord, DoseEvent, Medication, User
from tests.helpers import register_payload

PW = "latido-seguro-7"
V = legal_versions.CURRENT["share_consent"]


def _user(email: str, name: str) -> TestClient:
    c = TestClient(main.app)
    res = c.post("/auth/register", json=register_payload(email, PW))
    assert res.status_code == 201, res.text
    c.headers.update({"Authorization": f"Bearer {res.json()['access_token']}"})
    assert c.post("/profile", json={"full_name": name, "language": "es"}).status_code == 200
    return c


@pytest.fixture
def owner():
    return _user("mama@coazon.app", "Mamá")


@pytest.fixture
def carer():
    return _user("hija@coazon.app", "Hija")


@pytest.fixture
def stranger():
    return _user("otro@coazon.app", "Otro")


def _invite(c, scopes=("adherence", "readings", "alerts")):
    res = c.post("/sharing/invites", json={"scopes": list(scopes), "consent_accepted": True, "consent_version": V})
    assert res.status_code == 201, res.text
    return res.json()


def _linked(owner, carer, scopes=("adherence", "readings", "alerts"), approve=True):
    code = _invite(owner, scopes)["code"]
    res = carer.post("/sharing/accept", json={"code": code})
    assert res.status_code == 201, res.text
    sid = res.json()["id"]
    if approve:
        assert owner.post(f"/sharing/shares/{sid}/approve").status_code == 200
    return sid


def test_status_is_public_and_enabled_by_default(client):
    assert client.get("/sharing/status").json()["enabled"] is True


def test_invite_requires_explicit_current_consent(owner):
    res = owner.post("/sharing/invites", json={"scopes": ["readings"], "consent_accepted": False, "consent_version": V})
    assert res.status_code == 428
    res = owner.post("/sharing/invites", json={"scopes": ["readings"], "consent_accepted": True, "consent_version": "1999-01-01"})
    assert res.status_code == 428
    assert owner.post("/sharing/invites", json={"scopes": [], "consent_accepted": True, "consent_version": V}).status_code == 422
    inv = _invite(owner, ["readings"])
    assert len(inv["code"]) == 9 and inv["code"][4] == "-"
    with SessionLocal() as db:
        rec = db.query(ConsentRecord).filter(ConsentRecord.doc_type == "share_consent").all()
        assert [(r.action, r.doc_version) for r in rec] == [("granted", V)]
        # Only a hash of the code is stored.
        assert db.query(CareInvite).first().code_hash != inv["code"].replace("-", "")


def test_nothing_visible_until_owner_approves(owner, carer):
    sid = _linked(owner, carer, approve=False)
    assert carer.get(f"/sharing/following/{sid}/summary").status_code == 404
    pending = owner.get("/sharing/shares").json()
    assert pending[0]["status"] == "pending"
    assert pending[0]["caregiver_name"] == "Hija"
    assert pending[0]["caregiver_email"] == "h***@coazon.app"
    assert owner.post(f"/sharing/shares/{sid}/approve").status_code == 200
    assert carer.get(f"/sharing/following/{sid}/summary").status_code == 200


def test_owner_can_decline_a_pending_request(owner, carer):
    sid = _linked(owner, carer, approve=False)
    assert owner.delete(f"/sharing/shares/{sid}").status_code == 204
    assert carer.get("/sharing/following").json() == []


def test_code_is_one_time_and_expires(owner, carer, stranger):
    code = _invite(owner)["code"]
    assert carer.post("/sharing/accept", json={"code": code.lower()}).status_code == 201
    assert stranger.post("/sharing/accept", json={"code": code}).status_code == 404
    code2 = _invite(owner)["code"]
    with SessionLocal() as db:
        for inv in db.query(CareInvite).filter(CareInvite.used_at.is_(None)).all():
            inv.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    assert stranger.post("/sharing/accept", json={"code": code2}).status_code == 404
    assert owner.post("/sharing/accept", json={"code": _invite(owner)["code"]}).status_code == 422


def test_cancelled_invite_cannot_be_used(owner, carer):
    inv = _invite(owner)
    assert owner.delete(f"/sharing/invites/{inv['id']}").status_code == 204
    assert carer.post("/sharing/accept", json={"code": inv["code"]}).status_code == 404
    assert owner.get("/sharing/invites").json() == []


def test_wrong_codes_are_rate_limited(carer):
    codes = [carer.post("/sharing/accept", json={"code": f"ZZZZ-ZZZ{i}"}).status_code for i in range(2, 9)]
    codes += [carer.post("/sharing/accept", json={"code": "ZZZZ-ZZZ9"}).status_code for _ in range(3)]
    assert 429 in codes


def test_scopes_limit_what_the_caregiver_sees(owner, carer):
    owner.post("/metrics/entries", json={"metric_key": "glucose", "value": 48, "context": "fasting"})
    sid = _linked(owner, carer, scopes=["adherence"])
    data = carer.get(f"/sharing/following/{sid}/summary").json()
    assert data["read_only"] is True
    assert "adherence" in data and "readings" not in data and "alerts" not in data
    # Widening needs a fresh consent; narrowing does not.
    assert owner.put(f"/sharing/shares/{sid}/scopes", json={"scopes": ["adherence", "readings"]}).status_code == 428
    assert owner.put(f"/sharing/shares/{sid}/scopes", json={"scopes": ["adherence", "readings", "alerts"], "consent_accepted": True}).status_code == 200
    data = carer.get(f"/sharing/following/{sid}/summary").json()
    assert data["readings"]["latest"]["glucose"]["value"] == 48
    assert data["alerts"][0]["metric_key"] == "glucose"
    assert "message" not in data["alerts"][0]
    assert owner.put(f"/sharing/shares/{sid}/scopes", json={"scopes": ["readings"]}).status_code == 200
    data = carer.get(f"/sharing/following/{sid}/summary").json()
    assert "adherence" not in data and "alerts" not in data


def test_caregiver_view_is_read_only_and_cannot_reach_owner_routes(owner, carer):
    sid = _linked(owner, carer)
    # The caregiver's own routes only ever show the caregiver's own data.
    assert carer.get("/metrics/entries").json() == []
    assert carer.get("/sharing/shares").json() == []
    assert carer.put(f"/sharing/shares/{sid}/scopes", json={"scopes": ["readings"]}).status_code == 404
    assert carer.post(f"/sharing/shares/{sid}/approve").status_code == 404
    assert carer.delete(f"/sharing/shares/{sid}").status_code == 404
    assert carer.get("/sharing/audit").json() == []


def test_no_cross_account_access(owner, carer, stranger):
    sid = _linked(owner, carer)
    assert stranger.get(f"/sharing/following/{sid}/summary").status_code == 404
    assert stranger.put(f"/sharing/following/{sid}/notifications", json={"notify_missed": True}).status_code == 404
    assert stranger.delete(f"/sharing/following/{sid}").status_code == 404
    assert stranger.delete(f"/sharing/shares/{sid}").status_code == 404
    assert owner.get(f"/sharing/following/{sid}/summary").status_code == 404


def test_revocation_is_immediate_and_audited(owner, carer):
    sid = _linked(owner, carer)
    assert carer.get(f"/sharing/following/{sid}/summary").status_code == 200
    assert owner.delete(f"/sharing/shares/{sid}").status_code == 204
    assert carer.get(f"/sharing/following/{sid}/summary").status_code == 404
    actions = [a["action"] for a in owner.get("/sharing/audit").json()]
    assert actions[:1] == ["revoked"]
    assert {"invite_created", "invite_accepted", "approved", "viewed"} <= set(actions)
    with SessionLocal() as db:
        last = db.query(ConsentRecord).filter(ConsentRecord.doc_type == "share_consent").order_by(ConsentRecord.id.desc()).first()
        assert last.action == "revoked"


def test_caregiver_can_leave(owner, carer):
    sid = _linked(owner, carer)
    assert carer.delete(f"/sharing/following/{sid}").status_code == 204
    assert owner.get("/sharing/shares").json() == []
    assert owner.get("/sharing/audit").json()[0]["action"] == "left"


def test_notifications_follow_scope_and_choice(owner, carer):
    sid = _linked(owner, carer, scopes=["readings"])
    res = carer.put(f"/sharing/following/{sid}/notifications", json={"notify_missed": True, "notify_alerts": True}).json()
    assert res["notify_missed"] is False and res["notify_alerts"] is False
    owner.put(f"/sharing/shares/{sid}/scopes", json={"scopes": ["adherence", "alerts"], "consent_accepted": True})
    carer.put(f"/sharing/following/{sid}/notifications", json={"notify_missed": True, "notify_alerts": True})
    owner.post("/metrics/entries", json={"metric_key": "glucose", "value": 45})
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "mama@coazon.app").one()
        med = Medication(user_id=u.id, name="Losartán")
        db.add(med)
        db.flush()
        db.add(DoseEvent(medication_id=med.id, scheduled_for=datetime.now(timezone.utc) - timedelta(hours=3), status="missed"))
        db.commit()
    kinds = {n["kind"]: n["count"] for n in carer.get("/sharing/notifications").json()}
    assert kinds == {"missed": 1, "alert": 1}
    summary = carer.get(f"/sharing/following/{sid}/summary").json()
    # Names stay hidden when the owner hides them on the lock screen (default).
    assert summary["adherence"]["missed"] == 1
    assert summary["adherence"]["recent"][0]["medication"] == ""


def test_kill_switch_hides_everything(owner, carer, monkeypatch):
    sid = _linked(owner, carer)
    monkeypatch.setenv("FAMILY_SHARING_ENABLED", "false")
    assert carer.get(f"/sharing/following/{sid}/summary").status_code == 404
    assert owner.post("/sharing/invites", json={"scopes": ["readings"], "consent_accepted": True, "consent_version": V}).status_code == 404
    assert owner.get("/sharing/status").json()["enabled"] is False


@pytest.mark.parametrize("who", ["owner", "carer"])
def test_account_deletion_cascades(owner, carer, who):
    _linked(owner, carer)
    c = owner if who == "owner" else carer
    assert c.request("DELETE", "/auth/account", json={"password": PW}).status_code == 204
    with SessionLocal() as db:
        assert db.query(CareShare).count() == 0
        if who == "owner":
            assert db.query(CareInvite).count() == 0
            assert db.query(CareAuditLog).count() == 0
    other = carer if who == "owner" else owner
    assert other.get("/sharing/following" if who == "owner" else "/sharing/shares").json() == []


def test_export_includes_sharing(owner, carer):
    _linked(owner, carer)
    data = owner.get("/auth/export").json()
    assert len(data["care_sharing"]["shared_by_me"]) == 1
    assert data["care_sharing"]["audit"]
