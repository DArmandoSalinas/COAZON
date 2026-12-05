"""Alembic environment for COAZON.

Uses the same DATABASE_URL resolution as `database.py` so local SQLite and
Railway Postgres both work. Migrations are generated against `models.Base`.
"""

from __future__ import annotations

import os
from logging.config import fileConfig

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import engine_from_config, pool

load_dotenv()

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

# Import models so metadata is fully populated.
import models  # noqa: F401, E402
from database import Base, DATABASE_URL  # noqa: E402

target_metadata = Base.metadata

# Prefer the live app URL over whatever is in alembic.ini.
# release.py passes its URL in config.attributes; "%" is escaped for configparser.
config.set_main_option("sqlalchemy.url", (config.attributes.get("sqlalchemy.url") or DATABASE_URL).replace("%", "%%"))


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
