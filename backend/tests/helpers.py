"""Shared registration payload so existing tests keep a valid consent set."""

from __future__ import annotations

import legal_versions


def register_payload(email: str, password: str = "latido-seguro-7", country: str = "MX", **extra) -> dict:
    consents = [
        {"doc_type": doc, "doc_version": legal_versions.CURRENT[doc], "accepted": True}
        for doc in legal_versions.REQUIRED_AT_SIGNUP
    ]
    if country.upper() == "US":
        consents.append({
            "doc_type": "consumer_health_policy",
            "doc_version": legal_versions.CURRENT["consumer_health_policy"],
            "accepted": True,
        })
    body = {
        "email": email,
        "password": password,
        "country": country,
        "locale": "es",
        "age_confirmed": True,
        "consents": consents,
    }
    body.update(extra)
    return body
