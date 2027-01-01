"""Purchase endpoints (Step 3).

Create and list purchases. Delegates to `app.services.purchases.create_purchase()`.
"""

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import DbSession, Owner, ShopId
from app.api.stock_errors import out_of_stock
from app.cache import keys as cache_keys
from app.cache import service as cache_service
from app.models.purchase import Purchase, PurchaseItem
from app.models.supplier import Supplier
from app.schemas.purchases import (
    CreatePurchaseRequest,
    PurchaseItemResponse,
    PurchaseListItemResponse,
    PurchaseResponse,
    UpdatePurchaseRequest,
)
from app.schemas.returns import (
    CreatePurchaseReturnRequest,
    PurchaseReturnResponse,
    PurchaseReturnWithRemainingResponse,
)
from app.services import payables as payables_service
from app.services import purchases as purchases_service
from app.services import returns as returns_service
from app.services.inventory import InsufficientStockError
from app.services.purchases import (
    DuplicatePurchaseItemError,
    EmptyPurchaseError,
    InvalidPurchaseItemError,
    InvalidPurchaseTotalsError,
    PurchaseNotFoundError,
    SupplierNotFoundError,
    VariantNotFoundError,
)
from app.services.returns import (
    EmptyReturnError,
    ExceedsRemainingQuantityError,
    InvalidReturnQuantityError,
)
from app.services.returns import (
    PurchaseItemNotFoundError as ReturnPurchaseItemNotFoundError,
)
from app.services.returns import (
    PurchaseNotFoundError as ReturnPurchaseNotFoundError,
)

router = APIRouter(prefix="/purchases", tags=["purchases"])


def _not_found(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


def _unprocessable(exc: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
    )


@router.post("", response_model=PurchaseResponse, status_code=status.HTTP_201_CREATED)
async def create_purchase(
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    body: CreatePurchaseRequest,
) -> PurchaseResponse:
    try:
        items = [
            purchases_service.PurchaseItemInput(
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_cost=item.unit_cost,
            )
            for item in body.items
        ]
        purchase = await purchases_service.create_purchase(
            db,
            shop_id=shop_id,
            supplier_id=body.supplier_id,
            items=items,
            invoice_number=body.invoice_number,
            discount=body.discount,
            paid_amount=body.paid_amount,
        )
        if body.payment is not None:
            # Same transaction: the bill and its payment are saved together or
            # not at all.
            await payables_service.record_supplier_payment(
                db,
                shop_id=shop_id,
                supplier_id=body.supplier_id,
                purchase_id=purchase.id,
                amount=body.payment.amount,
                method=body.payment.method,
            )
    except payables_service.PaymentExceedsPurchaseDueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The amount paid is more than this bill.",
        ) from exc
    except payables_service.PaymentExceedsOutstandingError as exc:
        # Possible when the supplier already owes the shop, e.g. after returns.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "You owe this supplier less than that, because of money they "
                "already owe you. Enter a smaller amount."
            ),
        ) from exc
    except SupplierNotFoundError as exc:
        raise _not_found(exc) from exc
    except VariantNotFoundError as exc:
        raise _not_found(exc) from exc
    except (EmptyPurchaseError, InvalidPurchaseItemError, InvalidPurchaseTotalsError, DuplicatePurchaseItemError) as exc:
        raise _unprocessable(exc) from exc
    except IntegrityError:
        # The per-shop invoice-number unique index can lose a race between
        # two concurrent creates (or a caller-supplied duplicate): a clean
        # 409 beats an unhandled 500.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The purchase conflicts with existing data (a duplicate invoice number is the usual cause). Reload and retry.",
        ) from None

    await db.commit()

    # Purchase mutates the supplier Khata, stock and summaries: evict after commit.
    await cache_service.after_purchase_committed(
        shop_id,
        supplier_id=purchase.supplier_id,
        variant_ids=[item.variant_id for item in body.items],
    )

    # Eagerly load items to avoid greenlet issues with model_validate
    items = (await db.execute(
        select(PurchaseItem).where(PurchaseItem.purchase_id == purchase.id)
    )).scalars().all()

    # Fresh purchase has no returns yet.
    return PurchaseResponse(
        id=purchase.id,
        supplier_id=purchase.supplier_id,
        invoice_number=purchase.invoice_number,
        subtotal=purchase.subtotal,
        discount=purchase.discount,
        total=purchase.total,
        paid_amount=purchase.paid_amount,
        due_amount=purchase.due_amount,
        shop_id=purchase.shop_id,
        created_at=purchase.created_at,
        items=[
            PurchaseItemResponse(
                id=item.id,
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_cost=item.unit_cost,
                total=item.total,
            )
            for item in items
        ],
        returned_total=Decimal("0.00"),
        net_total=Decimal(purchase.total),
        returns_count=0,
    )


