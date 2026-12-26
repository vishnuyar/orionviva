"""Sourced figures for Financial Body nodes.

A missing measurement stays missing. It is never rewritten as zero.
"""
from __future__ import annotations

from decimal import Decimal

from ..networth import net_worth


def money(value) -> str | None:
    """Exact decimal text, or nothing when the vault has no figure."""
    if value is None:
        return None
    return str(Decimal(value))


def month_key(day: str) -> int | None:
    """Year-month ordinal for a calendar day, or nothing."""
    if not isinstance(day, str) or len(day) < 7:
        return None
    try:
        year, month = int(day[:4]), int(day[5:7])
    except ValueError:
        return None
    if month < 1 or month > 12:
        return None
    return year * 12 + month


def stale_against(as_of: str, read_on: str) -> bool:
    """True when the measurement month is earlier than the picture month."""
    measured, picture = month_key(as_of), month_key(read_on)
    return measured is not None and picture is not None and measured < picture


def account_figures(projection, read_on: str) -> dict[str, dict]:
    """Last sourced net-worth line for each valued account at ``read_on``."""
    point = net_worth(projection, read_on)
    figures = {}
    for line in point.lines:
        figures[line.account] = {
            "amount": line.amount,
            "owed": -line.amount if line.kind == "liability" else None,
            "currency": line.currency,
            "as_of": line.as_of,
            "grade": line.grade,
            "proves": line.proves,
            "kind": line.kind,
        }
    return figures


def captured_types(projection) -> dict[str, str]:
    """Document id to type, from either projection shape."""
    captured = projection.captured_docs() if hasattr(projection, "captured_docs") else {}
    if isinstance(captured, dict):
        return dict(captured)
    names = {}
    for row in captured or ():
        if isinstance(row, dict) and row.get("doc_id"):
            names[row["doc_id"]] = row.get("doc_type", "")
        elif isinstance(row, (tuple, list)) and row:
            names[str(row[0])] = str(row[1]) if len(row) > 1 else ""
    return names
