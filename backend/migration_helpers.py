"""Idempotent Alembic operations.

Production was first built by ``Base.metadata.create_all`` and boot still calls it,
so a table, column or index may already exist when a migration runs. These wrappers
skip what is already there, which makes ``alembic upgrade head`` safe to run on any
database that was stamped at the baseline.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op


def _insp():
    return sa.inspect(op.get_bind())


def has_table(name: str) -> bool:
    return name in _insp().get_table_names()


def has_column(table: str, column: str) -> bool:
    return has_table(table) and column in {c["name"] for c in _insp().get_columns(table)}


def has_index(table: str, name: str) -> bool:
    return has_table(table) and name in {i["name"] for i in _insp().get_indexes(table)}


def create_table(name: str, *cols, **kw) -> None:
    if not has_table(name):
        op.create_table(name, *cols, **kw)


def add_column(table: str, column: sa.Column) -> None:
    if not has_column(table, column.name):
        op.add_column(table, column)


def create_index(name: str, table: str, columns, **kw) -> None:
    if not has_index(table, name):
        op.create_index(name, table, columns, **kw)
