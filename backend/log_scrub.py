"""Redact health values, medication-like text, images, and AI bodies from logs.

Applied as a logging.Filter. Sentry's before_send uses the same scrub().
"""

from __future__ import annotations

import logging
import re

_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b\d{2,3}\s*/\s*\d{2,3}\b"), "[redacted-bp]"),
    (re.compile(r"\b\d+(?:[.,]\d+)?\s*(mmHg|mg/dL|mg/dl|lpm|bpm|kg)\b", re.I), "[redacted-measure]"),
    (re.compile(r"(image_base64|data:image/[a-z0-9.+-]+;base64,)[A-Za-z0-9+/=\s]{20,}", re.I), "[redacted-image]"),
    (re.compile(r"\b[A-Za-z0-9+/]{80,}={0,2}\b"), "[redacted-blob]"),
    (re.compile(r"(?i)(medication|medicamento|dosis|dose|glucosa|glucose|presi[oó]n|allergy|alergia)\s*[:=]\s*\S+"), r"\1=[redacted]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[redacted-email]"),
]


def scrub(text: str) -> str:
    if not text:
        return text
    out = text
    for pattern, repl in _RULES:
        out = pattern.sub(repl, out)
    return out


def scrub_obj(value):
    if isinstance(value, str):
        return scrub(value)
    if isinstance(value, dict):
        return {k: scrub_obj(v) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub_obj(v) for v in value]
    return value


def _scrub_arg(value):
    # Exceptions are formatted with %s; their text can echo request content.
    if isinstance(value, BaseException):
        return scrub(str(value))
    return scrub(value) if isinstance(value, str) else value


class HealthScrubFilter(logging.Filter):
    """Rewrite log records before they are emitted. Returns True to keep them."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = scrub(record.msg)
        if isinstance(record.args, dict):
            record.args = {k: _scrub_arg(v) for k, v in record.args.items()}
        elif isinstance(record.args, tuple):
            record.args = tuple(_scrub_arg(a) for a in record.args)
        return True


def install_scrub_filter() -> None:
    """Scrub every log record at creation time.

    A logging.Filter on a parent logger is NOT consulted for records emitted by its
    children (``coazon.ai`` would bypass a filter on ``coazon``), so the scrubber also
    runs inside the record factory, which sees every record from every logger.
    """
    current = logging.getLogRecordFactory()
    if not getattr(current, "_coazon_scrub", False):
        scrubber = HealthScrubFilter()

        def factory(*args, **kwargs):
            record = current(*args, **kwargs)
            scrubber.filter(record)
            return record

        factory._coazon_scrub = True  # type: ignore[attr-defined]
        logging.setLogRecordFactory(factory)
    filt = HealthScrubFilter()
    root = logging.getLogger()
    if not any(isinstance(f, HealthScrubFilter) for f in root.filters):
        root.addFilter(filt)
    named = logging.getLogger("coazon")
    if not any(isinstance(f, HealthScrubFilter) for f in named.filters):
        named.addFilter(filt)


_ALLOWED_TOP = {
    "event_id", "timestamp", "start_timestamp", "platform", "level", "logger", "transaction",
    "transaction_info", "release", "environment", "sdk", "type", "spans", "fingerprint",
}
_ALLOWED_FRAME = {"filename", "abs_path", "function", "module", "lineno", "colno", "in_app"}
_ALLOWED_CONTEXTS = {"runtime", "trace"}
_ALLOWED_TAGS = {"status_code", "handled", "mechanism", "runtime", "runtime.name", "release", "environment"}
_MAX_MESSAGE = 200


def _clean_exception(exc: dict) -> dict:
    """Keep exception type, module, mechanism and code frames. The message text and frame variables
    are dropped: they can echo request content (names of medicines, notes, readings)."""
    values = exc.get("values")
    out_values = []
    for item in values if isinstance(values, list) else []:
        if not isinstance(item, dict):
            continue
        clean: dict = {k: item[k] for k in ("type", "module", "mechanism") if k in item}
        frames = (item.get("stacktrace") or {}).get("frames")
        if isinstance(frames, list):
            clean["stacktrace"] = {
                "frames": [
                    {k: f[k] for k in _ALLOWED_FRAME if k in f} for f in frames if isinstance(f, dict)
                ]
            }
        out_values.append(clean)
    return {"values": out_values}


def sentry_before_send(event: dict, hint: dict | None = None) -> dict:
    """Allow-list scrubber: an event leaves the server with only a stack trace (code locations),
    the route template, status code, release and environment. Request data, headers, cookies,
    user, breadcrumbs, locals, extras and exception message text are all dropped."""
    out: dict = {k: v for k, v in event.items() if k in _ALLOWED_TOP}
    exc = event.get("exception")
    if isinstance(exc, dict):
        out["exception"] = _clean_exception(exc)
    # Free text that the app wrote itself (log message template, capture_message). Arguments are
    # dropped, the template is scrubbed and cut.
    message = event.get("message")
    logentry = event.get("logentry")
    if isinstance(logentry, dict) and isinstance(logentry.get("message"), str):
        message = message or logentry["message"]
    if isinstance(message, str) and message:
        out["message"] = scrub(message)[:_MAX_MESSAGE]
    contexts = event.get("contexts")
    if isinstance(contexts, dict):
        out["contexts"] = {k: v for k, v in contexts.items() if k in _ALLOWED_CONTEXTS}
    tags = event.get("tags")
    if isinstance(tags, dict):
        out["tags"] = {k: str(v)[:64] for k, v in tags.items() if k in _ALLOWED_TAGS}
    # A route template (/medications/{med_id}) is kept; a concrete URL path is not.
    name = out.get("transaction")
    if isinstance(name, str) and (name.startswith("http") or "?" in name):
        out["transaction"] = "unknown-route"
    return out


def sentry_before_send_transaction(event: dict, hint: dict | None = None) -> dict | None:
    """Performance traces keep route template and timings only: no request, user, query string or spans data."""
    out = sentry_before_send(event, hint)
    out["type"] = "transaction"
    spans = out.get("spans")
    if isinstance(spans, list):
        out["spans"] = [
            {k: sp[k] for k in ("span_id", "parent_span_id", "trace_id", "op", "start_timestamp", "timestamp") if k in sp}
            for sp in spans
            if isinstance(sp, dict)
        ]
    return out


def sentry_before_breadcrumb(crumb: dict, hint: dict | None = None) -> dict | None:
    """No breadcrumbs: SQL, HTTP URLs and log lines can carry health content."""
    return None


def sentry_init_options() -> dict:
    """Privacy-related sentry_sdk.init() options. Kept here so tests can pin them."""
    return {
        "send_default_pii": False,  # health data: never attach user PII
        "include_local_variables": False,  # stack-frame variables can hold health values
        "include_source_context": False,
        "max_request_body_size": "never",
        "max_breadcrumbs": 0,
        "server_name": "coazon-api",  # hide the container hostname
        "before_send": sentry_before_send,
        "before_send_transaction": sentry_before_send_transaction,
        "before_breadcrumb": sentry_before_breadcrumb,
    }
