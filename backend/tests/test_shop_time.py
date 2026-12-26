"""Calendar days follow the shop timezone, not UTC."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from test_ledger_reversals import _login
from test_reporting import (
    _make_customer,
    _make_shop,
    _sale,
    _set_sale_date,
    _stock,
)

from app.ai.agent import build_master_agent
from app.config import Settings
from app.services import reporting
from app.shop_time import day_end, day_start, in_shop_time, shop_now

# 1:30 am on 1 October in Karachi is still 30 September in UTC.
AFTER_MIDNIGHT = datetime(2026, 9, 30, 20, 30, tzinfo=timezone.utc)


def test_day_boundaries_are_karachi_midnights() -> None:
    assert day_start(date(2026, 10, 1)) == datetime(2026, 9, 30, 19, tzinfo=timezone.utc)
    assert day_end(date(2026, 10, 1)) < day_start(date(2026, 10, 2))
    assert in_shop_time(datetime(2026, 10, 1)) == day_start(date(2026, 10, 1))


@pytest.mark.parametrize(
    ("period", "first_day"),
    [
        ("today", date(2026, 10, 1)),
        ("this_week", date(2026, 9, 28)),
        ("this_month", date(2026, 10, 1)),
        ("this_year", date(2026, 7, 1)),
    ],
)
def test_report_periods_start_on_shop_days(period: str, first_day: date) -> None:
    start, end = reporting.resolve_period_bounds(period, now=AFTER_MIDNIGHT)
    assert start == day_start(first_day)
    assert end == AFTER_MIDNIGHT


def test_unknown_timezone_is_rejected_at_startup() -> None:
    with pytest.raises(ValidationError, match="unknown timezone"):
        Settings(database_url="postgresql+asyncpg://x", shop_timezone="Asia/Karachy")


@pytest.mark.asyncio
async def test_dashboard_and_trend_use_the_shop_day(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    fx = await _make_shop(db_session)
    await _stock(db_session, fx)
    monkeypatch.setattr(reporting, "shop_now", lambda: in_shop_time(AFTER_MIDNIGHT))
    before = await _sale(db_session, fx)
    after = await _sale(db_session, fx)
    midnight = day_start(date(2026, 10, 1))
    await _set_sale_date(db_session, fx.shop.id, before, midnight - timedelta(minutes=10))
    await _set_sale_date(db_session, fx.shop.id, after, midnight + timedelta(minutes=10))

    dashboard = await reporting.get_dashboard_summary(db_session, shop_id=fx.shop.id)
    assert dashboard.today_sales_count == 1
    assert dashboard.today_sales == Decimal(after.total)

    trend = await reporting.get_sales_trend(db_session, shop_id=fx.shop.id)
    assert len(trend.buckets) == 30
    counts = {
        in_shop_time(b.bucket_start).date(): b.sales_count
        for b in trend.buckets
        if b.sales_count
    }
    assert counts == {date(2026, 9, 30): 1, date(2026, 10, 1): 1}


def test_ai_is_told_the_shop_date(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, str] = {}
    monkeypatch.setattr(
        "deepagents.create_deep_agent", lambda **kw: seen.update(p=kw["system_prompt"])
    )
    build_master_agent(model=object(), include_hitl_demo=False)
    assert f"Current date in the shop: {shop_now():%A %Y-%m-%d}." in seen["p"]


@pytest.mark.asyncio
async def test_lists_search_the_whole_history(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    purchase = await _stock(api_session, fx)
    customer = await _make_customer(api_session, fx.shop.id)
    old = await _sale(api_session, fx, customer_id=customer.id)
    walk_in = await _sale(api_session, fx)
    await _set_sale_date(api_session, fx.shop.id, old, AFTER_MIDNIGHT)

    async def ids(path: str, **params: str) -> list[str]:
        response = await mocked_api_client.get(path, params=params)
        assert response.status_code == 200, response.text
        return [row["id"] for row in response.json()]

    assert await ids("/sales", limit="1") == [str(walk_in.id)]
    assert await ids("/sales", limit="1", offset="1") == [str(old.id)]
    assert await ids("/sales", search=customer.name.upper()) == [str(old.id)]
    assert await ids("/sales", search=walk_in.invoice_number or "") == [str(walk_in.id)]
    assert await ids("/sales", search="%") == []
    october_first = {
        "start_date": day_start(date(2026, 10, 1)).isoformat(),
        "end_date": day_end(date(2026, 10, 1)).isoformat(),
    }
    assert await ids("/sales", **october_first) == [str(old.id)]
    assert await ids("/purchases", search=fx.supplier.name[:4]) == [str(purchase.id)]
    assert await ids("/purchases", search="no such supplier") == []
