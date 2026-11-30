"""drop stored presence

Drop profiles.is_online and profiles.last_seen_at. No code ever wrote them:
presence lives in memory in the WebSocket layer (docs/presence-contract.md),
so the columns only returned a constant false and null. Part of #16.

Revision ID: 9e4d2a6f1c83
Revises: 5b7b1c7e545c
Create Date: 2026-11-30 15:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9e4d2a6f1c83'
down_revision: Union[str, Sequence[str], None] = '5b7b1c7e545c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Drop the two presence columns nothing writes."""
    op.drop_column("profiles", "last_seen_at")
    op.drop_column("profiles", "is_online")


def downgrade() -> None:
    """Recreate them as they were: is_online false by default, last_seen_at nullable."""
    op.add_column("profiles", sa.Column("is_online", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.add_column("profiles", sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True))
