"""FastAPI application entrypoint.

Routers are included here as their domains are built. All domains
are now exposed via REST endpoints.
"""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.accounting import router as accounting_router
from app.api.admin import router as admin_router
from app.api.ai import close_shared_checkpointer
from app.api.ai import router as ai_router
from app.api.auth import router as auth_router
from app.api.customers import router as customers_router
from app.api.employees import router as employees_router
from app.api.expenses import router as expenses_router
from app.api.health import router as health_router
from app.api.inventory import router as inventory_router
from app.api.opening_inventory import router as opening_inventory_router
from app.api.payments import router as payments_router
from app.api.products import router as products_router
from app.api.purchases import router as purchases_router
from app.api.reporting import compat_router as reporting_compat_router
from app.api.reporting import router as reporting_router
from app.api.sales import router as sales_router
from app.api.shops import router as shops_router
from app.api.suppliers import router as suppliers_router
from app.api.voice import router as voice_router
from app.cache.redis import close_redis
from app.config import get_settings


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Release the AI conversation store and Redis client on shutdown."""
    yield
    close_shared_checkpointer()
    await close_redis()


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title=settings.app_name,
        debug=settings.debug,
        lifespan=lifespan,
    )

    if settings.cors_allowed_origins_list:
        # Auth is a Bearer header, never a cookie, so credentials stay off.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_allowed_origins_list,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(employees_router)
    app.include_router(admin_router)
    app.include_router(ai_router)
    app.include_router(voice_router)
    app.include_router(customers_router)
    app.include_router(suppliers_router)
    app.include_router(accounting_router)
    app.include_router(reporting_router)
    app.include_router(reporting_compat_router)
    app.include_router(expenses_router)
    app.include_router(products_router)
    app.include_router(sales_router)
    app.include_router(purchases_router)
    app.include_router(payments_router)
    # Opening inventory owns the literal /inventory/opening* paths, so it must
    # be registered before the inventory router's /inventory/{variant_id}.
    app.include_router(opening_inventory_router)
    app.include_router(inventory_router)
    app.include_router(shops_router)

    return app


app = create_app()
