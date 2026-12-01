"""drop unused columns

Drop users.is_verified, songs.metadata and songs.updated_at (#16 audit).
is_verified was always false: no email verification exists. metadata kept a
raw copy of the provider's track that nothing read. No code updates a song,
so updated_at always equalled created_at.

Revision ID: b6d1e8f4a2c7
Revises: 9e4d2a6f1c83
Create Date: 2026-12-01 17:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b6d1e8f4a2c7'
down_revision: Union[str, Sequence[str], None] = '9e4d2a6f1c83'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Drop the three columns nothing fills or reads."""
    op.drop_column("users", "is_verified")
    op.drop_column("songs", "metadata")
    op.drop_column("songs", "updated_at")


def downgrade() -> None:
    """Recreate them with their old defaults; old metadata payloads are not restored."""
    op.add_column("users", sa.Column("is_verified", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.add_column("songs", sa.Column("metadata", sa.JSON(), server_default=sa.text("'{}'"), nullable=False))
    op.add_column("songs", sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False))
