"""Sales/POS endpoints (Step 4).

Create and list sales. The sale creation delegates to
`app.services.sales.create_sale()` which handles the full atomic
transaction: validate, build sale, take stock, record payments,
post ledger entries.
"""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.api.dependencies import CurrentUserDep, DbSession, Owner, ShopId
from app.api.stock_errors import out_of_stock
from app.cache import keys as cache_keys
from app.cache import service as cache_service
from app.models.customer import Customer
from app.models.payment import Payment, PaymentMethod
from app.models.product import Product, ProductVariant
from app.models.sale import Sale, SaleItem, SaleStatus
from app.models.user import UserRole
from app.schemas.returns import (
    CreateSaleReturnRequest,
    SaleReturnResponse,
    SaleReturnWithRemainingResponse,
)
from app.schemas.sales import (
    CreateSaleRequest,
    SaleListItemResponse,
    SaleResponse,
    SaleSummaryResponse,
    UpdateSaleRequest,
)
from app.services import receivables as receivables_service
from app.services import returns as returns_service
from app.services import sales as sales_service
from app.services.inventory import InsufficientStockError
from app.services.returns import (
    EmptyReturnError,
    ExceedsRemainingQuantityError,
    InvalidReturnQuantityError,
    SaleNotReturnableError,
)
from app.services.returns import (
    SaleItemNotFoundError as ReturnSaleItemNotFoundError,
)
from app.services.returns import (
    SaleNotFoundError as ReturnSaleNotFoundError,
)
from app.services.sales import (
    CustomerNotFoundError,
    DuplicateSaleItemError,
    EmptySaleError,
    InvalidSaleItemError,
    InvalidSaleTotalsError,
    SaleNotEditableError,
    SaleNotFoundError,
    ShopNotFoundError,
    VariantNotFoundError,
)

from app.shop_time import day_end, day_start, shop_now

router = APIRouter(prefix="/sales", tags=["sales"])


def _not_found(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


def _unprocessable(exc: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
    )


@router.post("", response_model=SaleResponse, status_code=status.HTTP_201_CREATED)
async def create_sale(
    shop_id: ShopId,
    current_user: CurrentUserDep,
    db: DbSession,
    body: CreateSaleRequest,
) -> SaleResponse:
    try:
        items = [
            sales_service.SaleItemInput(
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_price=item.unit_price,
                discount=item.discount,
            )
            for item in body.items
        ]
        payments = [
            sales_service.PaymentInput(
                amount=p.amount,
                method=p.method,
                reference=p.reference,
            )
            for p in (body.payments or [])
        ]
        sale = await sales_service.create_sale(
            db,
            shop_id=shop_id,
            items=items,
            customer_id=body.customer_id,
            invoice_number=body.invoice_number,
            discount=body.discount,
            payments=payments if payments else None,
            created_by_user_id=current_user.id,
        )
    except ShopNotFoundError as exc:
        raise _not_found(exc) from exc
    except CustomerNotFoundError as exc:
        raise _not_found(exc) from exc
    except VariantNotFoundError as exc:
        raise _not_found(exc) from exc
    except (EmptySaleError, InvalidSaleItemError, InvalidSaleTotalsError, DuplicateSaleItemError) as exc:
        raise _unprocessable(exc) from exc
    except InsufficientStockError as exc:
        raise await out_of_stock(db, shop_id, exc) from exc
    except IntegrityError:
        # The per-shop invoice-number unique index can lose a race between
        # two concurrent creates (or a caller-supplied duplicate): a clean
        # 409 beats an unhandled 500.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The sale conflicts with existing data (a duplicate invoice number is the usual cause). Reload and retry.",
        ) from None

    response = SaleResponse.model_validate(sale)
    if sale.customer_id is not None:
        customer = await db.get(Customer, sale.customer_id)
        if customer:
            response.customer_name = customer.name
    # Fresh sale has no returns yet.
    response.returned_total = Decimal("0.00")
    response.net_total = Decimal(sale.total)
    response.returns_count = 0
    await db.commit()
    # Sale mutates Khata (optional customer), stock and summaries: evict
    # only after the commit succeeded.
    await cache_service.after_sale_committed(
        shop_id,
        customer_id=sale.customer_id,
        variant_ids=[item.variant_id for item in body.items],
    )
    return response


