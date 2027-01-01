"""Reporting service - read-only financial statements and dashboard (Step 9).

This module is the *only* reporting layer, and it is strictly read-only
(`step_9_description.md` sections 1 and 27): nothing here writes a report
snapshot, a daily/monthly balance or a dashboard cache, and nothing here adds
an accounting posting. Every figure is derived at query time from the existing
source-of-truth tables:

* Trial Balance  -> `accounts` + `ledger_entries`
* Profit & Loss  -> Revenue, COGS and Expenses, all from the ledger
* Balance Sheet  -> ASSET / LIABILITY / EQUITY account balances
* Dashboard      -> Sales / Purchases / Payments / Inventory aggregates, plus
                    the Step 6 and Step 7 shop-wide Khatas so reporting can
                    never drift from the receivables/payables services

After Step 10 the P&L is **fully ledger-derived**: Step 8 posts revenue, and
Step 10 posts COGS (from the historical `SaleItem.cost_price`) and expenses, so
`Revenue - COGS - Expenses = Net Profit` is assembled entirely from
`ledger_entries`. The historical `SaleItem.cost_price` is now only the *source*
used to create the COGS posting, never the reporting source.

Low stock uses the same rule as `GET /inventory?low_stock=true`, so the
dashboard count always matches that list.

Money is `Decimal` throughout, quantized to NUMERIC(14,2). Calendar days
follow the shop timezone (`app.shop_time`).
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.account import Account, AccountType
from app.models.inventory import Inventory
from app.models.ledger_entry import LedgerEntry
from app.models.payment import Payment
from app.models.product import ProductVariant
from app.models.purchase import Purchase
from app.models.sale import Sale
from app.services import payables as payables_service
from app.services import receivables as receivables_service
from app.services.accounting import COST_OF_GOODS_SOLD, _normal_balance
from app.services.receivables import QUALIFYING_SALE_STATUSES
from app.shop_time import day_start, in_shop_time, shop_now, shop_zone

_MONEY_SCALE = Decimal("0.01")
_ZERO = Decimal("0.00")


class ReportingError(Exception):
    """Base class for reporting-domain failures."""


class InvalidReportRangeError(ReportingError):
    """`start_date` is after `end_date`."""


@dataclass(frozen=True)
class TrialBalanceRow:
    """One account's period activity and closing balance."""

    account_id: uuid.UUID
    code: str
    name: str
    account_type: AccountType
    debit_total: Decimal
    credit_total: Decimal
    balance: Decimal
    closing_debit_total: Decimal
    closing_credit_total: Decimal
    closing_balance: Decimal


@dataclass(frozen=True)
class TrialBalance:
    """A trial balance: period activity plus closing balances.

    `debit_total` / `credit_total` / `balance` describe the selected period
    (all activity when no dates are given). `closing_*` describe everything up
    to `end_date`, so both interpretations are available and unambiguous.
    """

    start_date: datetime | None
    end_date: datetime | None
    rows: tuple[TrialBalanceRow, ...]
    total_debits: Decimal
    total_credits: Decimal
    total_closing_debits: Decimal
    total_closing_credits: Decimal
    is_balanced: bool


@dataclass(frozen=True)
class ProfitAndLoss:
    """Revenue, COGS, Gross Profit, Expenses and Net Profit for a period.

    Every figure is derived from the ledger: `revenue` from the REVENUE
    accounts, `cogs` from the Cost of Goods Sold account, and `expenses` from
    the remaining EXPENSE accounts (COGS excluded, so it is never counted
    twice). `expense_reporting_available` stays in the contract for
    compatibility and is now always `True`.
    """

    start_date: datetime | None
    end_date: datetime | None
    revenue: Decimal
    cogs: Decimal
    gross_profit: Decimal
    expenses: Decimal | None
    net_profit: Decimal | None
    expense_reporting_available: bool
    notes: tuple[str, ...]


@dataclass(frozen=True)
class BalanceSheetRow:
    """One balance-sheet account line."""

    account_id: uuid.UUID
    code: str
    name: str
    account_type: AccountType
    balance: Decimal


@dataclass(frozen=True)
class BalanceSheet:
    """Assets, liabilities and equity, with the accounting-equation check."""

    end_date: datetime | None
    rows: tuple[BalanceSheetRow, ...]
    total_assets: Decimal
    total_liabilities: Decimal
    accumulated_earnings: Decimal
    total_equity: Decimal
    total_liabilities_and_equity: Decimal
    difference: Decimal


