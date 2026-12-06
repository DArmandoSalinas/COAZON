"""dose notes (1.1): what the person noticed around a dose

Revision ID: b7d3e5f9a2c1
Revises: a9c4e6f1b3d5
Create Date: 2026-12-05

Additive: one new table. Idempotent: boot runs create_all, which may have
created it first.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b7d3e5f9a2c1"
down_revision: Union[str, Sequence[str], None] = "a9c4e6f1b3d5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if "dose_notes" in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "dose_notes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("medication_id", sa.Integer(), nullable=False),
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=True),
        sa.Column("noted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("tags", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["medication_id"], ["medications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_dose_notes_user_id", "dose_notes", ["user_id"])
    op.create_index("ix_dose_notes_medication_id", "dose_notes", ["medication_id"])
    op.create_index("ix_dose_notes_noted_at", "dose_notes", ["noted_at"])


def downgrade() -> None:
    op.drop_table("dose_notes")
