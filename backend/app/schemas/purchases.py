"""Response schemas for the purchases domain (Step 3).

These mirror the SQLAlchemy models in the purchases service.
"""

from datetime import datetime
from uuid import UUID
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.models.payment import PaymentMethod


class PurchaseItemResponse(BaseModel):
    """One line on a purchase."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    variant_id: UUID
    quantity: Decimal
    unit_cost: Decimal
    total: Decimal


class PurchaseResponse(BaseModel):
    """A full purchase with its lines."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    supplier_id: UUID
    invoice_number: str | None = None
    subtotal: Decimal
    discount: Decimal
    total: Decimal
    paid_amount: Decimal
    due_amount: Decimal
    shop_id: UUID
    created_at: datetime
    items: list[PurchaseItemResponse] = []
    # Return-aware totals: SUM(PurchaseReturn.total_amount) + net remainder.
    returned_total: Decimal = Decimal("0.00")
    net_total: Decimal | None = None
    returns_count: int = 0


class PurchaseListItemResponse(BaseModel):
    """Compact purchase for list views."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shop_id: UUID
    order_number: str | None = None
    supplier_id: UUID
    supplier_name: str | None = None
    status: str = "received"
    total_amount: Decimal
    # Exposed so edit flows can round-trip the stored discount instead of
    # silently zeroing it (the update endpoint replaces whatever is sent).
    discount: Decimal
    paid_amount: Decimal
    # What is left to pay today, after returns and the supplier's general
    # khata payments (oldest bill first).
    khata_due: Decimal
    items_count: int = 0
    created_at: datetime
    # Return-aware totals: returned = SUM returns, net = total - returned.
    returned_total: Decimal = Decimal("0.00")
    net_total: Decimal | None = None
    returns_count: int = 0


class PurchasePaymentRequest(BaseModel):
    """Money handed to the supplier while saving the purchase."""

    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    method: PaymentMethod


class CreatePurchaseRequest(BaseModel):
    supplier_id: UUID
    items: list["PurchaseLineRequest"]
    invoice_number: str | None = None
    discount: Decimal = 0
    # Only sets the number on the bill. To record money paid, use `payment`.
    paid_amount: Decimal = 0
    payment: PurchasePaymentRequest | None = None


class PurchaseLineRequest(BaseModel):
    variant_id: UUID
    quantity: float
    unit_cost: float


class UpdatePurchaseRequest(BaseModel):
    """Partial edit for a purchase - omitted keys are left alone.

    `items`, when present, fully replaces the purchase's lines. `supplier_id`
    re-points the purchase (allocated payments move with it). Payments are
    never edited here - use the Khata payment endpoints to settle or void
    them. Pass `invoice_number: null` explicitly to clear it.
    """

    supplier_id: UUID | None = None
    items: list["PurchaseLineRequest"] | None = None
    invoice_number: str | None = None
    discount: Decimal | None = None
