"""Live shop-assistant chat (``/ai/chat``, ``/ai/chat/resume``).

Runs the master Deep Agent on the xKiro-backed model. Step 2 attaches
tenant-bound business read tools (real shop data, read-only) built from
the request's DB session and authenticated tenant — the model never
supplies ``shop_id``. Step 3 additionally attaches the single
tenant-bound sale write tool (``create_sale``), Step 4 the single
tenant-bound customer-payment write tool (``record_customer_payment``),
Step 5 the single tenant-bound supplier-payment write tool
(``record_supplier_payment``), Step 6 the single tenant-bound
expense write tool (``record_expense``), Step 7 the single
tenant-bound purchase write tool (``create_purchase``), and Step 9 the
two tenant-bound return write tools (``create_customer_return``,
``create_supplier_return``); each pauses with an interrupt, and the
frontend approves/rejects and resumes.
Conversation state lives in a PostgreSQL checkpointer keyed by a
thread id that is always namespaced with the authenticated shop + user,
so one tenant can never resume another's thread.

Transaction ownership: the write tools only flush — this module commits
after a finished (``done``) agent run, so an approved sale (rows + stock
+ payments + ledger + idempotency receipt), an approved customer
payment (payment + ledger + idempotency receipt), an approved supplier
payment (payment + ledger + idempotency receipt), an approved expense
(expense + ledger + idempotency receipt), an approved purchase
(purchase + items + stock + ledger + idempotency receipt), or an approved
return (return + items + stock + ledger + idempotency receipt) commits
atomically. A first-turn run that pauses for approval is left
untouched: the interrupt fires BEFORE the tool executes, so nothing was
mutated and there is nothing to undo. A *resumed* run commits even when
it pauses again, because the approved tool already executed before the
next interrupt fired - the checkpoint has permanently recorded that
execution, so those flushes could never be re-approved and must land.
No transaction ever spans the HITL pause: each request builds the agent
over its own fresh session.

Authorization: any authenticated member of the shop (owner or staff) may
record sales/payments through the assistant — exactly the same rule as
``POST /sales``, ``POST /customers/{id}/payments`` and
``POST /suppliers/{id}/payments``, which require authentication + shop
scope and no owner role. No new authorization system is introduced here.

Every route requires authentication; tenant context always comes from
the verified Clerk token via ``CurrentUserDep``.
"""

import re
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, status
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.errors import InvalidUpdateError
from langgraph.types import Command
from pydantic import BaseModel, Field

from app.ai.agent import build_master_agent, create_checkpointer, resolve_model
from app.ai.checkpointing import ThreadedPostgresSaver
from app.ai.config import get_ai_settings
from app.ai.llm import MissingXKiroKeyError
from app.ai.state import TenantContext, tenant_context_from_user
from app.ai.tools.business_reads import build_read_tools
from app.ai.tools.expenses_write import build_expense_write_tools
from app.ai.tools.payments_write import build_payment_write_tools
from app.ai.tools.purchases_write import build_purchase_write_tools
from app.ai.tools.returns_write import build_return_write_tools
from app.ai.tools.sales_write import build_sale_write_tools
from app.ai.tools.supplier_payments_write import build_supplier_payment_write_tools
from app.api.dependencies import CurrentUserDep, DbSession, Owner, ShopId
from app.cache import service as cache_service
from app.config import get_settings
from app.models.user import User

router = APIRouter(prefix="/ai", tags=["ai"])

ALLOWED_DECISION_TYPES = ("approve", "edit", "reject", "respond")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    thread_id: str | None = Field(default=None, max_length=64)


class HitlDecision(BaseModel):
    type: str
    message: str | None = None
    edited_action: dict[str, Any] | None = None


class ChatResumeRequest(BaseModel):
    thread_id: str = Field(min_length=1, max_length=64)
    decisions: list[HitlDecision] = Field(min_length=1, max_length=10)


_shared_checkpointer: Any = None


