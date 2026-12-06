"""Processor-facing privacy: OpenAI requests (store=false, no direct identifiers) and Sentry scrubbing."""

import io
import json
import logging
from types import SimpleNamespace

import ai_service
import log_scrub


class _FakeCompletions:
    def __init__(self):
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        msg = SimpleNamespace(content='{"medications": [], "understood": false}')
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])


def _fake_client(monkeypatch):
    comp = _FakeCompletions()
    client = SimpleNamespace(chat=SimpleNamespace(completions=comp))
    monkeypatch.setattr(ai_service, "_client", lambda: client)
    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    return comp


def test_every_openai_request_sets_store_false(monkeypatch):
    comp = _fake_client(monkeypatch)
    ai_service.parse_prescription("data:image/jpeg;base64,AAAA")
    ai_service.parse_nl_log("me siento raro hoy")
    ai_service.summarize_report("{}")
    ai_service.answer_question("¿Para qué sirve la losartán?")
    assert len(comp.calls) == 4
    assert all(call.get("store") is False for call in comp.calls)
    # No end-user id, name, or email field is attached to the request.
    assert all("user" not in call and "metadata" not in call for call in comp.calls)


def test_free_text_contact_details_are_redacted_before_sending(monkeypatch):
    comp = _fake_client(monkeypatch)
    ai_service.answer_question("Soy Ana, escríbeme a ana@example.com o al +52 81 1234 5678")
    sent = json.dumps(comp.calls[0]["messages"], ensure_ascii=False)
    assert "ana@example.com" not in sent
    assert "1234 5678" not in sent
    ai_service.parse_nl_log("presion 130/80 pulso 72 lpm")  # handled locally, no request
    assert len(comp.calls) == 1
    assert ai_service.redact_contact_details("130/80 y 72 lpm") == "130/80 y 72 lpm"


def test_summary_payload_has_no_direct_identifiers():
    payload = ai_service.strip_identifiers({
        "patient": {"email": "a@b.com", "full_name": "Ana", "birth_date": "1950-01-01",
                    "cardiologist_name": "Dr X", "allergies": "penicilina", "sex": "F"},
        "medications": [{"name": "Losartán", "dose": "50 mg"}],
    })
    text = json.dumps(payload)
    for leaked in ("a@b.com", "Ana", "1950", "Dr X", "penicilina"):
        assert leaked not in text


def test_child_loggers_are_scrubbed(monkeypatch):
    # Reset the factory so the test is independent of earlier installs.
    monkeypatch.setattr(logging, "_logRecordFactory", logging.LogRecord)
    log_scrub.install_scrub_filter()
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    child = logging.getLogger("coazon.ai")
    child.addHandler(handler)
    try:
        child.warning("ai_summary failed: %s", ValueError("paciente a@b.com 130/80"))
    finally:
        child.removeHandler(handler)
    out = stream.getvalue()
    assert "a@b.com" not in out and "130/80" not in out


def test_sentry_options_and_event_scrubbing():
    opts = log_scrub.sentry_init_options()
    assert opts["send_default_pii"] is False
    assert opts["include_local_variables"] is False
    assert opts["max_request_body_size"] == "never"
    assert opts["max_breadcrumbs"] == 0
    assert opts["before_breadcrumb"]({"message": "x"}, None) is None
    event = {
        "event_id": "abc",
        "level": "error",
        "release": "3a1fbe2",
        "environment": "production",
        "transaction": "/medications/{med_id}",
        "request": {
            "data": {"name": "Metformina 850"},
            "headers": {"Authorization": "Bearer abc.def", "Cookie": "s=1"},
            "query_string": "q=130/80",
            "url": "https://api/x?email=a@b.com",
        },
        "user": {"email": "a@b.com", "ip_address": "1.2.3.4"},
        "server_name": "container-xyz",
        "extra": {"notes": "mareo con Losartan"},
        "tags": {"status_code": 500, "email": "a@b.com"},
        "exception": {
            "values": [
                {
                    "type": "ValueError",
                    "value": "bad 185 mmHg for a@b.com Losartan",
                    "stacktrace": {
                        "frames": [
                            {
                                "filename": "routes/metrics.py",
                                "function": "create",
                                "lineno": 12,
                                "vars": {"systolic": 185},
                                "context_line": "x = 130/80",
                            }
                        ]
                    },
                }
            ]
        },
        "breadcrumbs": {"values": [{"message": "glucose: 250", "data": {"q": "130/80"}}]},
        "logentry": {"message": "glucose: 250 for a@b.com", "params": ["Losartan"]},
    }
    out = opts["before_send"](event, None)
    text = json.dumps(out)
    for forbidden in ("request", "user", "breadcrumbs", "extra", "Authorization", "Cookie", "a@b.com",
                      "185", "130/80", "250", "Losartan", "Metformina", "mareo", "container-xyz", "vars"):
        assert forbidden not in text, forbidden
    assert out["transaction"] == "/medications/{med_id}"
    assert out["release"] == "3a1fbe2" and out["environment"] == "production"
    assert out["exception"]["values"][0]["type"] == "ValueError"
    assert out["exception"]["values"][0]["stacktrace"]["frames"][0]["function"] == "create"
    assert out["tags"] == {"status_code": "500"}
    trace = opts["before_send_transaction"](
        {"request": {"query_string": "x"}, "user": {"id": 1}, "transaction": "https://x/y?z=1",
         "spans": [{"span_id": "s", "op": "db", "description": "SELECT * FROM medications WHERE name='Losartan'"}]},
        None,
    )
    assert "request" not in trace and "user" not in trace
    assert trace["transaction"] == "unknown-route"
    assert "Losartan" not in json.dumps(trace) and "description" not in json.dumps(trace)

