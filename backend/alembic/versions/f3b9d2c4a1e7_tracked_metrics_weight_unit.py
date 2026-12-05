"""tracked metrics and weight display unit on users

Revision ID: f3b9d2c4a1e7
Revises: e7a2b4c6d8f1
Create Date: 2026-12-05

Idempotent: main._ensure_user_profile_columns may already have added the
columns if the new build booted before this migration ran.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f3b9d2c4a1e7"
down_revision: Union[str, Sequence[str], None] = "e7a2b4c6d8f1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _columns() -> set[str]:
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns("users")}


def upgrade() -> None:
    have = _columns()
    if "tracked_metrics" not in have:
        op.add_column(
            "users",
            sa.Column("tracked_metrics", sa.Text(), nullable=True, server_default='["blood_pressure"]'),
        )
    if "weight_unit" not in have:
        op.add_column(
            "users",
            sa.Column("weight_unit", sa.String(length=4), nullable=True, server_default=""),
        )


def downgrade() -> None:
    have = _columns()
    with op.batch_alter_table("users") as batch:
        if "weight_unit" in have:
            batch.drop_column("weight_unit")
        if "tracked_metrics" in have:
            batch.drop_column("tracked_metrics")