def get_shared_checkpointer() -> Any:
    """Checkpointer holding every chat and voice thread.

    PostgreSQL-backed, so conversations and pending approvals survive a
    restart and are visible to every server process.
    """
    global _shared_checkpointer
    if _shared_checkpointer is None:
        if get_ai_settings().ai_checkpointer == "memory":
            _shared_checkpointer = create_checkpointer()
        else:
            _shared_checkpointer = ThreadedPostgresSaver(get_settings().database_url)
    return _shared_checkpointer


def close_shared_checkpointer() -> None:
    """Release the checkpointer's database connections on shutdown."""
    global _shared_checkpointer
    if isinstance(_shared_checkpointer, ThreadedPostgresSaver):
        _shared_checkpointer.close()
    _shared_checkpointer = None


def _build_chat_agent(db: DbSession, tenant: TenantContext, model: Any) -> Any:
    """Master agent over this request's session, tenant and shared threads."""
    return build_master_agent(
        model=model,
        checkpointer=get_shared_checkpointer(),
        include_hitl_demo=False,
        extra_tools=build_read_tools(db, tenant),
        write_tools=[
            *build_sale_write_tools(db, tenant),
            *build_payment_write_tools(db, tenant),
            *build_supplier_payment_write_tools(db, tenant),
            *build_expense_write_tools(db, tenant),
            *build_purchase_write_tools(db, tenant),
            *build_return_write_tools(db, tenant),
        ],
    )


async def get_chat_model() -> Any:
    """xKiro-backed chat model (overridable in tests with a fake)."""
    try:
        return resolve_model("auto")
    except MissingXKiroKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


ChatModelDep = Annotated[Any, Depends(get_chat_model)]


def _namespaced_thread(user: User, thread_id: str | None) -> tuple[str, str]:
    """Namespace a client thread id with the authenticated shop + user.

    Returns ``(client_thread_id, namespaced_thread_id)``. The client only
    ever sees the opaque id; the graph thread always carries the tenant,
    so a forged id can never cross into another shop's conversation.
    """
    client_id = thread_id or uuid.uuid4().hex
    namespaced = f"{user.shop_id}:{user.id}:{client_id}"
    return client_id, namespaced


def _message_text(message: Any) -> str:
    """Plain text of a message whose content is a string or content blocks."""
    content = getattr(message, "content", "")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            block.get("text", "") for block in content if isinstance(block, dict)
        )
    return ""


def _extract_reply(result: Any) -> str:
    """Last assistant message text from a ``version="v2"`` invoke result."""
    value = getattr(result, "value", result)
    if isinstance(value, dict):
        messages = value.get("messages") or []
        if messages:
            return _message_text(messages[-1])
    return ""


# The tenant marker `ai_chat` / voice prepend for the model; never shown.
_TENANT_PREFIX = re.compile(r"^\[tenant shop_id=\S+ user_id=\S+\] ")


def _history_messages(messages: list[Any]) -> list[dict[str, str]]:
    """What the shopkeeper saw: their messages and the assistant's replies."""
    history: list[dict[str, str]] = []
    for message in messages:
        if isinstance(message, HumanMessage):
            role, text = "user", _TENANT_PREFIX.sub("", _message_text(message))
        elif isinstance(message, AIMessage):
            role, text = "assistant", _message_text(message)
        else:
            continue
        if text.strip():
            history.append({"role": role, "text": text})
    return history


def _serialize_interrupts(interrupts: Any) -> list[dict[str, Any]]:
    """Pending HITL actions in frontend-friendly shape."""
    value = interrupts[0].value
    action_requests = value.get("action_requests", [])
    configs = {
        config.get("action_name"): config
        for config in value.get("review_configs", [])
    }
    pending: list[dict[str, Any]] = []
    for action in action_requests:
        config = configs.get(action.get("name"), {})
        pending.append(
            {
                "name": action.get("name"),
                "args": action.get("args", {}),
                "allowed_decisions": config.get(
                    "allowed_decisions",
                    ["approve", "edit", "reject", "respond"],
                ),
            }
        )
    return pending


