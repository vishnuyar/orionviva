"""Helpers whose bodies were copied identically across product modules.

Only a body that matched another copy lives here. Copies that differ stay in
their modules; the differences are the reason they were not folded in.

Two clocks in particular are not interchangeable. ``calendar_today`` is the
local calendar date. Net worth uses it when a read does not supply its own
as-of date. ``utc_timestamp`` is a UTC instant used as an event time. Around
midnight the calendar date and the first ten characters of the timestamp can
name different days, and the timestamp is not a date a net-worth read accepts.
"""

from __future__ import annotations

import json
import time
from datetime import date


def calendar_today() -> str:
    """The local calendar date, ``YYYY-MM-DD``.

    This is the value net worth uses when the caller does not pass an as-of
    date. It reads ``date.today`` and nothing else.
    """
    return date.today().isoformat()


def utc_timestamp() -> str:
    """The current UTC time, ``YYYY-MM-DDTHH:MM:SSZ``.

    Event clocks use this full timestamp. It is not the calendar date above.
    """
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def is_strict_iso_date(value) -> bool:
    """True when ``value`` is a ``str`` that round-trips through ``date.fromisoformat``.

    An invalid calendar date returns False. The copy in
    ``sql_authority/investment.py`` does the same comparison and lets
    ``ValueError`` propagate, so that one stays where it is.
    """
    try:
        return type(value) is str and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def canonical_json_utf8(value) -> bytes:
    """UTF-8 JSON with sorted keys, no extra whitespace, and non-ASCII kept.

    Other ``_canonical`` copies return text, escape non-ASCII, or refuse NaN.
    Those stay in their modules.
    """
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")
