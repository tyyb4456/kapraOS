"""Bill dues, purchase payments and stock corrections stay true to the books."""

from datetime import timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from test_ledger_reversals import _login
from test_reporting import _make_customer, _make_shop, _sale, _stock

from app.cache import cached_reads
from app.services import accounting, reporting


@pytest.mark.asyncio
async def test_purchase_payment_reaches_the_bill_and_the_khata(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    supplier = f"/suppliers/{fx.supplier.id}"

    async def buy(amount: str | None) -> tuple[int, dict]:
        body: dict = {
            "supplier_id": str(fx.supplier.id),
            "items": [{"variant_id": str(fx.variant.id), "quantity": 10, "unit_cost": 100}],
        }
        if amount is not None:
            body["payment"] = {"amount": amount, "method": "cash"}
        response = await mocked_api_client.post("/purchases", json=body)
        return response.status_code, response.json()

    code, bill = await buy("400")
    assert code == 201, bill
    (row,) = (await mocked_api_client.get("/purchases")).json()
    assert Decimal(row["khata_due"]) == 600
    balance = (await mocked_api_client.get(f"{supplier}/balance")).json()
    assert Decimal(balance["outstanding_balance"]) == 600

    code, error = await buy("1500")
    assert (code, error["detail"]) == (422, "The amount paid is more than this bill.")
    assert (await buy("0"))[0] == 422


@pytest.mark.asyncio
async def test_supplier_payments_and_credit_clear_the_oldest_bills_first(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    old = await _stock(api_session, fx, quantity="10")
    new = await _stock(api_session, fx, quantity="10")
    old.created_at = new.created_at - timedelta(days=3)
    await api_session.flush()
    old_id, new_id = str(old.id), str(new.id)

    async def left(**params: str) -> dict[str, Decimal]:
        response = await mocked_api_client.get("/purchases", params=params)
        assert response.status_code == 200, response.text
        return {row["id"]: Decimal(row["khata_due"]) for row in response.json()}

    async def pay(amount: str, purchase_id: str | None = None) -> None:
        response = await mocked_api_client.post(
            f"/suppliers/{fx.supplier.id}/payments",
            json={"amount": amount, "method": "cash", "purchase_id": purchase_id},
        )
        assert response.status_code in (200, 201), response.text

    assert await left() == {old_id: 1000, new_id: 1000}
    await pay("300")
    assert await left() == {old_id: 700, new_id: 1000}

    # The newer bill is paid, then half its goods go back: that Rs 500 is a
    # credit which pays off part of the older bill.
    await pay("1000", new_id)
    assert await left() == {old_id: 700, new_id: 0}
    await api_session.refresh(new, attribute_names=["items"])
    response = await mocked_api_client.post(
        f"/purchases/{new_id}/returns",
        json={"lines": [{"purchase_item_id": str(new.items[0].id), "quantity": 5}]},
    )
    assert response.status_code == 201, response.text
    assert await left() == {old_id: 200, new_id: 0}
    assert await left(unpaid="true") == {old_id: 200}
    balance = (
        await mocked_api_client.get(f"/suppliers/{fx.supplier.id}/balance")
    ).json()
    assert Decimal(balance["outstanding_balance"]) == 200


@pytest.mark.asyncio
async def test_deleting_a_purchase_already_sold_names_the_product(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    purchase = await _stock(api_session, fx, quantity="10")
    await _sale(api_session, fx, quantity="8", customer_id=None)
    response = await mocked_api_client.delete(f"/purchases/{purchase.id}")
    assert response.status_code == 422
    assert response.json()["detail"] == (
        f"Only 2 {fx.variant.unit.value} of {fx.product.name} in stock."
    )


@pytest.mark.asyncio
async def test_ai_totals_count_later_khata_payments(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    await _stock(api_session, fx, quantity="10")
    customer = await _make_customer(api_session, fx.shop.id)
    await _sale(api_session, fx, unit_price="1200", customer_id=customer.id)
    for party, amount in ((f"customers/{customer.id}", "700"), (f"suppliers/{fx.supplier.id}", "400")):
        response = await mocked_api_client.post(
            f"/{party}/payments", json={"amount": amount, "method": "cash"}
        )
        assert response.status_code in (200, 201), response.text

    sales = await cached_reads.get_cached_sales_aggregate(api_session, shop_id=fx.shop.id)
    assert [Decimal(sales[k]) for k in ("total_sales_amount", "paid_amount", "due_amount")] == [1200, 700, 500]
    bought = await cached_reads.get_cached_purchase_aggregate(api_session, shop_id=fx.shop.id)
    assert [Decimal(bought[k]) for k in ("total_purchase_amount", "paid_amount", "due_amount")] == [1000, 400, 600]


@pytest.mark.asyncio
async def test_stock_corrections_reach_profit_and_stock_value(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    await _stock(api_session, fx, quantity="10")

    async def correct(delta: str) -> tuple[int, str]:
        response = await mocked_api_client.post(
            f"/inventory/{fx.variant.id}/adjust",
            params={"quantity_delta": delta, "notes": "Damaged"},
        )
        return response.status_code, response.json().get("detail", "")

    async def books() -> tuple[Decimal, Decimal]:
        accounts = await accounting.ensure_system_accounts(api_session, shop_id=fx.shop.id)
        stock = await accounting.get_account_balance(
            api_session, shop_id=fx.shop.id, account_id=accounts[accounting.INVENTORY].id
        )
        profit = await reporting.get_profit_and_loss(api_session, shop_id=fx.shop.id)
        return stock.balance, profit.net_profit

    assert await books() == (1000, 0)
    assert (await correct("-2.5"))[0] == 200
    assert await books() == (750, -250)
    assert (await correct("1"))[0] == 200  # some of it turned up again
    assert await books() == (850, -150)

    assert (await correct("0"))[0] == 422
    assert await correct("-9") == (
        422,
        f"Only 8.5 {fx.variant.unit.value} of {fx.product.name} in stock.",
    )
    assert await books() == (850, -150)


@pytest.mark.asyncio
async def test_report_explains_its_expenses(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)
    await _stock(api_session, fx, quantity="10")
    for category, amount in (("rent", "900"), ("rent", "100"), ("transport", "50")):
        response = await mocked_api_client.post(
            "/expenses",
            json={"category": category, "amount": amount, "payment_method": "cash"},
        )
        assert response.status_code == 201, response.text
    await mocked_api_client.post(
        f"/inventory/{fx.variant.id}/adjust", params={"quantity_delta": "-2"}
    )

    async def report(**params: str) -> tuple[Decimal, list[tuple[str, Decimal]]]:
        response = await mocked_api_client.get("/reports/financial-summary", params=params)
        assert response.status_code == 200, response.text
        data = response.json()
        lines = [(row["code"], Decimal(row["amount"])) for row in data["expense_breakdown"]]
        return Decimal(data["total_expenses"]), lines

    total, lines = await report(period="all")
    assert lines == [("5100", 1000), ("5800", 200), ("5500", 50)]
    assert total == sum(amount for _code, amount in lines)
    long_ago = {"start_date": "2020-01-01T00:00:00Z", "end_date": "2020-01-31T00:00:00Z"}
    assert await report(**long_ago) == (0, [])


@pytest.mark.asyncio
async def test_a_product_added_from_a_bill_can_be_sold_at_once(
    mocked_api_client: AsyncClient, api_session: AsyncSession
) -> None:
    """The exact requests the Add product form sends, then a sale."""
    fx = await _make_shop(api_session)
    await _login(api_session, fx.shop.id)

    async def post(path: str, body: dict) -> dict:
        response = await mocked_api_client.post(path, json=body)
        assert response.status_code == 201, response.text
        return response.json()

    category = await post("/products/categories", {"name": "Khaddar"})
    variant = {"sku": "KHA-1", "purchase_price": 600, "selling_price": 900, "unit": "meters"}
    product = await post(
        "/products",
        {"name": "Khaddar", "category_id": category["id"], "unit": "meters", "variants": [variant]},
    )
    assert product["category"]["name"] == "Khaddar"
    (saved,) = product["variants"]
    assert saved["sku"] == "KHA-1"

    line = {"variant_id": saved["id"], "quantity": 12.5, "unit_cost": 600, "cost_status": "known"}
    stock = {"idempotency_key": "4b7f8f0e-1111-4222-8333-444455556666", "lines": [line]}
    await post("/inventory/opening", stock)
    await post("/inventory/opening", stock)  # pressing Save again adds nothing

    sale_line = {"variant_id": saved["id"], "quantity": 2, "unit_price": 900}
    await post(
        "/sales", {"items": [sale_line], "payments": [{"amount": 1800, "method": "cash"}]}
    )
    left = (await mocked_api_client.get(f"/inventory/{saved['id']}")).json()
    assert Decimal(left["quantity"]) == Decimal("10.5")
    profit = await reporting.get_profit_and_loss(api_session, shop_id=fx.shop.id)
    assert profit.net_profit == 600
