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
    filt = HealthScrubFilter()
    root = logging.getLogger()
    if not any(isinstance(f, HealthScrubFilter) for f in root.filters):
        root.addFilter(filt)
    named = logging.getLogger("coazon")
    if not any(isinstance(f, HealthScrubFilter) for f in named.filters):
        named.addFilter(filt)


def sentry_before_send(event: dict, hint: dict | None = None) -> dict:
    """Drop request bodies and scrub message strings. send_default_pii stays off."""
    event.pop("request", None)
    if "message" in event and isinstance(event["message"], str):
        event["message"] = scrub(event["message"])
    extra = event.get("extra")
    if isinstance(extra, dict):
        event["extra"] = scrub_obj(extra)
    return event
