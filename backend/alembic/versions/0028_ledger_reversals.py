"""keep ledger history: reversals instead of deletes

Edits and deletions used to erase the ledger lines of a document. They now
stay, and are cancelled by an opposite entry. `revision` numbers the versions
of one posting group: even = a posting, odd = the reversal of the one before.

Revision ID: 0028
Revises: 0027
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0028"
down_revision: str | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UNIQUE = "uq_ledger_entries_reference_account"


def upgrade() -> None:
    op.add_column(
        "ledger_entries",
        sa.Column("revision", sa.Integer(), server_default="0", nullable=False),
    )
    op.create_check_constraint(
        "ck_ledger_entries_revision_non_negative", "ledger_entries", "revision >= 0"
    )
    op.drop_constraint(_UNIQUE, "ledger_entries", type_="unique")
    op.create_unique_constraint(
        _UNIQUE,
        "ledger_entries",
        ["shop_id", "reference_type", "reference_id", "account_id", "revision"],
    )


def downgrade() -> None:
    # The old schema holds one version per group. Keep the current posting
    # and drop history: a reversed group nets to zero, so balances are equal.
    op.execute(
        """
        DELETE FROM ledger_entries AS e
        USING (
            SELECT shop_id, reference_type, reference_id, MAX(revision) AS latest
            FROM ledger_entries
            GROUP BY shop_id, reference_type, reference_id
        ) AS g
        WHERE e.shop_id = g.shop_id
          AND e.reference_type = g.reference_type
          AND e.reference_id = g.reference_id
          AND (g.latest % 2 = 1 OR e.revision < g.latest)
        """
    )
    op.drop_constraint(_UNIQUE, "ledger_entries", type_="unique")
    op.create_unique_constraint(
        _UNIQUE,
        "ledger_entries",
        ["shop_id", "reference_type", "reference_id", "account_id"],
    )
    op.drop_constraint(
        "ck_ledger_entries_revision_non_negative", "ledger_entries", type_="check"
    )
    op.drop_column("ledger_entries", "revision")
