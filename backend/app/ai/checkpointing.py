"""Durable storage for AI conversations and their pending approvals.

Threads live in PostgreSQL, so a restart (or a second server process) keeps
every conversation and every approval that is still waiting for the
shopkeeper. The web API and the voice worker share the same storage.

LangGraph's own ``AsyncPostgresSaver`` cannot run on Windows' default
(Proactor) event loop because async psycopg does not support it. The sync
``PostgresSaver`` is therefore used from worker threads, which behaves the
same on every platform and event loop.

The ``checkpoint*`` tables are created and upgraded by LangGraph itself, not
by Alembic (``alembic/env.py`` ignores them during autogenerate).
"""

import asyncio
import threading
from collections.abc import AsyncIterator, Sequence
from typing import Any, ClassVar

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.postgres import PostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from sqlalchemy.engine import make_url

# Arbitrary constant: serializes first-time table creation across processes.
_SETUP_LOCK_ID = 7_402_611_935


def psycopg_conninfo(database_url: str) -> str:
    """Convert the app's SQLAlchemy/asyncpg URL to a libpq URL."""
    url = make_url(database_url).set(drivername="postgresql")
    query = dict(url.query)
    # asyncpg spells it `ssl`, libpq spells it `sslmode`.
    ssl = query.pop("ssl", None)
    if ssl is not None:
        query.setdefault("sslmode", ssl)
    return url.set(query=query).render_as_string(hide_password=False)


class _SetupSaver(PostgresSaver):
    """Creates LangGraph's tables without ``CREATE INDEX CONCURRENTLY``.

    A concurrent build waits for every older transaction to end. Setup runs
    during a chat request whose own transaction is open and waiting for it,
    so that would deadlock. Plain index builds have no such wait, and they
    let the whole setup run in one transaction.
    """

    MIGRATIONS: ClassVar[list[str]] = [
        statement.replace("INDEX CONCURRENTLY", "INDEX")
        for statement in PostgresSaver.MIGRATIONS
    ]


class ThreadedPostgresSaver(PostgresSaver):
    """``PostgresSaver`` whose async methods run the sync ones in a thread."""

    def __init__(self, database_url: str) -> None:
        self._pool: ConnectionPool[Any] = ConnectionPool(
            psycopg_conninfo(database_url),
            min_size=0,
            max_size=5,
            open=False,
            check=ConnectionPool.check_connection,
            kwargs={"autocommit": True, "prepare_threshold": None, "row_factory": dict_row},
        )
        super().__init__(self._pool)
        self._ready = False
        self._ready_lock = threading.Lock()

    def _ensure_ready(self) -> None:
        """Open the pool and create the tables on first use."""
        if self._ready:
            return
        with self._ready_lock:
            if self._ready:
                return
            self._pool.open()
            with self._pool.connection() as conn, conn.transaction():
                conn.execute("SELECT set_config('lock_timeout', '15s', true)")
                conn.execute("SELECT pg_advisory_xact_lock(%s)", (_SETUP_LOCK_ID,))
                _SetupSaver(conn).setup()
            self._ready = True

    def _call(self, method: Any, *args: Any, **kwargs: Any) -> Any:
        self._ensure_ready()
        return method(*args, **kwargs)

    async def aget_tuple(self, config: RunnableConfig) -> Any:
        return await asyncio.to_thread(self._call, self.get_tuple, config)

    async def alist(
        self,
        config: RunnableConfig | None,
        *,
        filter: dict[str, Any] | None = None,
        before: RunnableConfig | None = None,
        limit: int | None = None,
    ) -> AsyncIterator[Any]:
        def _collect() -> list[Any]:
            return list(self.list(config, filter=filter, before=before, limit=limit))

        for item in await asyncio.to_thread(self._call, _collect):
            yield item

    async def aput(
        self, config: RunnableConfig, checkpoint: Any, metadata: Any, new_versions: Any
    ) -> RunnableConfig:
        return await asyncio.to_thread(
            self._call, self.put, config, checkpoint, metadata, new_versions
        )

    async def aput_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        await asyncio.to_thread(
            self._call, self.put_writes, config, writes, task_id, task_path
        )

    async def adelete_thread(self, thread_id: str) -> None:
        await asyncio.to_thread(self._call, self.delete_thread, thread_id)

    def close(self) -> None:
        self._pool.close()