@router.get("", response_model=list[PurchaseListItemResponse])
async def list_purchases(
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    supplier_id: UUID | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
    unpaid: bool = False,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[PurchaseListItemResponse]:
    term = (search or "").strip()
    cache_key = cache_keys.purchase_list_key(
        shop_id,
        supplier_id=str(supplier_id) if supplier_id is not None else None,
        start=start_date.isoformat() if start_date is not None else None,
        end=end_date.isoformat() if end_date is not None else None,
        limit=limit,
        offset=offset,
        search=term or None,
        unpaid=unpaid,
    )
    cached = await cache_service.get_json(cache_key)
    if isinstance(cached, list):
        try:
            return [PurchaseListItemResponse.model_validate(row) for row in cached]
        except Exception:  # noqa: BLE001 — stale payload degrades to a miss
            pass
    stmt = (
        select(Purchase, Supplier.name)
        .join(Supplier, Purchase.supplier_id == Supplier.id, isouter=True)
        .where(Purchase.shop_id == shop_id)
    )
    if supplier_id is not None:
        stmt = stmt.where(Purchase.supplier_id == supplier_id)
    if start_date is not None:
        stmt = stmt.where(Purchase.created_at >= start_date)
    if end_date is not None:
        stmt = stmt.where(Purchase.created_at <= end_date)
    if term:
        stmt = stmt.where(
            or_(
                Purchase.invoice_number.icontains(term, autoescape=True),
                Supplier.name.icontains(term, autoescape=True),
            )
        )
    if unpaid:
        open_bills = payables_service.khata_due_by_purchase(shop_id)
        stmt = stmt.where(Purchase.id.in_(select(open_bills.c.purchase_id)))
    stmt = stmt.order_by(Purchase.created_at.desc(), Purchase.id)
    stmt = stmt.offset(offset).limit(limit)
    results = (await db.execute(stmt)).all()

    purchase_ids = [p.id for p, _ in results]

    khata_due: dict[UUID, Decimal] = {}
    if purchase_ids:
        open_bills = payables_service.khata_due_by_purchase(
            shop_id, supplier_ids={p.supplier_id for p, _ in results}
        )
        due_rows = await db.execute(
            select(open_bills.c.purchase_id, open_bills.c.due).where(
                open_bills.c.purchase_id.in_(purchase_ids)
            )
        )
        khata_due = {purchase_id: due for purchase_id, due in due_rows}

    items_count_by_purchase: dict = {}
    if purchase_ids:
        count_rows = (await db.execute(
            select(PurchaseItem.purchase_id, func.count(PurchaseItem.id))
            .where(PurchaseItem.purchase_id.in_(purchase_ids))
            .group_by(PurchaseItem.purchase_id)
        )).all()
        items_count_by_purchase = {row[0]: int(row[1]) for row in count_rows}

    returns_total_by_purchase: dict = {}
    returns_count_by_purchase: dict = {}
    if purchase_ids:
        from app.models.returns import PurchaseReturn

        return_rows = (await db.execute(
            select(
                PurchaseReturn.purchase_id,
                func.coalesce(func.sum(PurchaseReturn.total_amount), 0),
                func.count(PurchaseReturn.id),
            )
            .where(
                PurchaseReturn.shop_id == shop_id,
                PurchaseReturn.purchase_id.in_(purchase_ids),
            )
            .group_by(PurchaseReturn.purchase_id)
        )).all()
        for row in return_rows:
            returns_total_by_purchase[row[0]] = Decimal(str(row[1]))
            returns_count_by_purchase[row[0]] = int(row[2])

    purchases = []
    for purchase, supplier_name in results:
        item_count = items_count_by_purchase.get(purchase.id, 0)
        # Fall back to per-row count only if batch missed (should not happen).
        if purchase.id not in items_count_by_purchase:
            item_count = (
                await db.execute(
                    select(func.count(PurchaseItem.id)).where(
                        PurchaseItem.purchase_id == purchase.id
                    )
                )
            ).scalar() or 0

        returned_total = returns_total_by_purchase.get(purchase.id, Decimal("0.00"))
        net_total = Decimal(purchase.total) - Decimal(returned_total)

        purchases.append(
            PurchaseListItemResponse(
                id=purchase.id,
                shop_id=purchase.shop_id,
                order_number=purchase.invoice_number,
                supplier_id=purchase.supplier_id,
                supplier_name=supplier_name,
                status="received",
                total_amount=purchase.total,
                discount=purchase.discount,
                paid_amount=purchase.paid_amount,
                khata_due=khata_due.get(purchase.id, Decimal("0.00")),
                items_count=item_count,
                created_at=purchase.created_at,
                returned_total=returned_total,
                net_total=net_total,
                returns_count=returns_count_by_purchase.get(purchase.id, 0),
            )
        )
    await cache_service.set_json(
        cache_key,
        [r.model_dump(mode="json") for r in purchases],
        cache_service.TTL_PURCHASE_SECONDS,
    )
    return purchases


@router.get("/{purchase_id}", response_model=PurchaseResponse)
async def get_purchase(
    purchase_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> PurchaseResponse:
    purchase = await db.get(Purchase, purchase_id)
    if purchase is None or purchase.shop_id != shop_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found")

    # Eagerly load items to avoid greenlet issues with model_validate
    items = (await db.execute(
        select(PurchaseItem).where(PurchaseItem.purchase_id == purchase.id)
    )).scalars().all()

    from app.models.returns import PurchaseReturn

    return_row = (await db.execute(
        select(
            func.coalesce(func.sum(PurchaseReturn.total_amount), 0),
            func.count(PurchaseReturn.id),
        ).where(
            PurchaseReturn.shop_id == shop_id,
            PurchaseReturn.purchase_id == purchase.id,
        )
    )).one()
    returned_total = Decimal(str(return_row[0]))

    return PurchaseResponse(
        id=purchase.id,
        supplier_id=purchase.supplier_id,
        invoice_number=purchase.invoice_number,
        subtotal=purchase.subtotal,
        discount=purchase.discount,
        total=purchase.total,
        paid_amount=purchase.paid_amount,
        due_amount=purchase.due_amount,
        shop_id=purchase.shop_id,
        created_at=purchase.created_at,
        items=[
            PurchaseItemResponse(
                id=item.id,
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_cost=item.unit_cost,
                total=item.total,
            )
            for item in items
        ],
        returned_total=returned_total,
        net_total=Decimal(purchase.total) - returned_total,
        returns_count=int(return_row[1]),
    )


def _purchase_to_response(
    purchase: Purchase,
    items: list[PurchaseItem],
    *,
    returned_total: Decimal | None = None,
    returns_count: int = 0,
) -> PurchaseResponse:
    rt = Decimal("0.00") if returned_total is None else Decimal(returned_total)
    return PurchaseResponse(
        id=purchase.id,
        supplier_id=purchase.supplier_id,
        invoice_number=purchase.invoice_number,
        subtotal=purchase.subtotal,
        discount=purchase.discount,
        total=purchase.total,
        paid_amount=purchase.paid_amount,
        due_amount=purchase.due_amount,
        shop_id=purchase.shop_id,
        created_at=purchase.created_at,
        items=[
            PurchaseItemResponse(
                id=item.id,
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_cost=item.unit_cost,
                total=item.total,
            )
            for item in items
        ],
        returned_total=rt,
        net_total=Decimal(purchase.total) - rt,
        returns_count=returns_count,
    )


@router.patch("/{purchase_id}", response_model=PurchaseResponse)
async def update_purchase(
    purchase_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    body: UpdatePurchaseRequest,
) -> PurchaseResponse:
    fields_set = body.model_fields_set
    items = None
    if "items" in fields_set and body.items is not None:
        items = [
            purchases_service.PurchaseItemInput(
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_cost=item.unit_cost,
            )
            for item in body.items
        ]
    invoice_sentinel: object = ...
    if "invoice_number" in fields_set:
        invoice_sentinel = body.invoice_number
    # Capture the pre-edit supplier/variants too: an edit can re-point the
    # supplier (invalidation must cover the OLD supplier) and can remove
    # lines whose variant inventory keys would otherwise stay stale.
    previous = await db.get(Purchase, purchase_id)
    previous_supplier: UUID | None = None
    previous_variants: list[UUID] = []
    if previous is not None and previous.shop_id == shop_id:
        previous_supplier = previous.supplier_id
        previous_variants = list((await db.execute(
            select(PurchaseItem.variant_id).where(PurchaseItem.purchase_id == purchase_id)
        )).scalars().all())
    try:
        purchase = await purchases_service.update_purchase(
            db,
            shop_id=shop_id,
            purchase_id=purchase_id,
            items=items,
            supplier_id=body.supplier_id,
            invoice_number=invoice_sentinel,  # type: ignore[arg-type]
            discount=body.discount,
        )
    except PurchaseNotFoundError as exc:
        raise _not_found(exc) from exc
    except (SupplierNotFoundError, VariantNotFoundError) as exc:
        raise _not_found(exc) from exc
    except (
        EmptyPurchaseError,
        InvalidPurchaseItemError,
        InvalidPurchaseTotalsError,
        DuplicatePurchaseItemError,
        returns_service.PurchaseHasReturnsError,
    ) as exc:
        raise _unprocessable(exc) from exc
    except InsufficientStockError as exc:
        raise await out_of_stock(db, shop_id, exc) from exc
    await db.commit()
    rows = (await db.execute(
        select(PurchaseItem).where(PurchaseItem.purchase_id == purchase.id)
    )).scalars().all()
    # Evict BOTH sides of the change: an edit may have re-pointed the
    # supplier (old supplier's Khata/statement keys) and removed lines whose
    # variant inventory keys would otherwise stay stale.
    union_variants: list[UUID] = []
    seen_variants: set[UUID] = set()
    for vid in [*previous_variants, *[row.variant_id for row in rows]]:
        if vid not in seen_variants:
            seen_variants.add(vid)
            union_variants.append(vid)
    await cache_service.after_purchase_committed(
        shop_id,
        supplier_id=purchase.supplier_id,
        variant_ids=union_variants,
    )
    if previous_supplier is not None and previous_supplier != purchase.supplier_id:
        await cache_service.invalidate_supplier(shop_id, previous_supplier)
    return _purchase_to_response(purchase, list(rows))


@router.delete("/{purchase_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_purchase(
    purchase_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> None:
    doomed = await db.get(Purchase, purchase_id)
    doomed_supplier = doomed.supplier_id if doomed is not None and doomed.shop_id == shop_id else None
    doomed_variants: list[UUID] = []
    if doomed is not None and doomed.shop_id == shop_id:
        doomed_variants = list((await db.execute(
            select(PurchaseItem.variant_id).where(PurchaseItem.purchase_id == purchase_id)
        )).scalars().all())
    try:
        await purchases_service.delete_purchase(
            db, shop_id=shop_id, purchase_id=purchase_id
        )
    except PurchaseNotFoundError as exc:
        raise _not_found(exc) from exc
    except InsufficientStockError as exc:
        raise await out_of_stock(db, shop_id, exc) from exc
    except returns_service.PurchaseHasReturnsError as exc:
        raise _unprocessable(exc) from exc
    await db.commit()
    await cache_service.after_purchase_committed(
        shop_id, supplier_id=doomed_supplier, variant_ids=doomed_variants
    )


@router.post(
    "/{purchase_id}/returns",
    response_model=PurchaseReturnWithRemainingResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_purchase_return(
    purchase_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    body: CreatePurchaseReturnRequest,
) -> PurchaseReturnWithRemainingResponse:
    """Create a supplier return against a purchase (deterministic, auditable).

    The request carries only intent (which purchase item, how much); all
    costs, totals, inventory, payable and ledger effects are
    backend-authoritative.
    """

    try:
        purchase_return = await returns_service.create_purchase_return(
            db,
            shop_id=shop_id,
            purchase_id=purchase_id,
            lines=[
                returns_service.PurchaseReturnLineInput(
                    purchase_item_id=line.purchase_item_id,
                    quantity=line.quantity,
                )
                for line in body.lines
            ],
            notes=body.notes,
        )
    except ReturnPurchaseNotFoundError as exc:
        raise _not_found(exc) from exc
    except ReturnPurchaseItemNotFoundError as exc:
        raise _not_found(exc) from exc
    except (
        EmptyReturnError,
        InvalidReturnQuantityError,
        ExceedsRemainingQuantityError,
    ) as exc:
        raise _unprocessable(exc) from exc
    except InsufficientStockError as exc:
        raise await out_of_stock(db, shop_id, exc) from exc

    await db.commit()
    await db.refresh(purchase_return, attribute_names=["items"])
    remaining = await returns_service.get_remaining_purchase_quantities(
        db, shop_id=shop_id, purchase_id=purchase_id
    )
    purchase_row = await db.get(Purchase, purchase_id)
    return_supplier = purchase_row.supplier_id if purchase_row is not None else None
    return_variant_ids: list[UUID] = []
    if body.lines:
        wanted = {line.purchase_item_id for line in body.lines}
        item_rows = (await db.execute(
            select(PurchaseItem.id, PurchaseItem.variant_id).where(
                PurchaseItem.purchase_id == purchase_id,
                PurchaseItem.id.in_(wanted),
            )
        )).all()
        return_variant_ids = [row[1] for row in item_rows]
    await cache_service.after_supplier_return_committed(
        shop_id, supplier_id=return_supplier, variant_ids=return_variant_ids
    )
    response = PurchaseReturnResponse.model_validate(purchase_return)
    return PurchaseReturnWithRemainingResponse(
        **{
            "return": response,
            "remaining_quantities": {str(k): v for k, v in remaining.items()},
            "purchase_id": purchase_id,
            "total_return_amount": purchase_return.total_amount,
        }
    )


@router.get("/{purchase_id}/returns", response_model=list[PurchaseReturnResponse])
async def list_purchase_returns(
    purchase_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> list[PurchaseReturnResponse]:
    """List all supplier returns for a purchase (tenant-scoped, audit trail)."""

    from app.models.returns import PurchaseReturn

    purchase = await db.get(Purchase, purchase_id)
    if purchase is None or purchase.shop_id != shop_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Purchase not found"
        )

    rows = (
        await db.execute(
            select(PurchaseReturn)
            .where(
                PurchaseReturn.shop_id == shop_id,
                PurchaseReturn.purchase_id == purchase_id,
            )
            .order_by(PurchaseReturn.created_at.asc())
        )
    ).scalars().all()
    for row in rows:
        await db.refresh(row, attribute_names=["items"])
    return [PurchaseReturnResponse.model_validate(row) for row in rows]
