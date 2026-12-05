"""family / caregiver sharing: invites, shares, audit log

Revision ID: a9c4e6f1b3d5
Revises: f3b9d2c4a1e7
Create Date: 2026-12-05

Idempotent: boot runs create_all, which may have created these tables first.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a9c4e6f1b3d5"
down_revision: Union[str, Sequence[str], None] = "f3b9d2c4a1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has(name: str) -> bool:
    return name in sa.inspect(op.get_bind()).get_table_names()


def upgrade() -> None:
    if not _has("care_invites"):
        op.create_table(
            "care_invites",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("owner_id", sa.Integer(), nullable=False),
            sa.Column("code_hash", sa.String(length=64), nullable=False),
            sa.Column("scopes", sa.Text(), nullable=False),
            sa.Column("consent_version", sa.String(length=32), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_care_invites_owner_id", "care_invites", ["owner_id"])
        op.create_index("ix_care_invites_code_hash", "care_invites", ["code_hash"], unique=True)
    if not _has("care_shares"):
        op.create_table(
            "care_shares",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("owner_id", sa.Integer(), nullable=False),
            sa.Column("caregiver_id", sa.Integer(), nullable=False),
            sa.Column("scopes", sa.Text(), nullable=False),
            sa.Column("consent_version", sa.String(length=32), nullable=False),
            sa.Column("notify_missed", sa.Boolean(), nullable=False),
            sa.Column("notify_alerts", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("revoked_by", sa.String(length=12), nullable=False),
            sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["caregiver_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_care_shares_owner_id", "care_shares", ["owner_id"])
        op.create_index("ix_care_shares_caregiver_id", "care_shares", ["caregiver_id"])
    if not _has("care_audit_log"):
        op.create_table(
            "care_audit_log",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("owner_id", sa.Integer(), nullable=False),
            sa.Column("share_id", sa.Integer(), nullable=True),
            sa.Column("actor", sa.String(length=12), nullable=False),
            sa.Column("action", sa.String(length=32), nullable=False),
            sa.Column("detail", sa.String(length=200), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_care_audit_log_owner_id", "care_audit_log", ["owner_id"])
        op.create_index("ix_care_audit_log_share_id", "care_audit_log", ["share_id"])


def downgrade() -> None:
    for name in ("care_audit_log", "care_shares", "care_invites"):
        if _has(name):
            op.drop_table(name)
