"""Edits and deletions append reversals; they never erase ledger history."""

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
import sqlalchemy as sa
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from test_reporting import (
    ShopFixture,
    _make_customer,
    _make_shop,
    _sale,
    _set_sale_date,
    _stock,
)

from app.models import Account, ExpenseCategory, LedgerEntry, PaymentMethod, Sale, User
from app.models.user import UserRole
from app.services import accounting as acc
from app.services.expenses import create_expense, delete_expense, update_expense
from app.services.purchases import PurchaseItemInput, delete_purchase, update_purchase
from app.services.receivables import record_customer_payment
from app.services.reporting import (
    get_balance_sheet,
    get_dashboard_summary,
    get_profit_and_loss,
)
from app.services.sales import PaymentInput, SaleItemInput, delete_sale, update_sale

LAST_MONTH = datetime.now(timezone.utc) - timedelta(days=40)
CUTOFF = datetime.now(timezone.utc) - timedelta(days=20)


async def _rows(session: AsyncSession, reference_id: uuid.UUID) -> list[LedgerEntry]:
    stmt = (
        sa.select(LedgerEntry)
        .where(LedgerEntry.reference_id == reference_id)
        .order_by(LedgerEntry.revision)
    )
    return list((await session.execute(stmt)).scalars())


async def _balances(session: AsyncSession, shop_id: uuid.UUID) -> dict[str, Decimal]:
    """Non-zero raw balances (debit minus credit) by account code."""
    stmt = (
        sa.select(Account.code, sa.func.sum(LedgerEntry.debit - LedgerEntry.credit))
        .join(LedgerEntry, LedgerEntry.account_id == Account.id)
        .where(LedgerEntry.shop_id == shop_id)
        .group_by(Account.code)
    )
    return {code: total for code, total in (await session.execute(stmt)).all() if total}


def _cash(amount: str) -> list[PaymentInput]:
    return [PaymentInput(amount=Decimal(amount), method=PaymentMethod.CASH)]


def _line(fixture: ShopFixture, quantity: str) -> list[SaleItemInput]:
    return [
        SaleItemInput(
            variant_id=fixture.variant.id,
            quantity=Decimal(quantity),
            unit_price=Decimal("1000"),
        )
    ]


async def _login(session: AsyncSession, shop_id: uuid.UUID) -> None:
    session.add(
        User(
            clerk_user_id="mock_clerk_id",
            shop_id=shop_id,
            name="Owner",
            email="owner@example.com",
            role=UserRole.OWNER,
        )
    )
    await session.flush()


@pytest.mark.asyncio
async def test_deleting_an_old_sale_keeps_that_periods_profit(
    db_session: AsyncSession,
) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id
    await _stock(db_session, fixture)
    before = await _balances(db_session, shop_id)
    sale = await _sale(db_session, fixture, payments=_cash("1000"))
    sale_id = sale.id
    await _set_sale_date(db_session, shop_id, sale, LAST_MONTH)

    await delete_sale(db_session, shop_id=shop_id, sale_id=sale_id)

    old = await get_profit_and_loss(db_session, shop_id=shop_id, end_date=CUTOFF)
    new = await get_profit_and_loss(db_session, shop_id=shop_id, start_date=CUTOFF)
    assert (old.revenue, old.net_profit) == (Decimal("1000.00"), Decimal("900.00"))
    assert (new.revenue, new.net_profit) == (Decimal("-1000.00"), Decimal("-900.00"))
    assert await _balances(db_session, shop_id) == before

    rows = await _rows(db_session, sale_id)
    assert [r.revision for r in rows] == [0, 0, 0, 0, 1, 1, 1, 1]
    assert all("deleted" in (r.description or "") for r in rows if r.is_reversal)

    # Today's dashboard profit agrees with the P&L.
    dashboard = await get_dashboard_summary(db_session, shop_id=shop_id)
    assert dashboard.today_gross_profit == Decimal("-900.00")

    # Repeating the reversal changes nothing.
    assert (
        await acc.reverse_postings(
            db_session, shop_id=shop_id, reference_id=sale_id, description="x"
        )
        == 0
    )


@pytest.mark.asyncio
async def test_editing_a_sale_reverses_then_reposts(db_session: AsyncSession) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id
    await _stock(db_session, fixture)
    customer = await _make_customer(db_session, shop_id)
    sale = await _sale(db_session, fixture, customer_id=customer.id)

    # No money moves: nothing is written.
    await update_sale(
        db_session, shop_id=shop_id, sale_id=sale.id, invoice_number="FIXED-1"
    )
    assert {r.revision for r in await _rows(db_session, sale.id)} == {0}

    for quantity in ("3", "2"):
        await update_sale(
            db_session, shop_id=shop_id, sale_id=sale.id, items=_line(fixture, quantity)
        )

    rows = await _rows(db_session, sale.id)
    assert {r.revision for r in rows} == {0, 1, 2, 3, 4}
    balances = await _balances(db_session, shop_id)
    assert balances[acc.ACCOUNTS_RECEIVABLE] == Decimal("2000.00")
    assert balances[acc.SALES_REVENUE] == Decimal("-2000.00")
    assert balances[acc.COST_OF_GOODS_SOLD] == Decimal("200.00")


