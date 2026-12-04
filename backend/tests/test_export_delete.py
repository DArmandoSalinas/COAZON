"""Export isolation and deletion completeness."""

from database import SessionLocal
from models import ConsentRecord, DeletionReceipt, Medication, User
from tests.helpers import register_payload


def _auth(client, email):
    res = client.post("/auth/register", json=register_payload(email))
    assert res.status_code == 201, res.text
    client.headers.update({"Authorization": f"Bearer {res.json()['access_token']}"})
    return client


def test_export_is_complete_and_isolated(client):
    a = _auth(client, "one@coazon.app")
    a.post("/profile", json={"full_name": "Ana", "language": "es"})
    a.post("/medications", json={"name": "Losartan", "dose": "50 mg"})
    export_a = a.get("/auth/export").json()
    assert export_a["profile"]["email"] == "one@coazon.app"
    assert export_a["medications"][0]["name"] == "Losartan"
    assert export_a["consents"]
    assert export_a["limits"]

    # Second user on a fresh client header.
    client.headers.pop("Authorization", None)
    b = client.post("/auth/register", json=register_payload("two@coazon.app"))
    token_b = b.json()["access_token"]
    export_b = client.get("/auth/export", headers={"Authorization": f"Bearer {token_b}"}).json()
    assert export_b["profile"]["email"] == "two@coazon.app"
    assert export_b["medications"] == []
    assert "Losartan" not in str(export_b["medications"])


def test_delete_removes_health_data_and_keeps_receipt(client):
    res = client.post("/auth/register", json=register_payload("gone@coazon.app", "latido-seguro-7"))
    token = res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    client.post("/profile", json={"full_name": "Gone", "language": "es"}, headers=headers)
    client.post("/medications", json={"name": "Bisoprolol", "dose": "2.5 mg"}, headers=headers)
    denied = client.request("DELETE", "/auth/account", headers=headers, json={"password": "nope"})
    assert denied.status_code == 403
    # A wrong confirmation password must not end the session or delete data.
    assert client.get("/auth/me", headers=headers).status_code == 200
    deleted = client.request("DELETE", "/auth/account", headers=headers, json={"password": "latido-seguro-7"})
    assert deleted.status_code == 204

    db = SessionLocal()
    try:
        assert db.query(User).filter(User.email == "gone@coazon.app").count() == 0
        assert db.query(Medication).count() == 0
        assert db.query(ConsentRecord).count() == 0
        receipts = db.query(DeletionReceipt).all()
        assert len(receipts) == 1
        assert receipts[0].user_id_hash
        assert "gone@coazon.app" not in receipts[0].user_id_hash
    finally:
        db.close()
