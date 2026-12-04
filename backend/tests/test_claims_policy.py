"""Legal pages stay in sync with legal_versions.py, and claims stay inside the policy."""

from pathlib import Path

import legal_render
import legal_versions
from claims_policy import scan_repo

_REPO = Path(__file__).resolve().parents[2]


def test_published_legal_matches_templates_and_operator_json():
    """backend/legal and mobile/constants/operator.ts are rendered from one source."""
    assert sorted(p.name for p in (_REPO / "legal").glob("*.html"))
    assert legal_render.stale() == [], "run: python backend/legal_render.py"


def test_render_fills_known_values_and_keeps_pending_tokens():
    out = legal_render.render_text(
        "<p>[[LEGAL_NAME]] · [[ADDRESS]] · [[RFC]]</p>",
        {"LEGAL_NAME": "A & B", "ADDRESS": None, "RFC": "X"},
    )
    assert out == "<p>A &amp; B · [[ADDRESS]] · X</p>"


def test_published_pages_have_operator_identity():
    values = legal_render.load_values()
    privacy = (_REPO / "backend" / "legal" / "privacy.html").read_text(encoding="utf-8")
    assert values["LEGAL_NAME"] in privacy
    assert values["RFC"] in privacy
    assert "[[LEGAL_NAME]]" not in privacy
    for path in (_REPO / "backend" / "legal").glob("*.html"):
        first = path.read_text(encoding="utf-8").splitlines()[0]
        assert first == "<!-- DRAFT: implemented to best practice; pending professional legal review -->", path.name


def test_html_versions_match_source_of_truth():
    version = legal_versions.DOC_VERSION
    for path in (_REPO / "legal").glob("*.html"):
        text = path.read_text(encoding="utf-8")
        assert "DRAFT: implemented to best practice; pending professional legal review" in text
        if path.name == "index.html":
            continue
        assert version in text, path.name


def test_versions_endpoint(client):
    res = client.get("/legal/versions.json")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["version"] == legal_versions.DOC_VERSION
    assert body["documents"]["privacy_policy"]["version"] == legal_versions.CURRENT["privacy_policy"]


def test_claims_policy_scan_is_clean():
    hits = scan_repo()
    assert hits == [], "\n".join(hits)