@dataclass(frozen=True)
class DashboardSummary:
    """A business overview assembled from existing operational data."""

    as_of: datetime
    today_sales: Decimal
    today_sales_count: int
    today_returns_total: Decimal
    today_returns_count: int
    today_net_sales: Decimal
    today_payments_received: Decimal
    today_payment_count: int
    today_cash_refunds_total: Decimal
    today_ar_reduction_total: Decimal
    today_net_payments_received: Decimal
    today_purchases: Decimal
    today_purchase_count: int
    today_purchase_returns_total: Decimal
    today_purchase_returns_count: int
    today_net_purchases: Decimal
    today_cogs: Decimal
    today_gross_profit: Decimal
    today_expenses: Decimal
    today_net_profit: Decimal
    receivables_outstanding: Decimal
    payables_outstanding: Decimal
    inventory_quantity: Decimal
    inventory_estimated_value: Decimal
    low_stock_variant_count: int | None
    low_stock_available: bool
    notes: tuple[str, ...]


@dataclass(frozen=True)
class ExpenseLine:
    """One expense account's share of a period's expenses."""

    code: str
    name: str
    amount: Decimal


@dataclass(frozen=True)
class FinancialSummary:
    """Period P&L plus current Khata balances for the Reports page.

    `total_sales` / `total_cogs` / `gross_profit` / `total_expenses` /
    `net_profit` cover `[period_start, period_end]` and come straight from
    the ledger via :func:`get_profit_and_loss`, so this summary can never
    disagree with the Income Statement tab. `receivables` / `payables` are
    point-in-time Khata totals (not period-filtered) reused from the Step
    6/7 services, so they match Customer Khata / Supplier Khata exactly.
    """

    period_start: datetime | None
    period_end: datetime | None
    total_sales: Decimal
    total_cogs: Decimal
    gross_profit: Decimal
    total_expenses: Decimal
    #: What `total_expenses` is made of, largest first.
    expense_breakdown: tuple[ExpenseLine, ...]
    net_profit: Decimal
    receivables: Decimal
    payables: Decimal


def resolve_period_bounds(
    period: str | None, *, now: datetime | None = None
) -> tuple[datetime | None, datetime | None]:
    """Map a Reports-page period key to an inclusive ``(start, end)`` window.

    Supported keys (all in shop time, end is always ``now``):

    * ``today``      -> today's 00:00 to now
    * ``this_week``  -> Monday 00:00 to now
    * ``this_month`` -> 1st of month 00:00 to now
    * ``this_year``  -> Pakistan fiscal year (1 July 00:00) to now
    * ``all`` / ``None`` -> ``(None, None)`` (entire history)

    Unknown keys fall back to ``this_month`` so a stale client can never
    trigger a 422 - it just gets the default window.
    """

    if period is None or period == "all":
        return None, None

    current = in_shop_time(now) if now is not None else shop_now()
    today = current.date()

    if period == "today":
        return day_start(today), current
    if period == "this_week":
        return day_start(today - timedelta(days=today.weekday())), current
    if period == "this_year":
        # Pakistan fiscal year runs 1 July - 30 June.
        fiscal_start_year = (
            current.year if current.month >= 7 else current.year - 1
        )
        return day_start(date(fiscal_start_year, 7, 1)), current
    # Default: "this_month" (and any unknown key for forward-compat).
    return day_start(today.replace(day=1)), current


def _money(value: Decimal | int | None) -> Decimal:
    if value is None:
        return _ZERO
    return Decimal(value).quantize(_MONEY_SCALE, rounding=ROUND_HALF_UP)


def _validate_range(
    start_date: datetime | None, end_date: datetime | None
) -> None:
    if start_date is not None and end_date is not None and start_date > end_date:
        raise InvalidReportRangeError(
            f"start_date {start_date} is after end_date {end_date}"
        )


async def _load_accounts(
    session: AsyncSession, shop_id: uuid.UUID
) -> list[Account]:
    return list(
        (
            await session.execute(
                select(Account)
                .where(Account.shop_id == shop_id)
                .order_by(Account.code.asc())
            )
        ).scalars()
    )


