"""Calendar days in the shop's own timezone (``SHOP_TIMEZONE``).

Timestamps are stored in UTC. Anything that says "today", "this month" or
names a calendar date must take its boundaries from here, otherwise a day in
Pakistan would start at 5 am.
"""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from app.config import get_settings


def shop_zone() -> ZoneInfo:
    """The configured shop timezone."""
    return ZoneInfo(get_settings().shop_timezone)


def shop_now() -> datetime:
    """The current time, expressed in the shop timezone."""
    return datetime.now(shop_zone())


def in_shop_time(value: datetime) -> datetime:
    """Express ``value`` in shop time; naive values are already shop time."""
    zone = shop_zone()
    if value.tzinfo is None:
        return value.replace(tzinfo=zone)
    return value.astimezone(zone)


def day_start(day: date) -> datetime:
    """Midnight at the start of ``day`` in the shop timezone."""
    return datetime.combine(day, time.min, tzinfo=shop_zone())


def day_end(day: date) -> datetime:
    """The last moment of ``day`` in the shop timezone (inclusive)."""
    return datetime.combine(day, time.max, tzinfo=shop_zone())
