"""shared rate-limit counters and per account+IP login backoff

Revision ID: e7a2b4c6d8f1
Revises: d5f1a7c3e9b2
Create Date: 2026-12-04

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

import migration_helpers as mh  # idempotent: create_all may have built these first

revision: str = "e7a2b4c6d8f1"
down_revision: Union[str, Sequence[str], None] = "d5f1a7c3e9b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    mh.create_table(
        "rate_limit_hits",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("bucket", sa.String(length=64), nullable=False),
        sa.Column("at", sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_rate_limit_hits_bucket", "rate_limit_hits", ["bucket"])
    mh.create_index("ix_rate_limit_hits_at", "rate_limit_hits", ["at"])

    mh.create_table(
        "login_guards",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("scope", sa.String(length=32), nullable=False),
        sa.Column("subject_hash", sa.String(length=64), nullable=False),
        sa.Column("ip_hash", sa.String(length=64), nullable=False),
        sa.Column("failures", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("window_started_at", sa.Float(), nullable=False, server_default="0"),
        sa.Column("blocked_until", sa.Float(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("scope", "subject_hash", "ip_hash", name="uq_login_guard"),
    )


def downgrade() -> None:
    op.drop_table("login_guards")
    op.drop_index("ix_rate_limit_hits_at", table_name="rate_limit_hits")
    op.drop_index("ix_rate_limit_hits_bucket", table_name="rate_limit_hits")
    op.drop_table("rate_limit_hits")
