"""Legal pages stay in sync with legal_versions.py, and claims stay inside the policy."""

import filecmp
from pathlib import Path

import legal_versions
from claims_policy import scan_repo

_REPO = Path(__file__).resolve().parents[2]


def test_legal_trees_match():
    left = _REPO / "legal"
    right = _REPO / "backend" / "legal"
    names = sorted(p.name for p in left.glob("*.html"))
    assert names
    for name in names:
        assert (right / name).is_file(), name
        assert filecmp.cmp(left / name, right / name, shallow=False), name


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