@pytest.mark.asyncio
async def test_editing_after_a_khata_payment_does_not_double_count_cash(
    db_session: AsyncSession,
) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id
    await _stock(db_session, fixture)
    customer = await _make_customer(db_session, shop_id)
    sale = await _sale(
        db_session,
        fixture,
        quantity="2",
        customer_id=customer.id,
        payments=_cash("500"),
    )
    await record_customer_payment(
        db_session,
        shop_id=shop_id,
        customer_id=customer.id,
        sale_id=sale.id,
        amount=Decimal("300"),
        method=PaymentMethod.CASH,
    )
    await update_sale(
        db_session, shop_id=shop_id, sale_id=sale.id, items=_line(fixture, "3")
    )

    balances = await _balances(db_session, shop_id)
    assert balances[acc.CASH] == Decimal("800.00")
    assert balances[acc.ACCOUNTS_RECEIVABLE] == Decimal("2200.00")


@pytest.mark.asyncio
async def test_voiding_payments_moves_cash_back_to_receivable(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fixture = await _make_shop(api_session)
    shop_id = fixture.shop.id
    await _login(api_session, shop_id)
    await _stock(api_session, fixture)
    customer = await _make_customer(api_session, shop_id)
    sale = await _sale(
        api_session,
        fixture,
        customer_id=customer.id,
        payments=_cash("600"),
    )
    await api_session.refresh(sale, attribute_names=["payments"])
    counter_payment_id = sale.payments[0].id
    khata_payment = await record_customer_payment(
        api_session,
        shop_id=shop_id,
        customer_id=customer.id,
        sale_id=sale.id,
        amount=Decimal("100"),
        method=PaymentMethod.CASH,
    )

    for payment_id, cash in ((counter_payment_id, "100"), (khata_payment.id, "0")):
        response = await mocked_api_client.delete(f"/payments/{payment_id}")
        assert response.status_code == 204
        balances = await _balances(api_session, shop_id)
        assert balances.get(acc.CASH, Decimal(0)) == Decimal(cash)
        assert balances[acc.ACCOUNTS_RECEIVABLE] == Decimal(1000) - Decimal(cash)

    paid = await api_session.scalar(sa.select(Sale.paid_amount).where(Sale.id == sale.id))
    assert paid == Decimal("0.00")


@pytest.mark.asyncio
async def test_purchase_edit_and_delete_reverse(db_session: AsyncSession) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id
    purchase = await _stock(db_session, fixture, quantity="10")
    purchase_id = purchase.id
    await update_purchase(
        db_session,
        shop_id=shop_id,
        purchase_id=purchase_id,
        items=[
            PurchaseItemInput(
                variant_id=fixture.variant.id,
                quantity=Decimal("20"),
                unit_cost=Decimal("100"),
            )
        ],
    )
    assert (await _balances(db_session, shop_id))[acc.INVENTORY] == Decimal("2000.00")
    await delete_purchase(db_session, shop_id=shop_id, purchase_id=purchase_id)
    assert await _balances(db_session, shop_id) == {}
    assert {r.revision for r in await _rows(db_session, purchase_id)} == {0, 1, 2, 3}


@pytest.mark.asyncio
async def test_expense_edit_and_delete_reverse(db_session: AsyncSession) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id
    expense = await create_expense(
        db_session,
        shop_id=shop_id,
        category=ExpenseCategory.RENT,
        amount=Decimal("500"),
        payment_method=PaymentMethod.CASH,
    )
    expense_id = expense.id
    await update_expense(
        db_session, shop_id=shop_id, expense_id=expense_id, category="utilities"
    )
    assert await _balances(db_session, shop_id) == {
        acc.UTILITIES_EXPENSE: Decimal("500.00"),
        acc.CASH: Decimal("-500.00"),
    }
    await delete_expense(db_session, shop_id=shop_id, expense_id=expense_id)
    assert await _balances(db_session, shop_id) == {}
    sheet = await get_balance_sheet(db_session, shop_id=shop_id)
    assert sheet.difference == Decimal("0.00")


@pytest.mark.asyncio
async def test_an_expense_counts_on_its_own_date(db_session: AsyncSession) -> None:
    fixture = await _make_shop(db_session)
    shop_id = fixture.shop.id

    async def expenses() -> tuple[Decimal, Decimal]:
        """Expenses before and after the cutoff."""
        old = await get_profit_and_loss(db_session, shop_id=shop_id, end_date=CUTOFF)
        new = await get_profit_and_loss(db_session, shop_id=shop_id, start_date=CUTOFF)
        return old.expenses, new.expenses

    expense = await create_expense(
        db_session,
        shop_id=shop_id,
        category=ExpenseCategory.RENT,
        amount=Decimal("1000"),
        payment_method=PaymentMethod.CASH,
        expense_date=LAST_MONTH,
    )
    assert await expenses() == (1000, 0)

    async def edit(**change: object) -> None:
        await update_expense(
            db_session, shop_id=shop_id, expense_id=expense.id, **change  # type: ignore[arg-type]
        )

    await edit(amount=Decimal("1200"))
    assert await expenses() == (1200, 0)
    posted = len(await _rows(db_session, expense.id))
    await edit(expense_date=LAST_MONTH)  # the same date writes nothing
    assert len(await _rows(db_session, expense.id)) == posted

    await edit(expense_date=datetime.now(timezone.utc))
    assert await expenses() == (0, 1200)
    await edit(expense_date=LAST_MONTH)
    assert await expenses() == (1200, 0)

    await delete_expense(db_session, shop_id=shop_id, expense_id=expense.id)
    assert await expenses() == (0, 0)
    assert await _balances(db_session, shop_id) == {}
