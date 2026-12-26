"""Payment settlement endpoints.

    GET    /payments/{payment_id}   read one settlement (tenant-scoped)
    DELETE /payments/{payment_id}   void a Khata settlement

Voiding a payment removes its CUSTOMER_PAYMENT / SUPPLIER_PAYMENT ledger
group, rolls its amount back out of the allocated sale/purchase
(`paid_amount` and sale `status`), then deletes the row. Unallocated Khata
payments simply disappear from the statement; allocated ones re-open the
invoice's due. Till payments created inside `POST /sales` are ordinary
payments too - voiding one only adjusts the ledger and the sale cache, it
never restocks inventory (use the sale void / returns workflow for that).

The shop is always resolved server-side (see `app.api.dependencies`), so a
payment id from another tenant returns 404.
"""

import uuid
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, status
from sqlalchemy import select

from app.api.dependencies import DbSession, Owner, ShopId
from app.cache import service as cache_service
from app.models.payment import Payment
from app.models.purchase import Purchase
from app.models.sale import Sale, SaleStatus
from app.services import accounting as accounting_service

router = APIRouter(prefix="/payments", tags=["payments"])

PaymentId = Annotated[uuid.UUID, Path(description="Payment to void.")]


@router.get("/{payment_id}")
async def read_payment(
    payment_id: PaymentId,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> dict:
    payment = (await db.execute(
        select(Payment).where(Payment.id == payment_id, Payment.shop_id == shop_id)
    )).scalar_one_or_none()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    return {
        "id": str(payment.id),
        "shop_id": str(payment.shop_id),
        "customer_id": str(payment.customer_id) if payment.customer_id else None,
        "supplier_id": str(payment.supplier_id) if payment.supplier_id else None,
        "sale_id": str(payment.sale_id) if payment.sale_id else None,
        "purchase_id": str(payment.purchase_id) if payment.purchase_id else None,
        "amount": str(payment.amount),
        "method": payment.method.value,
        "reference": payment.reference,
        "created_at": payment.created_at.isoformat() if payment.created_at else None,
    }


@router.delete("/{payment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def void_payment(
    payment_id: PaymentId,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> None:
    # Lock the payment row first: two concurrent voids (or a void racing a
    # settlement) must serialize here, otherwise paid_amount could be
    # decremented twice while only one Payment row is ever removed. A losing
    # racer blocks, then re-reads and finds the row already deleted -> 404.
    payment = (await db.execute(
        select(Payment)
        .where(Payment.id == payment_id, Payment.shop_id == shop_id)
        .with_for_update()
    )).scalar_one_or_none()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")

    # Capture Khata owners before the row disappears (post-commit invalidation).
    void_customer_id = payment.customer_id
    void_supplier_id = payment.supplier_id

    # Roll the allocation back out of the linked document first, so the
    # cached paid_amount never drifts from the remaining Payment rows. The
    # document row is locked too, so the decrement can't race a concurrent
    # settlement against the same sale/purchase.
    voided_sale: Sale | None = None
    if payment.sale_id is not None:
        voided_sale = sale = (await db.execute(
            select(Sale)
            .where(Sale.id == payment.sale_id, Sale.shop_id == shop_id)
            .with_for_update()
        )).scalar_one_or_none()
        if sale is not None:
            sale.paid_amount = max(
                Decimal("0"), sale.paid_amount - payment.amount
            )
            if sale.status in (SaleStatus.COMPLETED, SaleStatus.PARTIAL):
                sale.status = (
                    SaleStatus.COMPLETED
                    if sale.paid_amount >= sale.total
                    else SaleStatus.PARTIAL
                )
    if payment.purchase_id is not None:
        purchase = (await db.execute(
            select(Purchase)
            .where(
                Purchase.id == payment.purchase_id, Purchase.shop_id == shop_id
            )
            .with_for_update()
        )).scalar_one_or_none()
        if purchase is not None:
            purchase.paid_amount = max(
                Decimal("0"), purchase.paid_amount - payment.amount
            )

    await accounting_service.reverse_postings(
        db,
        shop_id=shop_id,
        reference_id=payment.id,
        description="Reversal: payment deleted",
    )
    await db.delete(payment)
    await db.flush()
    if voided_sale is not None:
        # A payment taken at the counter has no ledger group of its own: it is
        # part of the sale's. Re-post so that amount moves from cash to due.
        # For a separately posted khata payment this changes nothing.
        await accounting_service.post_sale(db, sale=voided_sale, replace=True)
    await db.commit()
    await cache_service.after_payment_void_committed(
        shop_id, customer_id=void_customer_id, supplier_id=void_supplier_id
    )
