"""Date expense postings on the expense's own date.

Reports used to count an expense on the day it was typed in. New postings use
`expense_date`; this moves the existing ones, so old and new months follow the
same rule. Amounts and balances do not change.

Revision ID: 0029
Revises: 0028
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0029"
down_revision: Union[str, Sequence[str], None] = "0028"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Edited expenses move whole, reversals included, so each group still nets
    # out on one day. Deleted expenses have no row left and stay as they are.
    op.execute(
        """
        UPDATE ledger_entries AS entry
        SET created_at = expense.expense_date
        FROM expenses AS expense
        WHERE entry.reference_type = 'EXPENSE'
          AND entry.reference_id = expense.id
          AND entry.shop_id = expense.shop_id
          AND entry.created_at <> expense.expense_date
        """
    )


def downgrade() -> None:
    """The day each expense was typed in is not kept, so there is no way back."""