def _validate_decisions(decisions: list[HitlDecision]) -> list[dict[str, Any]]:
    """Validate resume decisions; 422 on any malformed entry."""
    payload: list[dict[str, Any]] = []
    for decision in decisions:
        if decision.type not in ALLOWED_DECISION_TYPES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Unknown decision type {decision.type!r}; "
                f"expected one of {list(ALLOWED_DECISION_TYPES)}.",
            )
        entry: dict[str, Any] = {"type": decision.type}
        if decision.type in ("reject", "respond"):
            if not (decision.message or "").strip():
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"A {decision.type!r} decision needs a message "
                    "explaining what to do instead.",
                )
            entry["message"] = decision.message
        if decision.type == "edit":
            if not isinstance(decision.edited_action, dict) or not isinstance(
                decision.edited_action.get("args"), dict
            ):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="An 'edit' decision needs edited_action "
                    "{name, args} with args as an object.",
                )
            entry["edited_action"] = decision.edited_action
        elif decision.message:
            entry["message"] = decision.message
        payload.append(entry)
    return payload


def _chat_response(
    result: Any, client_thread_id: str, fallback_notice: str = ""
) -> dict[str, Any]:
    """Shape an invoke result as done/paused for the frontend."""
    interrupts = list(getattr(result, "interrupts", None) or [])
    if interrupts:
        return {
            "status": "paused",
            "thread_id": client_thread_id,
            "interrupts": _serialize_interrupts(interrupts),
        }
    reply = _extract_reply(result) or fallback_notice
    return {
        "status": "done",
        "thread_id": client_thread_id,
        "reply": reply,
    }


@router.post("/chat")
async def ai_chat(
    body: ChatRequest,
    owner: Owner,
    current_user: CurrentUserDep,
    shop_id: ShopId,
    model: ChatModelDep,
    db: DbSession,
) -> dict[str, Any]:
    """Send a message to the shop assistant; returns reply or approval pause."""
    tenant = tenant_context_from_user(current_user)
    client_thread_id, namespaced = _namespaced_thread(current_user, body.thread_id)
    agent = _build_chat_agent(db, tenant, model)
    first_message = (
        f"[tenant shop_id={tenant.shop_id} user_id={tenant.user_id}] {body.message}"
    )
    try:
        result = await agent.ainvoke(
            {"messages": [{"role": "user", "content": first_message}]},
            config={"configurable": {"thread_id": namespaced}},
            version="v2",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI provider error: {exc}",
        ) from exc
    response = _chat_response(result, client_thread_id)
    await _settle_transaction(db, response["status"], tenant.shop_id)
    return response


@router.get("/chat/{thread_id}")
async def ai_chat_history(
    thread_id: Annotated[str, Path(min_length=1, max_length=64)],
    owner: Owner,
    current_user: CurrentUserDep,
    shop_id: ShopId,
    model: ChatModelDep,
    db: DbSession,
) -> dict[str, Any]:
    """Reload a conversation and any approval still waiting on it.

    The thread is namespaced with the caller's shop + user, so an unknown or
    foreign id simply returns an empty conversation.
    """
    tenant = tenant_context_from_user(current_user)
    client_thread_id, namespaced = _namespaced_thread(current_user, thread_id)
    agent = _build_chat_agent(db, tenant, model)
    state = await agent.aget_state({"configurable": {"thread_id": namespaced}})
    interrupts = list(state.interrupts or [])
    return {
        "status": "paused" if interrupts else "done",
        "thread_id": client_thread_id,
        "messages": _history_messages(state.values.get("messages") or []),
        "interrupts": _serialize_interrupts(interrupts) if interrupts else [],
    }


@router.post("/chat/resume")
async def ai_chat_resume(
    body: ChatResumeRequest,
    owner: Owner,
    current_user: CurrentUserDep,
    shop_id: ShopId,
    model: ChatModelDep,
    db: DbSession,
) -> dict[str, Any]:
    """Resume a paused chat with human decisions for every pending action."""
    decisions = _validate_decisions(body.decisions)
    tenant = tenant_context_from_user(current_user)
    _, namespaced = _namespaced_thread(current_user, body.thread_id)
    agent = _build_chat_agent(db, tenant, model)
    try:
        result = await agent.ainvoke(
            Command(resume={"decisions": decisions}),
            config={"configurable": {"thread_id": namespaced}},
            version="v2",
        )
    except InvalidUpdateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No pending approval on this conversation.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI provider error: {exc}",
        ) from exc
    response = _chat_response(result, body.thread_id)
    await _settle_transaction(db, response["status"], tenant.shop_id, result)
    return response


