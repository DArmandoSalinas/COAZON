"""OpenAI model configuration and Chat Completions request shape. No network calls."""

import inspect
from types import SimpleNamespace

import ai_service


class _FakeCompletions:
    def __init__(self, content='{"medications": [], "understood": false}'):
        self.calls = []
        self.content = content

    def create(self, **kwargs):
        self.calls.append(kwargs)
        msg = SimpleNamespace(content=self.content)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])


def _fake_client(monkeypatch, content='{"medications": [], "understood": false}'):
    comp = _FakeCompletions(content=content)
    client = SimpleNamespace(chat=SimpleNamespace(completions=comp))
    monkeypatch.setattr(ai_service, "_client", lambda: client)
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    return comp


def test_default_models_are_gpt_6_luna(monkeypatch):
    monkeypatch.delenv("OPENAI_MODEL", raising=False)
    monkeypatch.delenv("OPENAI_VISION_MODEL", raising=False)
    assert ai_service.DEFAULT_OPENAI_MODEL == "gpt-6-luna"
    assert ai_service.openai_model() == "gpt-6-luna"
    assert ai_service.openai_vision_model() == "gpt-6-luna"


def test_openai_model_env_override(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "  custom-text-model  ")
    monkeypatch.delenv("OPENAI_VISION_MODEL", raising=False)
    assert ai_service.openai_model() == "custom-text-model"
    assert ai_service.openai_vision_model() == "custom-text-model"


def test_openai_vision_model_env_override(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "text-model")
    monkeypatch.setenv("OPENAI_VISION_MODEL", "  vision-model  ")
    assert ai_service.openai_model() == "text-model"
    assert ai_service.openai_vision_model() == "vision-model"


def test_blank_model_env_falls_back_to_default(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "   ")
    monkeypatch.setenv("OPENAI_VISION_MODEL", "")
    assert ai_service.openai_model() == "gpt-6-luna"
    assert ai_service.openai_vision_model() == "gpt-6-luna"


def test_text_calls_use_openai_model(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "text-model")
    monkeypatch.setenv("OPENAI_VISION_MODEL", "vision-model")
    comp = _fake_client(monkeypatch, content="Registraste mediciones este mes. Consulta a tu médico.")
    ai_service.parse_nl_log("me siento raro hoy")
    ai_service.summarize_report("{}")
    ai_service.answer_question("¿Para qué sirve la losartán?")
    assert [call["model"] for call in comp.calls] == ["text-model", "text-model", "text-model"]


def test_prescription_call_uses_vision_model_and_image_input(monkeypatch):
    monkeypatch.setenv("OPENAI_MODEL", "text-model")
    monkeypatch.setenv("OPENAI_VISION_MODEL", "vision-model")
    payload = '{"medications": [{"name": "Losartán", "dose": "50 mg", "form": "tablet"}]}'
    comp = _fake_client(monkeypatch, content=payload)
    meds = ai_service.parse_prescription("AAAA")
    assert meds == [{"name": "Losartán", "dose": "50 mg", "form": "tablet"}]
    assert len(comp.calls) == 1
    call = comp.calls[0]
    assert call["model"] == "vision-model"
    assert call["response_format"] == {"type": "json_object"}
    user = call["messages"][1]["content"]
    assert user[0]["type"] == "text"
    assert user[1]["type"] == "image_url"
    assert user[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_every_completion_keeps_luna_compatible_chat_params(monkeypatch):
    monkeypatch.delenv("OPENAI_MODEL", raising=False)
    monkeypatch.delenv("OPENAI_VISION_MODEL", raising=False)
    comp = _fake_client(monkeypatch, content="Consulta a tu médico.")
    ai_service.parse_prescription("data:image/png;base64,AAAA")
    ai_service.parse_nl_log("frase sin números")
    ai_service.summarize_report("{}")
    ai_service.answer_question("¿qué es la presión arterial?")
    assert len(comp.calls) == 4
    for call in comp.calls:
        assert call["model"] == "gpt-6-luna"
        assert call["store"] is False
        assert call["reasoning_effort"] == "none"
        assert "temperature" in call
        assert "user" not in call and "metadata" not in call
    assert comp.calls[0]["response_format"] == {"type": "json_object"}
    assert comp.calls[1]["response_format"] == {"type": "json_object"}
    assert "response_format" not in comp.calls[2]
    assert "response_format" not in comp.calls[3]


def test_json_object_parser_accepts_wrapped_model_text(monkeypatch):
    wrapped = 'nota\n{"medications": [{"name": "Concor", "dose": "1.25 mg"}]}\nfin'
    _fake_client(monkeypatch, content=wrapped)
    meds = ai_service.parse_prescription("data:image/jpeg;base64,AAAA")
    assert meds == [{"name": "Concor", "dose": "1.25 mg"}]


def test_installed_sdk_accepts_completion_kwargs():
    from openai.resources.chat.completions import Completions

    params = inspect.signature(Completions.create).parameters
    for name in (
        "model",
        "messages",
        "store",
        "temperature",
        "response_format",
        "reasoning_effort",
    ):
        assert name in params


def test_openai_client_is_constructed_with_api_key(monkeypatch):
    captured = {}

    class _FakeOpenAI:
        def __init__(self, api_key):
            captured["api_key"] = api_key

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-client")
    monkeypatch.setattr("openai.OpenAI", _FakeOpenAI)
    client = ai_service._client()
    assert isinstance(client, _FakeOpenAI)
    assert captured["api_key"] == "sk-test-client"


def test_ai_route_degrades_when_openai_client_raises(auth_client, monkeypatch):
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    granted = auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    assert granted.status_code == 200, granted.text

    def _boom(*_args, **_kwargs):
        raise RuntimeError("openai unavailable")

    monkeypatch.setattr(ai_service, "answer_question", _boom)
    monkeypatch.setattr(ai_service, "summarize_report", _boom)

    ask = auth_client.post("/ai/ask", json={"question": "¿para qué sirve el bisoprolol?"})
    assert ask.status_code == 200
    assert ask.json()["ai_available"] is True
    assert "Consulta a tu médico" in ask.json()["answer"]

    summary = auth_client.post("/ai/summary?days=30")
    assert summary.status_code == 200
    assert summary.json()["ai_available"] is True
    assert summary.json()["summary"] == ""