async def _account_activity(
    session: AsyncSession,
    shop_id: uuid.UUID,
    start_date: datetime | None,
    end_date: datetime | None,
) -> dict[uuid.UUID, tuple[Decimal, Decimal]]:
    """Aggregate debits/credits per account in SQL, for the given window.

    Grouping in the database (rather than loading ledger rows) keeps a report
    cheap regardless of how much history a shop has.
    """

    statement = (
        select(
            LedgerEntry.account_id,
            func.coalesce(func.sum(LedgerEntry.debit), 0),
            func.coalesce(func.sum(LedgerEntry.credit), 0),
        )
        .where(LedgerEntry.shop_id == shop_id)
        .group_by(LedgerEntry.account_id)
    )
    if start_date is not None:
        statement = statement.where(LedgerEntry.created_at >= start_date)
    if end_date is not None:
        statement = statement.where(LedgerEntry.created_at <= end_date)

    rows = (await session.execute(statement)).all()
    return {row[0]: (_money(row[1]), _money(row[2])) for row in rows}


async def get_trial_balance(
    session: AsyncSession,
    *,
    shop_id: uuid.UUID,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> TrialBalance:
    """Derive a trial balance from `accounts` + `ledger_entries`.

    Both dates are inclusive. The period columns cover `[start_date,
    end_date]`; the closing columns cover everything up to `end_date`, so a
    caller never has to guess which accounting interpretation is in play.
    `is_balanced` is `total_debits == total_credits` for the period.
    """

    _validate_range(start_date, end_date)

    accounts = await _load_accounts(session, shop_id)
    period = await _account_activity(session, shop_id, start_date, end_date)
    closing = await _account_activity(session, shop_id, None, end_date)

    rows: list[TrialBalanceRow] = []
    total_debits = _ZERO
    total_credits = _ZERO
    total_closing_debits = _ZERO
    total_closing_credits = _ZERO

    for account in accounts:
        period_debit, period_credit = period.get(account.id, (_ZERO, _ZERO))
        closing_debit, closing_credit = closing.get(account.id, (_ZERO, _ZERO))

        total_debits += period_debit
        total_credits += period_credit
        total_closing_debits += closing_debit
        total_closing_credits += closing_credit

        rows.append(
            TrialBalanceRow(
                account_id=account.id,
                code=account.code,
                name=account.name,
                account_type=account.account_type,
                debit_total=period_debit,
                credit_total=period_credit,
                balance=_money(
                    _normal_balance(
                        account.account_type, period_debit, period_credit
                    )
                ),
                closing_debit_total=closing_debit,
                closing_credit_total=closing_credit,
                closing_balance=_money(
                    _normal_balance(
                        account.account_type, closing_debit, closing_credit
                    )
                ),
            )
        )

    total_debits = _money(total_debits)
    total_credits = _money(total_credits)
    return TrialBalance(
        start_date=start_date,
        end_date=end_date,
        rows=tuple(rows),
        total_debits=total_debits,
        total_credits=total_credits,
        total_closing_debits=_money(total_closing_debits),
        total_closing_credits=_money(total_closing_credits),
        is_balanced=total_debits == total_credits,
    )


async def _revenue_for_period(
    session: AsyncSession,
    shop_id: uuid.UUID,
    start_date: datetime | None,
    end_date: datetime | None,
) -> Decimal:
    """Credit activity of the ledger's REVENUE accounts, net of reversals."""

    statement = (
        select(
            func.coalesce(func.sum(LedgerEntry.credit), 0),
            func.coalesce(func.sum(LedgerEntry.debit), 0),
        )
        .select_from(LedgerEntry)
        .join(Account, Account.id == LedgerEntry.account_id)
        .where(
            LedgerEntry.shop_id == shop_id,
            Account.account_type == AccountType.REVENUE,
        )
    )
    if start_date is not None:
        statement = statement.where(LedgerEntry.created_at >= start_date)
    if end_date is not None:
        statement = statement.where(LedgerEntry.created_at <= end_date)

    row = (await session.execute(statement)).one()
    return _money(_money(row[0]) - _money(row[1]))


async def _expense_activity_for_period(
    session: AsyncSession,
    shop_id: uuid.UUID,
    start_date: datetime | None,
    end_date: datetime | None,
    *,
    include_cogs: bool,
) -> Decimal:
    """Debit activity of the ledger's EXPENSE accounts, net of reversals.

    `include_cogs` selects which half of the EXPENSE accounts participate:
    COGS reporting uses only the Cost of Goods Sold account, while expense
    reporting uses every *other* EXPENSE account - so the two figures never
    overlap and `Revenue - COGS - Expenses` is not double-counting.
    """

    statement = (
        select(
            func.coalesce(func.sum(LedgerEntry.debit), 0),
            func.coalesce(func.sum(LedgerEntry.credit), 0),
        )
        .select_from(LedgerEntry)
        .join(Account, Account.id == LedgerEntry.account_id)
        .where(
            LedgerEntry.shop_id == shop_id,
            Account.account_type == AccountType.EXPENSE,
        )
    )
    if include_cogs:
        statement = statement.where(Account.code == COST_OF_GOODS_SOLD)
    else:
        statement = statement.where(Account.code != COST_OF_GOODS_SOLD)
    if start_date is not None:
        statement = statement.where(LedgerEntry.created_at >= start_date)
    if end_date is not None:
        statement = statement.where(LedgerEntry.created_at <= end_date)

    row = (await session.execute(statement)).one()
    return _money(_money(row[0]) - _money(row[1]))


async def _expense_breakdown(
    session: AsyncSession,
    shop_id: uuid.UUID,
    start_date: datetime | None,
    end_date: datetime | None,
) -> tuple[ExpenseLine, ...]:
    """Operating expenses per account: the same rows `expenses` adds up."""

    amount = func.sum(LedgerEntry.debit) - func.sum(LedgerEntry.credit)
    statement = (
        select(Account.code, Account.name, amount)
        .select_from(LedgerEntry)
        .join(Account, Account.id == LedgerEntry.account_id)
        .where(
            LedgerEntry.shop_id == shop_id,
            Account.account_type == AccountType.EXPENSE,
            Account.code != COST_OF_GOODS_SOLD,
        )
        .group_by(Account.code, Account.name)
        .having(amount != 0)
        .order_by(amount.desc(), Account.code)
    )
    if start_date is not None:
        statement = statement.where(LedgerEntry.created_at >= start_date)
    if end_date is not None:
        statement = statement.where(LedgerEntry.created_at <= end_date)
    return tuple(
        ExpenseLine(code=code, name=name, amount=_money(total))
        for code, name, total in await session.execute(statement)
    )


async def get_profit_and_loss(
    session: AsyncSession,
    *,
    shop_id: uuid.UUID,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> ProfitAndLoss:
    """Revenue - COGS - Expenses = Net Profit, entirely from the ledger.

        Revenue     = credit activity of REVENUE accounts
        COGS        = debit activity of the Cost of Goods Sold account
        Expenses    = debit activity of every other EXPENSE account
        Gross Profit = Revenue - COGS
        Net Profit   = Gross Profit - Expenses

    All three are ledger-derived; the historical `SaleItem.cost_price` is only
    the source of the COGS *posting*, never the reporting source.
    """

    _validate_range(start_date, end_date)

    revenue = await _revenue_for_period(session, shop_id, start_date, end_date)
    cogs = await _expense_activity_for_period(
        session, shop_id, start_date, end_date, include_cogs=True
    )
    expenses = await _expense_activity_for_period(
        session, shop_id, start_date, end_date, include_cogs=False
    )
    gross_profit = _money(revenue - cogs)
    net_profit = _money(gross_profit - expenses)

    return ProfitAndLoss(
        start_date=start_date,
        end_date=end_date,
        revenue=revenue,
        cogs=cogs,
        gross_profit=gross_profit,
        expenses=expenses,
        net_profit=net_profit,
        expense_reporting_available=True,
        notes=(
            "Revenue is derived from the general ledger's REVENUE accounts.",
            "COGS is the ledger balance of the Cost of Goods Sold account; "
            "the posting was created from historical SaleItem.cost_price.",
            "Expenses are the ledger balance of the remaining EXPENSE "
            "accounts, so they never include COGS twice.",
        ),
    )


async def get_balance_sheet(
    session: AsyncSession,
    *,
    shop_id: uuid.UUID,
    end_date: datetime | None = None,
) -> BalanceSheet:
    """Assets, liabilities and equity from ledger account balances.

    Only ASSET / LIABILITY / EQUITY accounts appear as rows. V1 posts no
    closing entries, so all profit or loss up to `end_date` (REVENUE minus
    EXPENSE balances) is reported as `accumulated_earnings` and included in
    `total_equity`. `difference` is therefore a real check: anything other
    than zero means the ledger itself is out of balance.
    """

    accounts = await _load_accounts(session, shop_id)
    closing = await _account_activity(session, shop_id, None, end_date)

    rows: list[BalanceSheetRow] = []
    total_assets = _ZERO
    total_liabilities = _ZERO
    total_equity = _ZERO
    accumulated_earnings = _ZERO

    for account in accounts:
        debit, credit = closing.get(account.id, (_ZERO, _ZERO))
        if account.account_type in (AccountType.REVENUE, AccountType.EXPENSE):
            accumulated_earnings += _money(credit) - _money(debit)
            continue

        balance = _money(
            _normal_balance(account.account_type, debit, credit)
        )

        if account.account_type is AccountType.ASSET:
            total_assets += balance
        elif account.account_type is AccountType.LIABILITY:
            total_liabilities += balance
        else:
            total_equity += balance

        rows.append(
            BalanceSheetRow(
                account_id=account.id,
                code=account.code,
                name=account.name,
                account_type=account.account_type,
                balance=balance,
            )
        )

    total_assets = _money(total_assets)
    total_liabilities = _money(total_liabilities)
    accumulated_earnings = _money(accumulated_earnings)
    total_equity = _money(total_equity + accumulated_earnings)
    total_liabilities_and_equity = _money(total_liabilities + total_equity)

    return BalanceSheet(
        end_date=end_date,
        rows=tuple(rows),
        total_assets=total_assets,
        total_liabilities=total_liabilities,
        accumulated_earnings=accumulated_earnings,
        total_equity=total_equity,
        total_liabilities_and_equity=total_liabilities_and_equity,
        difference=_money(total_assets - total_liabilities_and_equity),
    )


async def get_dashboard_summary(
    session: AsyncSession, *, shop_id: uuid.UUID
) -> DashboardSummary:
    """Business overview for the current shop day.

    Read-only and derived: sales/purchases/payments come straight from the
    operational tables, receivables/payables reuse the Step 6/7 services, and
    inventory value is `quantity x weighted_average_cost`.
    """

    today = shop_now().date()
    start = day_start(today)
    end = day_start(today + timedelta(days=1))

    sales_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(Sale.total), 0),
                func.count(Sale.id),
            ).where(
                Sale.shop_id == shop_id,
                Sale.status.in_(QUALIFYING_SALE_STATUSES),
                Sale.created_at >= start,
                Sale.created_at < end,
            )
        )
    ).one()

    # Profit uses ledger revenue, like the P&L. Correcting an older sale today
    # reverses its revenue and its cost today; mixing ledger cost with the
    # sales table would count only half of that correction.
    revenue_today = await _revenue_for_period(session, shop_id, start, end)
    cogs_today = await _expense_activity_for_period(
        session, shop_id, start, end, include_cogs=True
    )
    expenses_today = await _expense_activity_for_period(
        session, shop_id, start, end, include_cogs=False
    )

    payments_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(Payment.amount), 0),
                func.count(Payment.id),
            ).where(
                Payment.shop_id == shop_id,
                Payment.supplier_id.is_(None),
                Payment.purchase_id.is_(None),
                Payment.created_at >= start,
                Payment.created_at < end,
            )
        )
    ).one()

    purchases_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(Purchase.total), 0),
                func.count(Purchase.id),
            ).where(
                Purchase.shop_id == shop_id,
                Purchase.created_at >= start,
                Purchase.created_at < end,
            )
        )
    ).one()

    inventory_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(Inventory.quantity), 0),
                func.coalesce(
                    func.sum(
                        Inventory.quantity * Inventory.weighted_average_cost
                    ),
                    0,
                ),
            )
            .select_from(Inventory)
            .join(ProductVariant, ProductVariant.id == Inventory.variant_id)
            .where(ProductVariant.shop_id == shop_id)
        )
    ).one()

    # Same rule as GET /inventory?low_stock=true: at or below the reorder
    # level, or (when none is set) nothing sellable beyond a single unit.
    # Variants that never had stock count as zero.
    quantity = func.coalesce(Inventory.quantity, 0)
    reorder_level = func.coalesce(Inventory.reorder_level, 0)
    threshold = case(
        (reorder_level > 0, reorder_level),
        else_=func.coalesce(Inventory.reserved_quantity, 0) + 1,
    )
    low_stock_count = (
        await session.execute(
            select(func.count(ProductVariant.id))
            .select_from(ProductVariant)
            .outerjoin(Inventory, Inventory.variant_id == ProductVariant.id)
            .where(ProductVariant.shop_id == shop_id, quantity <= threshold)
        )
    ).scalar_one()

    receivables = await receivables_service.get_total_outstanding(
        session, shop_id=shop_id
    )
    payables = await payables_service.get_total_outstanding(
        session, shop_id=shop_id
    )

    today_sales = _money(sales_row[0])

    # Returns created today (any original sale) reduce today's net sales.
    from app.models.returns import SaleReturn as _SaleReturn

    returns_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(_SaleReturn.total_amount), 0),
                func.coalesce(func.sum(_SaleReturn.cash_refund), 0),
                func.coalesce(func.sum(_SaleReturn.ar_amount), 0),
                func.count(_SaleReturn.id),
            ).where(
                _SaleReturn.shop_id == shop_id,
                _SaleReturn.created_at >= start,
                _SaleReturn.created_at < end,
            )
        )
    ).one()
    today_returns_total = _money(returns_row[0])
    today_cash_refunds_total = _money(returns_row[1])
    today_ar_reduction_total = _money(returns_row[2])
    today_returns_count = int(returns_row[3])
    today_net_sales = _money(today_sales - today_returns_total)
    # Cash actually kept today = collections - cash handed back.
    # AR reduction is NOT subtracted here (it reduces Khata, already
    # reflected in receivables_outstanding), but is exposed for the UI.
    today_payments_gross = _money(payments_row[0])
    today_net_payments_received = _money(today_payments_gross - today_cash_refunds_total)

    from app.models.returns import PurchaseReturn as _PurchaseReturn

    purchase_returns_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(_PurchaseReturn.total_amount), 0),
                func.count(_PurchaseReturn.id),
            ).where(
                _PurchaseReturn.shop_id == shop_id,
                _PurchaseReturn.created_at >= start,
                _PurchaseReturn.created_at < end,
            )
        )
    ).one()
    today_purchase_returns_total = _money(purchase_returns_row[0])
    today_purchase_returns_count = int(purchase_returns_row[1])
    today_purchases_gross = _money(purchases_row[0])
    today_net_purchases = _money(today_purchases_gross - today_purchase_returns_total)

    return DashboardSummary(
        as_of=shop_now(),
        today_sales=today_sales,
        today_sales_count=int(sales_row[1]),
        today_returns_total=today_returns_total,
        today_returns_count=today_returns_count,
        today_net_sales=today_net_sales,
        today_payments_received=today_payments_gross,
        today_payment_count=int(payments_row[1]),
        today_cash_refunds_total=today_cash_refunds_total,
        today_ar_reduction_total=today_ar_reduction_total,
        today_net_payments_received=today_net_payments_received,
        today_purchases=today_purchases_gross,
        today_purchase_count=int(purchases_row[1]),
        today_purchase_returns_total=today_purchase_returns_total,
        today_purchase_returns_count=today_purchase_returns_count,
        today_net_purchases=today_net_purchases,
        today_cogs=cogs_today,
        today_gross_profit=_money(revenue_today - cogs_today),
        today_expenses=expenses_today,
        today_net_profit=_money(revenue_today - cogs_today - expenses_today),
        receivables_outstanding=receivables,
        payables_outstanding=payables,
        inventory_quantity=Decimal(inventory_row[0]),
        inventory_estimated_value=_money(inventory_row[1]),
        low_stock_variant_count=int(low_stock_count),
        low_stock_available=True,
        notes=(
            f"Today is the current calendar day in {shop_zone().key}.",
            "Payments received counts all non-supplier payments, including "
            "POS sale payments.",
            "Profit is ledger-based: correcting an older document today "
            "changes today's profit, not today's sales.",
        ),
    )


