"""User-facing claims scanner.

Flags wording that would position COAZON as a diagnostic or treatment product.
Negations inside disclaimers ("COAZON no diagnostica") are allow-listed.
"""

from __future__ import annotations

import re
from pathlib import Path

# Each pattern is applied per line, case-insensitive, after disclaimer lines
# are removed. Word boundaries avoid matching "tratamiento" or "contrato".
BANNED: list[tuple[str, str]] = [
    ("diagnose", r"\b(diagnose[sd]?|diagnosis|diagnostic|diagnostics)\b"),
    ("diagnostico", r"\bdiagn[oó]stic[oa]s?\b"),
    ("detect", r"\bdetect(s|ed|ing)?\b"),
    ("detecta", r"\bdetecta(r|n|do|ron|ste)?\b"),
    ("predict", r"\bpredict(s|ed|ing|ion)?\b"),
    ("predice", r"\bpredic(e|en|ir|ci[oó]n|ciones)\b"),
    ("monitor-disease", r"monitorea(r)? tu enfermedad|monitor your (disease|condition)|disease monitor"),
    ("treat", r"\btreat\b"),
    ("trata", r"\btrata\b"),
    ("cure", r"\bcure[sd]?\b"),
    ("cura", r"\bcura\b"),
    ("prevent-attack", r"prevent(s|ing)? (a )?(heart attack|stroke)|previene( un)? (infarto|derrame|ictus)"),
    ("clinically-proven", r"clinically proven|cl[ií]nicamente comprobado|cl[ií]nicamente probado"),
    ("doctor-approved", r"doctor-approved|doctor approved|aprobado por (los )?m[eé]dicos"),
    ("hipaa", r"hipaa compliant|cumple con hipaa"),
    ("bank", r"secure as a bank|seguro como un banco"),
    ("private-100", r"100\s*%\s*(private|privado|privada)"),
]

# A line that negates a banned claim is a disclaimer, not a claim.
_ALLOW_LINE = re.compile(
    r"(no diagnostica|does not diagnose|don't diagnose|do not diagnose|"
    r"nunca diagnost|never diagnos|not a medical device|no es un dispositivo|"
    r"not a diagnosis|no es un diagn|"
    r"no prescribe|does not prescribe|no detecta|does not detect|"
    r"no predice|does not predict|no monitorea|does not monitor|"
    r"nunca diagnostiques|never diagnose|"
    r"no cura|does not cure|no trata|does not treat)",
    re.IGNORECASE,
)

_REPO = Path(__file__).resolve().parent.parent

SCAN_PATHS = [
    _REPO / "mobile" / "i18n" / "translations.ts",
    _REPO / "legal",
    _REPO / "docs" / "store",
    _REPO / "backend" / "ai_service.py",
    _REPO / "web" / "index.html",
    _REPO / "web" / "main.js",
    _REPO / "marketing",
]


def _iter_files() -> list[Path]:
    found: list[Path] = []
    for path in SCAN_PATHS:
        if path.is_file():
            found.append(path)
        elif path.is_dir():
            for child in sorted(path.rglob("*")):
                if child.is_file() and child.suffix.lower() in {".html", ".md", ".ts", ".tsx", ".txt", ".py"}:
                    found.append(child)
    return found


def scan_text(text: str, source: str) -> list[str]:
    hits: list[str] = []
    # "se trata de" is not a treatment claim.
    cleaned = re.sub(r"\bse trata\b", "", text, flags=re.IGNORECASE)
    for i, line in enumerate(cleaned.splitlines(), start=1):
        if _ALLOW_LINE.search(line):
            continue
        for name, pattern in BANNED:
            if re.search(pattern, line, flags=re.IGNORECASE):
                snippet = line.strip()[:180]
                hits.append(f"{source}:{i}: {name}: {snippet}")
    return hits


def scan_repo() -> list[str]:
    hits: list[str] = []
    for path in _iter_files():
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        rel = str(path.relative_to(_REPO))
        hits.extend(scan_text(text, rel))
    return hits
