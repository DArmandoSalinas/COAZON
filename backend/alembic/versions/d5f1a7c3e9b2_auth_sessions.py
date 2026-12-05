"""revocable auth sessions

Revision ID: d5f1a7c3e9b2
Revises: c4e8a1b2d3f0
Create Date: 2026-12-04

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

import migration_helpers as mh  # idempotent: create_all may have built these first

revision: str = "d5f1a7c3e9b2"
down_revision: Union[str, Sequence[str], None] = "c4e8a1b2d3f0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    mh.create_table(
        "auth_sessions",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("refresh_hash", sa.String(length=64), nullable=False),
        sa.Column("prev_refresh_hash", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.String(length=24), nullable=False, server_default=""),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    mh.create_index("ix_auth_sessions_refresh_hash", "auth_sessions", ["refresh_hash"], unique=True)
    mh.create_index("ix_auth_sessions_prev_refresh_hash", "auth_sessions", ["prev_refresh_hash"])


def downgrade() -> None:
    op.drop_index("ix_auth_sessions_prev_refresh_hash", table_name="auth_sessions")
    op.drop_index("ix_auth_sessions_refresh_hash", table_name="auth_sessions")
    op.drop_index("ix_auth_sessions_user_id", table_name="auth_sessions")
    op.drop_table("auth_sessions")
