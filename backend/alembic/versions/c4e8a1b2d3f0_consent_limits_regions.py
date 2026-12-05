"""consent, region, and user-set limits

Revision ID: c4e8a1b2d3f0
Revises: a762584f3328
Create Date: 2026-12-04

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

import migration_helpers as mh  # idempotent: create_all may have built these first

revision: str = "c4e8a1b2d3f0"
down_revision: Union[str, Sequence[str], None] = "a762584f3328"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    mh.add_column("users", sa.Column("country", sa.String(length=2), nullable=True))
    mh.add_column("users", sa.Column("locale", sa.String(length=8), nullable=False, server_default="es"))
    mh.add_column("users", sa.Column("disclaimer_acknowledged_at", sa.DateTime(timezone=True), nullable=True))
    mh.add_column("users", sa.Column("hide_med_names", sa.Boolean(), nullable=False, server_default=sa.true()))

    mh.create_table(
        "consent_records",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("doc_type", sa.String(length=40), nullable=False),
        sa.Column("doc_version", sa.String(length=32), nullable=False),
        sa.Column("doc_sha256", sa.String(length=64), nullable=False),
        sa.Column("action", sa.String(length=16), nullable=False),
        sa.Column("method", sa.String(length=64), nullable=False),
        sa.Column("country", sa.String(length=2), nullable=False),
        sa.Column("ip", sa.String(length=64), nullable=False),
        sa.Column("user_agent", sa.String(length=300), nullable=False),
        sa.Column("app_version", sa.String(length=32), nullable=False),
        sa.Column("platform", sa.String(length=24), nullable=False),
        sa.Column("locale", sa.String(length=8), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_consent_records_user_id", "consent_records", ["user_id"])

    mh.create_table(
        "metric_limits",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("metric_key", sa.String(length=40), nullable=False),
        sa.Column("unit", sa.String(length=24), nullable=False),
        sa.Column("lower", sa.Float(), nullable=True),
        sa.Column("upper", sa.Float(), nullable=True),
        sa.Column("delta_max", sa.Float(), nullable=True),
        sa.Column("window_days", sa.Integer(), nullable=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_metric_limits_user_id", "metric_limits", ["user_id"])

    mh.create_table(
        "limit_confirmations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("snapshot", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_limit_confirmations_user_id", "limit_confirmations", ["user_id"])

    mh.create_table(
        "privacy_requests",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("request_type", sa.String(length=24), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_privacy_requests_user_id", "privacy_requests", ["user_id"])

    mh.create_table(
        "deletion_receipts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id_hash", sa.String(length=64), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_deletion_receipts_user_id_hash", "deletion_receipts", ["user_id_hash"])

    mh.create_table(
        "region_waitlist",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("country", sa.String(length=2), nullable=False),
        sa.Column("locale", sa.String(length=8), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    mh.create_index("ix_region_waitlist_email", "region_waitlist", ["email"])


def downgrade() -> None:
    op.drop_index("ix_region_waitlist_email", table_name="region_waitlist")
    op.drop_table("region_waitlist")
    op.drop_index("ix_deletion_receipts_user_id_hash", table_name="deletion_receipts")
    op.drop_table("deletion_receipts")
    op.drop_index("ix_privacy_requests_user_id", table_name="privacy_requests")
    op.drop_table("privacy_requests")
    op.drop_index("ix_limit_confirmations_user_id", table_name="limit_confirmations")
    op.drop_table("limit_confirmations")
    op.drop_index("ix_metric_limits_user_id", table_name="metric_limits")
    op.drop_table("metric_limits")
    op.drop_index("ix_consent_records_user_id", table_name="consent_records")
    op.drop_table("consent_records")
    op.drop_column("users", "hide_med_names")
    op.drop_column("users", "disclaimer_acknowledged_at")
    op.drop_column("users", "locale")
    op.drop_column("users", "country")
