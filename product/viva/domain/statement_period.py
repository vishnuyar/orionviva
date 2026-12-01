"""The statement period a balance document declares, and nothing else.

The ledger reads a period without taking on the rest of statement parsing.
``viva.ingest.statement`` re-exports ``period_from_model_json`` and uses these
helpers for the full parse, so both paths share one reading of a date and an amount.
"""
from __future__ import annotations

import json
import re
from decimal import Decimal

from vivacore.verify.normalize import parse_amount, parse_date


def _find_json(text: str) -> str | None:
    if not text:
        return None
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.DOTALL)
    if fence:
        return fence.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start:end + 1]
    return None


def _amount(raw, locale: str, currency: str) -> tuple[Decimal | None, str | None]:
    n = parse_amount(str(raw), locale, currency)
    if not n.ok:
        return None, f"amount {raw!r}: {n.status} ({n.reason})"
    return n.decimal(), None


def _date(raw, locale: str) -> tuple[str | None, str | None]:
    n = parse_date(str(raw), locale)
    if not n.ok:
        return None, f"date {raw!r}: {n.status} ({n.reason})"
    return n.value, None


def period_date(raw, locale: str, period_end: str,
                ) -> tuple[str | None, str | None]:
    """Resolve a printed date that may omit its year, given only the period END.

    The close-only variant of ``_txn_date``, for a document that states a single
    as-of date rather than a period. Uses the period-end year, and the year
    before it when that would land after the period end. Returns
    ``(iso, None)``, or ``(None, error)`` when the date is unreadable or has no
    year and there is no period to infer one from."""
    n = parse_date(str(raw), locale)              # the model may have included one
    if n.ok:
        return n.value, None
    if not period_end:
        return None, f"date {raw!r}: no year printed and no statement period to infer it from"
    year = int(period_end[:4])
    n = parse_date(str(raw), locale, default_year=year)
    if not n.ok:
        return None, f"date {raw!r}: {n.status} ({n.reason})"
    if n.value > period_end:
        n = parse_date(str(raw), locale, default_year=year - 1)
        if not n.ok:
            return None, f"date {raw!r}: {n.status} ({n.reason})"
    return n.value, None


def period_from_model_json(text: str, locale: str, currency: str):
    """The two figures that bound a statement, and nothing else.

    Returns `((opening_amount, opening_date), (closing_amount, closing_date))`,
    or None when either box is unreadable. A caller that needs only the period
    a statement declares reads it this way rather than through the full parse:
    the transactions are irrelevant to it, and a defect among them would
    otherwise take the period down with it."""
    blob = _find_json(text)
    if blob is None:
        return None
    try:
        data = json.loads(blob)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    ends = []
    for section in ("opening", "closing"):
        box = data.get(section)
        if not isinstance(box, dict):
            return None
        amount, err = _amount(box.get("amount_raw"), locale, currency)
        if err:
            return None
        when, err = _date(box.get("date_raw"), locale)
        if err:
            return None
        ends.append((amount, when))
    return tuple(ends)

