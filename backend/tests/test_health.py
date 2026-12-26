"""Tests for the liveness endpoint and basic app startup."""

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_app_starts_and_health_returns_ok(client: AsyncClient) -> None:
    response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_cors_is_off_by_default_and_limited_to_listed_origins(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from starlette.testclient import TestClient

    from app.config import get_settings
    from app.main import create_app

    def allowed(origin: str) -> str | None:
        response = TestClient(create_app()).options(
            "/sales",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        return response.headers.get("access-control-allow-origin")

    settings = get_settings()
    monkeypatch.setattr(settings, "cors_allowed_origins", "")
    assert allowed("https://shop.example") is None
    monkeypatch.setattr(settings, "cors_allowed_origins", "https://shop.example/")
    assert allowed("https://shop.example") == "https://shop.example"
    assert allowed("https://evil.example") is None
