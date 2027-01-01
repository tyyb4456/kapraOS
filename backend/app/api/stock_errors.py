"""The stock-shortage error, worded for the shopkeeper."""

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.product import Product, ProductVariant
from app.services.inventory import InsufficientStockError


async def out_of_stock(
    db: AsyncSession, shop_id: UUID, exc: InsufficientStockError
) -> HTTPException:
    """Say which product is short, by name instead of by id."""
    row = (await db.execute(
        select(Product.name, ProductVariant.unit)
        .join(ProductVariant, ProductVariant.product_id == Product.id)
        .where(ProductVariant.id == exc.variant_id, ProductVariant.shop_id == shop_id)
    )).first()
    if row is None:
        detail = str(exc)
    elif exc.available > 0:
        name, unit = row
        # Stock has three decimals: show 2.500 as 2.5 and 10.000 as 10.
        left = f"{exc.available:.3f}".rstrip("0").rstrip(".")
        detail = f"Only {left} {unit.value} of {name} in stock."
    else:
        detail = f"{row[0]} is out of stock."
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail
    )
