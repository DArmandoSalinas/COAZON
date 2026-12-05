"""Legal pages answer with and without the .html extension."""
DRAFT = "<!-- DRAFT: implemented to best practice; pending professional legal review -->"


def test_clean_and_html_urls(client):
    for doc in ("terms", "privacy", "share-consent"):
        clean = client.get(f"/legal/{doc}")
        html = client.get(f"/legal/{doc}.html")
        assert clean.status_code == 200 and html.status_code == 200, doc
        assert DRAFT in clean.text
        assert clean.text == html.text


def test_unknown_or_unsafe_legal_paths_404(client):
    assert client.get("/legal/nope").status_code == 404
    assert client.get("/legal/..%2Fmain").status_code == 404
    assert client.get("/legal/versions.json").status_code == 200
