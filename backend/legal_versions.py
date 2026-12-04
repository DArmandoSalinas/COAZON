"""Single source of current legal-document versions.

Bump a value here in the same change that edits the matching HTML file.
Users who accepted an older version are asked again (HTTP 428).
"""

from __future__ import annotations

import hashlib
from pathlib import Path

# Displayed on every legal page as "Versión" / "Version".
DOC_VERSION = "2026-12-04"
LAST_UPDATED_ES = "4 de diciembre de 2026"
LAST_UPDATED_EN = "4 December 2026"

CURRENT: dict[str, str] = {
    "privacy_policy": DOC_VERSION,
    "terms": DOC_VERSION,
    "health_data_consent": DOC_VERSION,
    "ai_processing": DOC_VERSION,
    "consumer_health_policy": DOC_VERSION,
    "share_consent": DOC_VERSION,
    "medical_disclaimer": DOC_VERSION,
    # Not a legal document: the sign-up / re-consent checkbox "I am N or older".
    # Stored as its own record so the age confirmation is provable.
    "age_confirmation": DOC_VERSION,
}

# Required at registration for every country. US adds consumer_health_policy.
REQUIRED_AT_SIGNUP = ("privacy_policy", "terms", "health_data_consent")

# Re-consent gate on data routes. share_consent and ai_processing are optional.
REQUIRED_FOR_PROCESSING = ("privacy_policy", "terms", "health_data_consent")

FILENAMES: dict[str, str] = {
    "privacy_policy": "privacy.html",
    "terms": "terms.html",
    "health_data_consent": "health-consent.html",
    "ai_processing": "ai.html",
    "consumer_health_policy": "consumer-health-data.html",
    "share_consent": "health-consent.html",
}

_BACKEND_DIR = Path(__file__).resolve().parent
_CANDIDATES = (_BACKEND_DIR / "legal", _BACKEND_DIR.parent / "legal")


def _legal_file(doc_type: str) -> Path | None:
    name = FILENAMES.get(doc_type)
    if not name:
        return None
    for folder in _CANDIDATES:
        path = folder / name
        if path.is_file():
            return path
    return None


def document_sha256(doc_type: str) -> str:
    """Hash the published HTML, or the version string when there is no file."""
    path = _legal_file(doc_type)
    if path is not None:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    payload = f"{doc_type}:{CURRENT.get(doc_type, '')}".encode()
    return hashlib.sha256(payload).hexdigest()


def versions_payload() -> dict:
    return {
        "version": DOC_VERSION,
        "last_updated_es": LAST_UPDATED_ES,
        "last_updated_en": LAST_UPDATED_EN,
        "documents": {
            doc: {"version": ver, "sha256": document_sha256(doc)}
            for doc, ver in CURRENT.items()
        },
    }
