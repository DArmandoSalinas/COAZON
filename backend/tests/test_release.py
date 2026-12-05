"""release.py: stamp a create_all database at the baseline, then upgrade to head."""
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

import release


def _url(tmp_path, name):
    return f"sqlite:///{tmp_path / name}"


def _head():
    return ScriptDirectory.from_config(release._config("sqlite://")).get_current_head()


def _version(url):
    with create_engine(url).connect() as c:
        return c.execute(text("SELECT version_num FROM alembic_version")).scalar()


def test_fresh_database_goes_to_head(tmp_path):
    url = _url(tmp_path, "fresh.db")
    assert release.run(url) == _head()
    assert _version(url) == _head()
    assert "care_shares" in inspect(create_engine(url)).get_table_names()
    # second run is a no-op
    assert release.run(url) == _head()


def test_unversioned_create_all_database_is_stamped_then_upgraded(tmp_path):
    url = _url(tmp_path, "old.db")
    command.upgrade(release._config(url), release.BASELINE)
    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text("DROP TABLE alembic_version"))
        row = {}
        for col in inspect(c).get_columns("users"):
            if col["name"] == "id" or col["nullable"] or col.get("default") is not None:
                continue
            t = str(col["type"]).upper()
            row[col["name"]] = 0 if ("INT" in t or "FLOAT" in t or "BOOL" in t) else ("2026-01-01 00:00:00" if ("DATE" in t or "TIME" in t) else "x")
        row["email"] = "a@example.com"
        names = ", ".join(row)
        c.execute(text(f"INSERT INTO users ({names}) VALUES ({', '.join(':' + k for k in row)})"), row)
    assert release.run(url) == _head()
    cols = {c["name"] for c in inspect(create_engine(url)).get_columns("users")}
    assert {"country", "locale", "hide_med_names", "tracked_metrics", "weight_unit"} <= cols
    with create_engine(url).connect() as c:
        assert c.execute(text("SELECT count(*) FROM users")).scalar() == 1


def test_unversioned_database_missing_baseline_tables_is_not_stamped(tmp_path):
    url = _url(tmp_path, "odd.db")
    with create_engine(url).begin() as c:
        c.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
    with pytest.raises(SystemExit):
        release.run(url)
    assert "alembic_version" not in inspect(create_engine(url)).get_table_names()
