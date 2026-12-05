"""Release step: bring the database to the Alembic head, then exit 0.

Run before the API starts (see railway.json). Safe to run on every boot:

1. Takes a Postgres advisory lock so two replicas never migrate at once.
2. A database with app tables but no ``alembic_version`` was built by
   ``create_all``. It is checked against the baseline revision ``a762584f3328``
   (every baseline table must be there) and stamped at that revision. An empty
   database is left alone and migrated from the start.
3. If an upgrade is needed, every public table is first copied into a schema
   ``premigrate_<from>_<utc time>`` inside the same database (a quick snapshot
   to roll data back from; drop it once the release is verified).
4. ``alembic upgrade head``. The migrations after the baseline skip tables,
   columns and indexes that already exist.

Only table names and row counts are logged, never row contents.
"""
from __future__ import annotations

import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

HERE = Path(__file__).resolve().parent
BASELINE = "a762584f3328"
LOCK_KEY = 0x0C0A2011  # arbitrary, constant per app

log = logging.getLogger("coazon.release")
log.setLevel(logging.INFO)  # alembic.ini sets the root logger to WARN


def _config(url: str) -> Config:
    cfg = Config(str(HERE / "alembic.ini"))
    cfg.set_main_option("script_location", str(HERE / "alembic"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    cfg.attributes["sqlalchemy.url"] = url
    return cfg


def _baseline_tables(cfg: Config) -> set[str]:
    """Tables the baseline migration creates, read from its source."""
    import re

    script = ScriptDirectory.from_config(cfg).get_revision(BASELINE)
    src = Path(script.path).read_text()
    return set(re.findall(r"op\.create_table\(\s*['\"](\w+)['\"]", src))


def _snapshot(conn, tables: list[str], from_rev: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    schema = f"premigrate_{(from_rev or 'none')[:12]}_{stamp}"
    conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    for t in tables:
        conn.execute(text(f'CREATE TABLE "{schema}"."{t}" AS TABLE public."{t}"'))
    return schema


def run(url: str) -> str:
    cfg = _config(url)
    head = ScriptDirectory.from_config(cfg).get_current_head()
    engine = create_engine(url, pool_pre_ping=True)
    is_pg = engine.dialect.name == "postgresql"

    with engine.connect() as conn:
        if is_pg:
            conn.execute(text("SELECT pg_advisory_lock(:k)"), {"k": LOCK_KEY})
            conn.commit()
        try:
            insp = inspect(conn)
            tables = [t for t in insp.get_table_names() if t != "alembic_version"]
            current = MigrationContext.configure(conn).get_current_revision()
            if tables:
                counts = {t: conn.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in sorted(tables)}
                log.info("release: %d tables, users=%s, rows=%s", len(tables), counts.get("users"), sum(counts.values()))
            log.info("release: current=%s head=%s", current, head)

            if current is None and tables:
                missing = _baseline_tables(cfg) - set(tables)
                if missing:
                    raise SystemExit(f"release: unversioned database is missing baseline tables {sorted(missing)}; not stamping")
                conn.commit()
                command.stamp(cfg, BASELINE)
                current = BASELINE
                log.info("release: stamped create_all database at baseline %s", BASELINE)

            if current == head:
                log.info("release: already at head")
                return head

            if is_pg and tables:
                with engine.begin() as tx:
                    schema = _snapshot(tx, tables, current or "")
                log.info("release: snapshot of %d tables in schema %s", len(tables), schema)

            conn.commit()
            command.upgrade(cfg, "head")
            after = MigrationContext.configure(conn).get_current_revision()
            log.info("release: upgraded %s -> %s", current, after)
            if after != head:
                raise SystemExit(f"release: ended at {after}, expected {head}")
            return after
        finally:
            if is_pg:
                conn.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": LOCK_KEY})
                conn.commit()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
    sys.path.insert(0, str(HERE))
    from database import DATABASE_URL  # same resolution as the app (postgres:// fix, prod guards)

    run(DATABASE_URL)


if __name__ == "__main__":
    main()
