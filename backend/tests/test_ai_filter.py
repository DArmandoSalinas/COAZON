"""AI output filter and identifier stripping. No network calls."""

import ai_service


def test_filter_blocks_dose_change_and_diagnosis():
    assert ai_service.filter_ai_output("Debes aumentar la dosis de losartán.") == "Consulta a tu médico."
    assert ai_service.filter_ai_output("This is a diagnosis of hypertension.") == "Consulta a tu médico."
    kept = "Registraste 4 mediciones este mes. El promedio de tus registros es 128."
    assert ai_service.filter_ai_output(kept) == kept


def test_strip_identifiers_removes_direct_ids():
    cleaned = ai_service.strip_identifiers({
        "email": "a@b.com",
        "full_name": "Ana",
        "metrics": [{"value": 120, "name": "Ana"}],
    })
    assert "email" not in cleaned
    assert "full_name" not in cleaned
    assert cleaned["metrics"][0]["value"] == 120
    assert "name" not in cleaned["metrics"][0]


def test_route_filters_model_text(auth_client, monkeypatch):
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-used")
    granted = auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    assert granted.status_code == 200, granted.text

    monkeypatch.setattr(ai_service, "answer_question", lambda question: "Debes aumentar la dosis hoy")
    res = auth_client.post("/ai/ask", json={"question": "¿y ahora?"})
    assert res.status_code == 200, res.text
    assert res.json()["answer"] == "Consulta a tu médico."
    assert res.json()["ai_available"] is True