@router.get("", response_model=list[SaleListItemResponse])
async def list_sales(
    shop_id: ShopId,
    current_user: CurrentUserDep,
    db: DbSession,
    customer_id: UUID | None = None,
    status_filter: SaleStatus | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
    payment: PaymentMethod | Literal["khata"] | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[SaleListItemResponse]:
    # Owners see the shop's whole history. Employees (cashier/salesman) see
    # only sales they rang up; legacy rows with no attribution stay private
    # to the owner. The filter is server-derived, never a query parameter.
    author_filter: UUID | None = None
    term = (search or "").strip()
    if current_user.role != UserRole.OWNER:
        author_filter = current_user.id

    # Key includes every filter affecting the response.
    cache_key = cache_keys.sales_list_key(
        shop_id,
        customer_id=str(customer_id) if customer_id is not None else None,
        status=status_filter.value if status_filter is not None else None,
        start=start_date.isoformat() if start_date is not None else None,
        end=end_date.isoformat() if end_date is not None else None,
        limit=limit,
        offset=offset,
        created_by_user_id=str(author_filter) if author_filter else None,
        search=term or None,
        payment=payment.value if isinstance(payment, PaymentMethod) else payment,
    )
    cached = await cache_service.get_json(cache_key)
    if isinstance(cached, list):
        try:
            return [SaleListItemResponse.model_validate(row) for row in cached]
        except Exception:  # noqa: BLE001 — stale payload degrades to a miss
            pass
    stmt = select(Sale).where(Sale.shop_id == shop_id)
    if author_filter is not None:
        stmt = stmt.where(Sale.created_by_user_id == author_filter)
    if customer_id is not None:
        stmt = stmt.where(Sale.customer_id == customer_id)
    if status_filter is not None:
        stmt = stmt.where(Sale.status == status_filter)
    if start_date is not None:
        stmt = stmt.where(Sale.created_at >= start_date)
    if end_date is not None:
        stmt = stmt.where(Sale.created_at <= end_date)
    if term:
        stmt = stmt.outerjoin(Customer, Customer.id == Sale.customer_id).where(
            or_(
                Sale.invoice_number.icontains(term, autoescape=True),
                Customer.name.icontains(term, autoescape=True),
            )
        )
    if payment is not None:
        if payment == "khata":
            # Bills with money still to collect, part-paid ones included.
            unpaid = receivables_service.khata_due_by_sale(shop_id)
            stmt = stmt.where(Sale.id.in_(select(unpaid.c.sale_id)))
        else:
            stmt = stmt.where(
                select(Payment.id)
                .where(
                    Payment.sale_id == Sale.id,
                    Payment.shop_id == shop_id,
                    Payment.method == payment,
                )
                .exists()
            )
    stmt = stmt.order_by(Sale.created_at.desc(), Sale.id)
    stmt = stmt.offset(offset).limit(limit)
    sales = (await db.execute(stmt)).scalars().all()

    sale_ids = [s.id for s in sales]
    customer_ids = [s.customer_id for s in sales if s.customer_id is not None]

    customer_names = {}
    if customer_ids:
        customers = (await db.execute(
            select(Customer).where(Customer.id.in_(customer_ids))
        )).scalars().all()
        customer_names = {c.id: c.name for c in customers}

    payments_by_sale: dict[UUID, list[PaymentMethod]] = {}
    if sale_ids:
        payments = (await db.execute(
            select(Payment).where(
                Payment.sale_id.in_(sale_ids),
                Payment.shop_id == shop_id,
            ).order_by(Payment.created_at, Payment.id)
        )).scalars().all()
        for p in payments:
            methods = payments_by_sale.setdefault(p.sale_id, [])
            if p.method not in methods:
                methods.append(p.method)

    khata_due_by_sale: dict[UUID, Decimal] = {}
    if sale_ids:
        unpaid = receivables_service.khata_due_by_sale(shop_id, sale_ids=sale_ids)
        rows = await db.execute(
            select(unpaid.c.sale_id, unpaid.c.due).where(unpaid.c.sale_id.in_(sale_ids))
        )
        khata_due_by_sale = {sale_id: due for sale_id, due in rows}

    items_count_by_sale = {}
    if sale_ids:
        item_counts = (await db.execute(
            select(SaleItem.sale_id, func.count(SaleItem.id))
            .where(SaleItem.sale_id.in_(sale_ids))
            .group_by(SaleItem.sale_id)
        )).all()
        items_count_by_sale = {row[0]: row[1] for row in item_counts}

    returns_total_by_sale: dict = {}
    returns_count_by_sale: dict = {}
    if sale_ids:
        from app.models.returns import SaleReturn

        return_rows = (await db.execute(
            select(
                SaleReturn.sale_id,
                func.coalesce(func.sum(SaleReturn.total_amount), 0),
                func.count(SaleReturn.id),
            )
            .where(
                SaleReturn.shop_id == shop_id,
                SaleReturn.sale_id.in_(sale_ids),
            )
            .group_by(SaleReturn.sale_id)
        )).all()
        for row in return_rows:
            returns_total_by_sale[row[0]] = Decimal(str(row[1]))
            returns_count_by_sale[row[0]] = int(row[2])

    results = []
    for sale in sales:
        customer_name = customer_names.get(sale.customer_id) if sale.customer_id else None
        returned_total = returns_total_by_sale.get(sale.id, Decimal("0.00"))
        net_total = Decimal(sale.total) - Decimal(returned_total)
        results.append(SaleListItemResponse(
            id=sale.id,
            invoice_number=sale.invoice_number,
            customer_id=sale.customer_id,
            customer_name=customer_name,
            payment_method=next(iter(payments_by_sale.get(sale.id, [])), None),
            payment_methods=payments_by_sale.get(sale.id, []),
            subtotal=sale.subtotal,
            discount=sale.discount,
            total_amount=sale.total,
            paid_amount=sale.paid_amount,
            due_amount=sale.due_amount,
            khata_due=khata_due_by_sale.get(sale.id, Decimal("0.00")),
            items_count=items_count_by_sale.get(sale.id, 0),
            status=sale.status,
            shop_id=sale.shop_id,
            created_at=sale.created_at,
            returned_total=returned_total,
            net_total=net_total,
            returns_count=returns_count_by_sale.get(sale.id, 0),
        ))
    await cache_service.set_json(
        cache_key,
        [r.model_dump(mode="json") for r in results],
        cache_service.TTL_SALES_SECONDS,
    )
    return results


@router.get("/summary", response_model=SaleSummaryResponse)
async def sales_summary(
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> SaleSummaryResponse:
    cache_key = cache_keys.sales_summary_today_key(shop_id)
    cached = await cache_service.get_json(cache_key)
    if isinstance(cached, dict):
        try:
            return SaleSummaryResponse.model_validate(cached)
        except Exception:  # noqa: BLE001 — stale payload degrades to a miss
            pass
    today = day_start(shop_now().date())
    tomorrow = day_end(shop_now().date())
    total_row = (await db.execute(
        select(func.coalesce(func.sum(Sale.total), 0), func.count(Sale.id)).where(
            Sale.shop_id == shop_id,
            Sale.created_at >= today,
            Sale.created_at <= tomorrow,
            Sale.status.in_([SaleStatus.COMPLETED, SaleStatus.PARTIAL]),
        )
    )).one()
    from app.models.returns import SaleReturn

    returns_row = (await db.execute(
        select(
            func.coalesce(func.sum(SaleReturn.total_amount), 0),
            func.count(SaleReturn.id),
        ).where(
            SaleReturn.shop_id == shop_id,
            SaleReturn.created_at >= today,
            SaleReturn.created_at <= tomorrow,
        )
    )).one()
    gross = Decimal(str(total_row[0]))
    returns_total = Decimal(str(returns_row[0]))
    response = SaleSummaryResponse(
        today_sales=gross,
        today_sales_count=total_row[1],
        today_gross_profit=Decimal("0"),
        today_net_profit=Decimal("0"),
        today_returns_total=returns_total,
        today_returns_count=int(returns_row[1]),
        today_net_sales=gross - returns_total,
    )
    await cache_service.set_json(
        cache_key,
        response.model_dump(mode="json"),
        cache_service.TTL_SALES_SECONDS,
    )
    return response


@router.get("/{sale_id}", response_model=SaleResponse)
async def get_sale(
    sale_id: UUID,
    shop_id: ShopId,
    current_user: CurrentUserDep,
    db: DbSession,
) -> SaleResponse:
    # Eager-load items + customer: async sessions can't lazy-load inside
    # `model_validate` (raises MissingGreenlet). See traceback on
    # GET /sales/{id} -> SaleResponse.items.
    result = await db.execute(
        select(Sale)
        .where(Sale.id == sale_id, Sale.shop_id == shop_id)
        .options(selectinload(Sale.items), selectinload(Sale.customer))
    )
    sale = result.scalars().first()
    if sale is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sale not found")
    # Employees may only read the sales they authored (404 - no cross-shop or
    # cross-employee existence oracle).
    if (
        current_user.role != UserRole.OWNER
        and sale.created_by_user_id != current_user.id
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sale not found")
    response = SaleResponse.model_validate(sale)
    if sale.customer is not None:
        response.customer_name = sale.customer.name
    variants = (await db.execute(
        select(ProductVariant.id, ProductVariant.unit, Product.name)
        .join(Product, Product.id == ProductVariant.product_id)
        .where(
            ProductVariant.shop_id == shop_id,
            ProductVariant.id.in_([item.variant_id for item in response.items]),
        )
    )).all()
    names = {variant_id: (unit.value, name) for variant_id, unit, name in variants}
    for item in response.items:
        item.unit, item.product_name = names.get(item.variant_id, (None, None))
    from app.models.returns import SaleReturn

    return_row = (await db.execute(
        select(
            func.coalesce(func.sum(SaleReturn.total_amount), 0),
            func.count(SaleReturn.id),
        ).where(
            SaleReturn.shop_id == shop_id,
            SaleReturn.sale_id == sale.id,
        )
    )).one()
    returned_total = Decimal(str(return_row[0]))
    response.returned_total = returned_total
    response.net_total = Decimal(sale.total) - returned_total
    response.returns_count = int(return_row[1])
    unpaid = receivables_service.khata_due_by_sale(shop_id, sale_ids=[sale.id])
    response.khata_due = (await db.execute(
        select(unpaid.c.due).where(unpaid.c.sale_id == sale.id)
    )).scalar() or Decimal("0.00")
    return response


@router.patch("/{sale_id}", response_model=SaleResponse)
async def update_sale(
    sale_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    body: UpdateSaleRequest,
) -> SaleResponse:
    fields_set = body.model_fields_set
    items = None
    if "items" in fields_set and body.items is not None:
        items = [
            sales_service.SaleItemInput(
                variant_id=item.variant_id,
                quantity=item.quantity,
                unit_price=item.unit_price,
                discount=item.discount,
            )
            for item in body.items
        ]
    customer_sentinel: object = ...
    if "customer_id" in fields_set:
        customer_sentinel = body.customer_id
    invoice_sentinel: object = ...
    if "invoice_number" in fields_set:
        invoice_sentinel = body.invoice_number
    # Capture the pre-edit customer/variants too: an edit can re-point the
    # customer (invalidation must cover the OLD customer) and can restore
    # stock for removed variants (their inventory keys go stale otherwise).
    previous = await db.get(Sale, sale_id)
    previous_customer: UUID | None = None
    previous_variants: list[UUID] = []
    if previous is not None and previous.shop_id == shop_id:
        previous_customer = previous.customer_id
        previous_variants = list((await db.execute(
            select(SaleItem.variant_id).where(SaleItem.sale_id == sale_id)
        )).scalars().all())
    try:
        sale = await sales_service.update_sale(
            db,
            shop_id=shop_id,
            sale_id=sale_id,
            items=items,
            customer_id=customer_sentinel,  # type: ignore[arg-type]
            invoice_number=invoice_sentinel,  # type: ignore[arg-type]
            discount=body.discount,
        )
    except SaleNotFoundError as exc:
        raise _not_found(exc) from exc
    except (ShopNotFoundError, CustomerNotFoundError, VariantNotFoundError) as exc:
        raise _not_found(exc) from exc
    except (
        EmptySaleError,
        InvalidSaleItemError,
        InvalidSaleTotalsError,
        DuplicateSaleItemError,
        SaleNotEditableError,
        returns_service.SaleHasReturnsError,
    ) as exc:
        raise _unprocessable(exc) from exc
    except InsufficientStockError as exc:
        raise await out_of_stock(db, shop_id, exc) from exc
    await db.commit()
    await db.refresh(sale, attribute_names=["items", "payments"])
    response = SaleResponse.model_validate(sale)
    if sale.customer_id is not None:
        customer = await db.get(Customer, sale.customer_id)
        if customer:
            response.customer_name = customer.name
    # Edited sales have no returns by definition (edit is blocked when returns exist).
    response.returned_total = Decimal("0.00")
    response.net_total = Decimal(sale.total)
    response.returns_count = 0
    # Evict BOTH sides of the change: an edit may have re-pointed the
    # customer (old customer's Khata/statement keys) and restored stock for
    # removed variants (their inventory keys), not just the new values.
    union_variants: list[UUID] = []
    seen_variants: set[UUID] = set()
    for vid in [*previous_variants, *[line.variant_id for line in sale.items]]:
        if vid not in seen_variants:
            seen_variants.add(vid)
            union_variants.append(vid)
    await cache_service.after_sale_committed(
        shop_id,
        customer_id=sale.customer_id,
        variant_ids=union_variants,
    )
    if previous_customer is not None and previous_customer != sale.customer_id:
        await cache_service.invalidate_customer(shop_id, previous_customer)
    return response


@router.delete("/{sale_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sale(
    sale_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> None:
    # Capture the affected customer/variants *before* the void (the service
    # deletes the rows), so post-commit invalidation stays precise.
    doomed = await db.get(Sale, sale_id)
    doomed_customer = doomed.customer_id if doomed is not None and doomed.shop_id == shop_id else None
    doomed_variants: list[UUID] = []
    if doomed is not None and doomed.shop_id == shop_id:
        item_rows = (await db.execute(
            select(SaleItem.variant_id).where(SaleItem.sale_id == sale_id)
        )).scalars().all()
        doomed_variants = list(item_rows)
    try:
        await sales_service.delete_sale(db, shop_id=shop_id, sale_id=sale_id)
    except SaleNotFoundError as exc:
        raise _not_found(exc) from exc
    except InsufficientStockError as exc:
        raise _unprocessable(exc) from exc
    except returns_service.SaleHasReturnsError as exc:
        raise _unprocessable(exc) from exc
    await db.commit()
    await cache_service.after_sale_committed(
        shop_id, customer_id=doomed_customer, variant_ids=doomed_variants
    )


@router.post(
    "/{sale_id}/returns",
    response_model=SaleReturnWithRemainingResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_sale_return(
    sale_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
    body: CreateSaleReturnRequest,
) -> SaleReturnWithRemainingResponse:
    """Create a customer return against a sale (deterministic, auditable).

    The request carries only intent (which sale item, how much); all pricing,
    totals, inventory, receivable and ledger effects are backend-authoritative.
    """

    try:
        sale_return = await returns_service.create_sale_return(
            db,
            shop_id=shop_id,
            sale_id=sale_id,
            lines=[
                returns_service.SaleReturnLineInput(
                    sale_item_id=line.sale_item_id,
                    quantity=line.quantity,
                )
                for line in body.lines
            ],
            notes=body.notes,
        )
    except ReturnSaleNotFoundError as exc:
        raise _not_found(exc) from exc
    except ReturnSaleItemNotFoundError as exc:
        raise _not_found(exc) from exc
    except SaleNotReturnableError as exc:
        raise _unprocessable(exc) from exc
    except (
        EmptyReturnError,
        InvalidReturnQuantityError,
        ExceedsRemainingQuantityError,
    ) as exc:
        raise _unprocessable(exc) from exc

    await db.commit()
    await db.refresh(sale_return, attribute_names=["items"])
    remaining = await returns_service.get_remaining_sale_quantities(
        db, shop_id=shop_id, sale_id=sale_id
    )
    # Affected stock: variants of the returned lines; Khata: the sale's customer.
    sale_row = await db.get(Sale, sale_id)
    return_customer = sale_row.customer_id if sale_row is not None else None
    return_variant_ids: list[UUID] = []
    if body.lines:
        wanted = {line.sale_item_id for line in body.lines}
        item_rows = (await db.execute(
            select(SaleItem.id, SaleItem.variant_id).where(
                SaleItem.sale_id == sale_id, SaleItem.id.in_(wanted)
            )
        )).all()
        return_variant_ids = [row[1] for row in item_rows]
    await cache_service.after_customer_return_committed(
        shop_id, customer_id=return_customer, variant_ids=return_variant_ids
    )
    response = SaleReturnResponse.model_validate(sale_return)
    return SaleReturnWithRemainingResponse(
        **{
            "return": response,
            "remaining_quantities": {str(k): v for k, v in remaining.items()},
            "sale_id": sale_id,
            "total_return_amount": sale_return.total_amount,
            "ar_amount": sale_return.ar_amount,
            "cash_refund": sale_return.cash_refund,
        }
    )


@router.get("/{sale_id}/returns", response_model=list[SaleReturnResponse])
async def list_sale_returns(
    sale_id: UUID,
    owner: Owner,
    shop_id: ShopId,
    db: DbSession,
) -> list[SaleReturnResponse]:
    """List all customer returns for a sale (tenant-scoped, audit trail)."""

    from app.models.returns import SaleReturn

    sale = await db.get(Sale, sale_id)
    if sale is None or sale.shop_id != shop_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sale not found")

    rows = (
        await db.execute(
            select(SaleReturn)
            .where(SaleReturn.shop_id == shop_id, SaleReturn.sale_id == sale_id)
            .order_by(SaleReturn.created_at.asc())
        )
    ).scalars().all()
    for row in rows:
        await db.refresh(row, attribute_names=["items"])
    return [SaleReturnResponse.model_validate(row) for row in rows]
