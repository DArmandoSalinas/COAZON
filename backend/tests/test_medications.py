def _mk(name="Concor", **kw):
    base = {
        "name": name,
        "brand": "",
        "form": "tablet",
        "dose": "1.25 mg",
        "schedule_type": "every_x_hours",
        "times": ["08:00"],
        "interval_hours": 12,
        "course_type": "continuous",
    }
    base.update(kw)
    return base


def test_medication_crud(auth_client):
    created = auth_client.post("/medications", json=_mk())
    assert created.status_code == 201, created.text
    med_id = created.json()["id"]
    assert created.json()["times"] == ["08:00"]

    listed = auth_client.get("/medications").json()
    assert len(listed) == 1

    updated = auth_client.put(f"/medications/{med_id}", json=_mk(dose="2.5 mg"))
    assert updated.status_code == 200
    assert updated.json()["dose"] == "2.5 mg"

    arch = auth_client.post(f"/medications/{med_id}/archive?archived=true")
    assert arch.status_code == 200
    assert auth_client.get("/medications").json() == []
    assert len(auth_client.get("/medications?include_archived=true").json()) == 1

    assert auth_client.delete(f"/medications/{med_id}").status_code == 204


def test_invalid_time_rejected(auth_client):
    bad = auth_client.post("/medications", json=_mk(times=["25:00"]))
    assert bad.status_code == 422


def test_weekly_injection_and_rotation(auth_client):
    med = auth_client.post("/medications", json=_mk(
        name="Mounjaro", form="injection", is_injection=True,
        schedule_type="weekly", times=["09:00"], weekday=4, interval_hours=None,
    )).json()
    inj = auth_client.post(f"/medications/{med['id']}/injections", json={"site": "abdomen"})
    assert inj.status_code == 201
    assert inj.json()["site"] == "abdomen"
    logs = auth_client.get(f"/medications/{med['id']}/injections").json()
    assert len(logs) == 1


def test_dose_change(auth_client):
    med = auth_client.post("/medications", json=_mk(name="Mounjaro")).json()
    dc = auth_client.post(f"/medications/{med['id']}/dose-changes", json={
        "effective_date": "2026-08-15", "new_dose": "5 mg", "note": "escalation",
    })
    assert dc.status_code == 201
    refreshed = auth_client.get("/medications").json()[0]
    assert refreshed["dose_changes"][0]["new_dose"] == "5 mg"