async def _settle_transaction(
    db: DbSession,
    run_status: str,
    shop_id: uuid.UUID | None = None,
    result: Any | None = None,
    *,
    commit_if_paused: bool = False,
) -> None:
    """Commit a finished run; leave a paused first turn untouched.

    The write tools flush but never commit, so the commit here is what
    makes an approved operation durable — a sale (rows + stock + payments
    + ledger + idempotency receipt), a customer payment (payment +
    ledger + idempotency receipt), a supplier payment (payment + ledger +
    idempotency receipt), an expense (expense + ledger + idempotency
    receipt), a purchase (purchase + items + stock + ledger +
    idempotency receipt), or a return (return + items + stock + ledger +
    idempotency     receipt) together, or nothing at all. A first-turn ``paused`` run
    performed no approved mutation (the interrupt fires before the tool
    executes), so its session is deliberately left alone.

    ``commit_if_paused`` is for *resumed* requests: an approved tool
    executes before any later interrupt can fire, so when a resume pauses
    again the executed work is already recorded in the checkpoint and can
    never be re-approved — those flushes must be committed. Reject-only
    or read-only resumes commit an empty transaction harmlessly.

    Step 10: after a successful commit that executed a write tool, evict
    this shop's read caches (tenant-scoped patterns only — never other
    tenants, never a global flush). Pure-read runs leave the cache alone.
    Invalidation itself is fail-open: a Redis failure only leaves a
    short-TTL stale entry, PostgreSQL stays correct.
    """
    if run_status != "done" and not commit_if_paused:
        return
    try:
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI provider error: {exc}",
        ) from exc
    if shop_id is not None and _run_performed_write(result):
        await cache_service.invalidate_shop_reads(shop_id)


_WRITE_TOOL_NAMES = frozenset(
    {
        "create_sale",
        "record_customer_payment",
        "record_supplier_payment",
        "record_expense",
        "create_purchase",
        "create_customer_return",
        "create_supplier_return",
    }
)


def _run_performed_write(result: Any) -> bool:
    """Best-effort check whether the agent run executed a write tool.

    Inspects returned messages for tool calls / tool results naming a
    write tool. A non-empty transcript with no write-tool reference means
    a pure-read run (cache left alone). Missing/unknown shapes default to
    ``True`` (evict — safe direction: a needless miss beats a stale Khata).
    """
    saw_messages = False
    try:
        value = getattr(result, "value", result)
        messages: Any = []
        if isinstance(value, dict):
            messages = value.get("messages") or []
        elif hasattr(value, "messages"):
            messages = value.messages  # type: ignore[union-attr]
        elif isinstance(value, (list, tuple)):
            messages = value
        for message in messages or []:
            saw_messages = True
            names: list[str] = []
            tool_calls = getattr(message, "tool_calls", None)
            if isinstance(tool_calls, list):
                for call in tool_calls:
                    if isinstance(call, dict):
                        name = call.get("name")
                    else:
                        name = getattr(call, "name", None)
                    if name:
                        names.append(str(name))
            elif isinstance(message, dict):
                for call in message.get("tool_calls") or []:
                    if isinstance(call, dict) and call.get("name"):
                        names.append(str(call["name"]))
            tool_name = getattr(message, "name", None)
            if tool_name:
                names.append(str(tool_name))
            if any(name in _WRITE_TOOL_NAMES for name in names):
                return True
            content = getattr(message, "content", None)
            if isinstance(content, str) and any(
                name in content for name in _WRITE_TOOL_NAMES
            ):
                return True
    except Exception:  # noqa: BLE001 — fail open toward eviction
        return True
    # Empty/unknown transcript after a committed "done" run: evict, since
    # this only runs when the DB actually changed or might have.
    return not saw_messages