async def get_financial_summary(
    session: AsyncSession,
    *,
    shop_id: uuid.UUID,
    period: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> FinancialSummary:
    """Period P&L plus Khata balances for the Reports page.

    Explicit ``start_date`` / ``end_date`` win when provided; otherwise the
    ``period`` key (``today`` / ``this_week`` / ``this_month`` / ``this_year``
    / ``all``) is resolved to a window via :func:`resolve_period_bounds`.
    P&L figures are ledger-derived through :func:`get_profit_and_loss` and
    Khata totals reuse the Step 6/7 services, so every number agrees with the
    dedicated reports and Khata pages.
    """

    if start_date is None and end_date is None:
        start_date, end_date = resolve_period_bounds(period or "this_month")
    _validate_range(start_date, end_date)

    pnl = await get_profit_and_loss(
        session, shop_id=shop_id, start_date=start_date, end_date=end_date
    )
    receivables = await receivables_service.get_total_outstanding(
        session, shop_id=shop_id
    )
    payables = await payables_service.get_total_outstanding(
        session, shop_id=shop_id
    )

    expenses = pnl.expenses if pnl.expenses is not None else _ZERO
    net_profit = pnl.net_profit if pnl.net_profit is not None else _ZERO

    return FinancialSummary(
        period_start=start_date,
        period_end=end_date,
        total_sales=pnl.revenue,
        total_cogs=pnl.cogs,
        gross_profit=pnl.gross_profit,
        total_expenses=expenses,
        expense_breakdown=await _expense_breakdown(
            session, shop_id, start_date, end_date
        ),
        net_profit=net_profit,
        receivables=receivables,
        payables=payables,
    )


@dataclass(frozen=True)
class TrendBucket:
    """One time bucket of ledger-derived P&L plus order counts."""

    bucket_start: datetime
    revenue: Decimal
    cogs: Decimal
    gross_profit: Decimal
    expenses: Decimal
    net_profit: Decimal
    sales_count: int
    sales_total: Decimal


@dataclass(frozen=True)
class SalesTrend:
    """Revenue/profit/order time series for the Analytics page.

    Money buckets come from the same ledger accounts as
    :func:`get_profit_and_loss` (REVENUE credits, COGS debits, remaining
    EXPENSE debits), so a trend summed across buckets always agrees with the
    P&L for the same window. Order counts come from qualifying sales.
    """

    start_date: datetime
    end_date: datetime
    granularity: str
    buckets: tuple[TrendBucket, ...]
    total_revenue: Decimal
    total_cogs: Decimal
    total_gross_profit: Decimal
    total_expenses: Decimal
    total_net_profit: Decimal
    total_sales_count: int


_MAX_TREND_DAYS = 400


def _resolve_trend_granularity(span_days: int, granularity: str | None) -> str:
    requested = (granularity or "auto").strip().lower()
    if requested == "auto":
        return "day" if span_days <= 62 else "week"
    if requested in ("day", "week", "month"):
        return requested
    raise InvalidReportRangeError(
        f"granularity {granularity!r} is not supported: "
        "expected day, week, month or auto"
    )


def _trend_bucket_starts(
    start: datetime, end: datetime, granularity: str
) -> list[datetime]:
    """Shop-time bucket boundaries covering `[start, end]` (shop-time input)."""

    if granularity == "day":
        current = day_start(start.date())
        step = timedelta(days=1)
        starts = []
        while current <= end:
            starts.append(current)
            current += step
        return starts
    if granularity == "week":
        monday = start.date() - timedelta(days=start.weekday())
        current = day_start(monday)
        starts = []
        while current <= end:
            starts.append(current)
            current += timedelta(days=7)
        return starts
    # month
    current = day_start(start.date().replace(day=1))
    starts = []
    while current <= end:
        starts.append(current)
        year, month = current.year, current.month
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
        current = day_start(date(year, month, 1))
    return starts


async def get_sales_trend(
    session: AsyncSession,
    *,
    shop_id: uuid.UUID,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    granularity: str | None = None,
) -> SalesTrend:
    """Bucketed revenue/COGS/expenses/profit plus order counts.

    Defaults to the last 30 shop days when no dates are given. Bucketing is
    done in shop time with ``date_trunc`` so every row lands in exactly one bucket;
    empty buckets are returned as zeros so charts never have gaps.
    """

    now = shop_now()
    zone = shop_zone()
    end = in_shop_time(end_date) if end_date is not None else now
    start = (
        in_shop_time(start_date)
        if start_date is not None
        else day_start(now.date() - timedelta(days=29))
    )
    _validate_range(start, end)
    if (end - start).days > _MAX_TREND_DAYS:
        raise InvalidReportRangeError(
            f"Trend window is too wide ({(end - start).days} days); "
            f"max is {_MAX_TREND_DAYS} days"
        )

    gran = _resolve_trend_granularity((end - start).days, granularity)
    bucket_starts = _trend_bucket_starts(start, end, gran)
    bucket_keys = {b: b for b in bucket_starts}

    # `created_at` is timestamptz; convert to a shop wall-clock timestamp
    # before truncating so buckets are stable regardless of DB timezone.
    bucket_expr = func.date_trunc(gran, func.timezone(zone.key, LedgerEntry.created_at))

    async def _money_by_bucket(
        account_filter,
        *,
        revenue_style: bool,
    ) -> dict[datetime, Decimal]:
        statement = (
            select(
                bucket_expr,
                func.coalesce(func.sum(LedgerEntry.credit), 0),
                func.coalesce(func.sum(LedgerEntry.debit), 0),
            )
            .select_from(LedgerEntry)
            .join(Account, Account.id == LedgerEntry.account_id)
            .where(
                LedgerEntry.shop_id == shop_id,
                LedgerEntry.created_at >= start,
                LedgerEntry.created_at <= end,
                account_filter,
            )
            .group_by(bucket_expr)
        )
        out: dict[datetime, Decimal] = {}
        for row in (await session.execute(statement)).all():
            naive, credit, debit = row[0], _money(row[1]), _money(row[2])
            key = naive.replace(tzinfo=zone)
            amount = _money(credit - debit) if revenue_style else _money(
                debit - credit
            )
            out[key] = amount
        return out

    revenue_map = await _money_by_bucket(
        Account.account_type == AccountType.REVENUE, revenue_style=True
    )
    cogs_map = await _money_by_bucket(
        (Account.account_type == AccountType.EXPENSE)
        & (Account.code == COST_OF_GOODS_SOLD),
        revenue_style=False,
    )
    expenses_map = await _money_by_bucket(
        (Account.account_type == AccountType.EXPENSE)
        & (Account.code != COST_OF_GOODS_SOLD),
        revenue_style=False,
    )

    # One shared expression object: Postgres matches SELECT and GROUP BY
    # positionally, and two separately-built `date_trunc` calls get distinct
    # bind params ($1 vs $6) which breaks the GROUP BY.
    sale_bucket_expr = func.date_trunc(gran, func.timezone(zone.key, Sale.created_at))
    sale_statement = (
        select(
            sale_bucket_expr,
            func.count(Sale.id),
            func.coalesce(func.sum(Sale.total), 0),
        )
        .where(
            Sale.shop_id == shop_id,
            Sale.status.in_(QUALIFYING_SALE_STATUSES),
            Sale.created_at >= start,
            Sale.created_at <= end,
        )
        .group_by(sale_bucket_expr)
    )
    sales_map: dict[datetime, tuple[int, Decimal]] = {}
    for row in (await session.execute(sale_statement)).all():
        key = row[0].replace(tzinfo=zone)
        sales_map[key] = (int(row[1]), _money(row[2]))

    buckets: list[TrendBucket] = []
    total_revenue = _ZERO
    total_cogs = _ZERO
    total_expenses = _ZERO
    total_sales_count = 0

    for bucket_start in bucket_starts:
        # Bucket starts are aligned backwards (midnight / Monday / 1st), so
        # every truncated key matches exactly one bucket; missing keys are
        # empty buckets (zeros, no chart gaps).
        revenue = revenue_map.get(bucket_start, _ZERO)
        cogs = cogs_map.get(bucket_start, _ZERO)
        expenses = expenses_map.get(bucket_start, _ZERO)
        count, sales_total = sales_map.get(bucket_start, (0, _ZERO))
        revenue, cogs, expenses = (
            _money(revenue),
            _money(cogs),
            _money(expenses),
        )
        sales_total = _money(sales_total)
        gross = _money(revenue - cogs)
        net = _money(gross - expenses)
        total_revenue += revenue
        total_cogs += cogs
        total_expenses += expenses
        total_sales_count += count
        buckets.append(
            TrendBucket(
                bucket_start=bucket_keys[bucket_start],
                revenue=revenue,
                cogs=cogs,
                gross_profit=gross,
                expenses=expenses,
                net_profit=net,
                sales_count=count,
                sales_total=sales_total,
            )
        )

    total_revenue, total_cogs, total_expenses = (
        _money(total_revenue),
        _money(total_cogs),
        _money(total_expenses),
    )
    total_gross = _money(total_revenue - total_cogs)
    return SalesTrend(
        start_date=start,
        end_date=end,
        granularity=gran,
        buckets=tuple(buckets),
        total_revenue=total_revenue,
        total_cogs=total_cogs,
        total_gross_profit=total_gross,
        total_expenses=total_expenses,
        total_net_profit=_money(total_gross - total_expenses),
        total_sales_count=total_sales_count,
    )