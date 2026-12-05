"""Region profiles for launch availability.

Country comes from the user's explicit selection at sign-up, never from IP
geolocation. A profile with ``requires_representative`` stays unavailable
until the matching env var is set (EU_REPRESENTATIVE or UK_REPRESENTATIVE).

Launch scope (v1): Mexico and the United States only. ``LAUNCH_COUNTRIES``
(comma-separated ISO-2, default "MX,US") is an outer gate: a country outside
it is closed even if its catalogue row is enabled and its representative is
configured. EU/EEA/UK are out of scope for v1 and must not be added to
LAUNCH_COUNTRIES without updated legal documents.

This module does not claim that any region is fully compliant. It only
encodes which product rules apply and whether registration is open.
"""

from __future__ import annotations

import os

# ISO-2 codes. "UK" is accepted as an alias of "GB".
_EU = {
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
    "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK",
    "SI", "ES", "SE",
}
_EEA_EXTRA = {"IS", "LI", "NO"}

# Public emergency numbers named for launch. Other enabled countries keep a
# non-dialable label until a local number is confirmed (see docs/LAUNCH_REGIONS.md).
_EMERGENCY = {
    "MX": "911",
    "US": "911",
    "CA": "911",
    "BR": "192",
    "AR": "107",
    "CO": "123",
    "CL": "131",
    "PE": "116",
    "GB": "999",
    "ES": "112",
}

_AMERICAS_ENABLED = {
    "MX", "US", "CA", "BR", "AR", "CO", "CL", "PE",
    "UY", "PY", "BO", "EC", "VE", "CR", "PA", "GT", "HN", "SV", "NI", "DO", "PR",
}

_SUPPLEMENTS = {
    "MX": ["mx"],
    "US": ["us"],
    "CA": ["ca"],
    "BR": ["br"],
    "GB": ["uk"],
}


def _eu_like(cc: str) -> bool:
    return cc in _EU or cc in _EEA_EXTRA


def _build() -> dict[str, dict]:
    profiles: dict[str, dict] = {}
    for cc in sorted(_AMERICAS_ENABLED | _EU | _EEA_EXTRA | {"GB"}):
        supplements = list(_SUPPLEMENTS.get(cc, ["eu"] if _eu_like(cc) else ["row"]))
        if cc == "ES":
            supplements = ["eu"]
        number = _EMERGENCY.get(cc)
        if number is None and _eu_like(cc):
            number = "112"
        if number is None:
            number = "local emergency number"
        profiles[cc] = {
            "enabled": cc in _AMERICAS_ENABLED or _eu_like(cc) or cc == "GB",
            "min_age": 18,
            "emergency_number": number,
            "legal_supplements": supplements,
            "requires_representative": _eu_like(cc) or cc == "GB",
            "consumer_health_policy_required": cc == "US",
        }
    # EU/UK are listed enabled in the catalogue, but public availability is
    # false until a representative env var is set. See public_profile().
    profiles["DEFAULT"] = {
        "enabled": False,
        "min_age": 18,
        "emergency_number": "local emergency number",
        "legal_supplements": ["row"],
        "requires_representative": False,
        "consumer_health_policy_required": False,
    }
    return profiles


REGIONS: dict[str, dict] = _build()


def normalize_country(code: str | None) -> str:
    cc = (code or "").strip().upper()
    if cc == "UK":
        return "GB"
    return cc


DEFAULT_LAUNCH_COUNTRIES = ("MX", "US")


def launch_countries() -> set[str]:
    raw = os.getenv("LAUNCH_COUNTRIES", "")
    codes = {normalize_country(c) for c in raw.split(",") if c.strip()}
    return codes or set(DEFAULT_LAUNCH_COUNTRIES)


def _representative_configured(cc: str) -> bool:
    if cc == "GB":
        return bool(os.getenv("UK_REPRESENTATIVE", "").strip())
    if _eu_like(cc):
        return bool(os.getenv("EU_REPRESENTATIVE", "").strip())
    return False


def catalog_profile(code: str | None) -> dict:
    """Raw profile before the representative gate. Unknown codes use DEFAULT."""
    cc = normalize_country(code)
    base = REGIONS.get(cc, REGIONS["DEFAULT"])
    return {"country": cc or "DEFAULT", **base}


def public_profile(code: str | None) -> dict:
    """Profile the API and the app should trust.

    ``enabled`` is false when the catalogue is off, or when a required
    representative has not been configured.
    """
    raw = catalog_profile(code)
    cc = raw["country"] if raw["country"] != "DEFAULT" else normalize_country(code)
    needs_rep = bool(raw["requires_representative"])
    rep_ok = _representative_configured(cc) if needs_rep else False
    enabled = bool(raw["enabled"] and (rep_ok or not needs_rep))
    if cc not in launch_countries():
        enabled = False
    if raw["country"] == "DEFAULT":
        enabled = False
    return {
        "country": cc or "DEFAULT",
        "enabled": enabled,
        "min_age": raw["min_age"],
        "emergency_number": raw["emergency_number"],
        "legal_supplements": list(raw["legal_supplements"]),
        "requires_representative": needs_rep,
        "representative_configured": rep_ok,
        "consumer_health_policy_required": bool(raw["consumer_health_policy_required"]),
    }


def unavailable_message(locale: str | None) -> str:
    if (locale or "es").lower().startswith("en"):
        return "COAZON is not available in your country yet."
    return "COAZON aún no está disponible en tu país."
