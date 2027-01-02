"""Serialize the Financial Body graph for the sidecar read boundary.

The graph, figures, grades, and provenance come from the ledger builder.
This module chooses the contract envelope and does not invent a number.
Display strings are the same amounts the graph already holds.
"""
from __future__ import annotations

from ..domain.financial_body import CONTRACT
from ..env import locale_from_env
from ..ledger.financial_body import build_graph
from ..render import money


def financial_body(projection, read_on: str, declaration: dict | None = None) -> dict:
    """Return the FinancialBody.v1 read model for one picture date."""
    graph = build_graph(projection, read_on, declaration)
    locale = locale_from_env()
    filenames = (projection.captured_filenames()
                 if hasattr(projection, "captured_filenames") else {})
    for node in graph["nodes"]:
        _display_node(node, locale, filenames)
    for node in graph["declared_absent"]:
        _display_node(node, locale, filenames)
    graph["contract"] = CONTRACT
    graph["state"] = "ready"
    return graph


def _display_node(node: dict, locale: str, filenames: dict | None = None) -> None:
    """Attach display text for figures the graph already holds."""
    figure = node.get("figure")
    if isinstance(figure, dict) and figure.get("amount") not in (None, ""):
        amount = str(figure["amount"])
        shown = amount[1:] if amount.startswith("-") else amount
        figure["display"] = str(money(
            shown, figure.get("currency", ""), locale=locale))
        doc_id = str(figure.get("doc_id") or "")
        if doc_id and filenames and filenames.get(doc_id):
            figure["filename"] = str(filenames[doc_id])
    rolled = node.get("rollup")
    if not isinstance(rolled, dict):
        return
    currency = ""
    if isinstance(figure, dict):
        currency = figure.get("currency", "") or ""
    for key in ("gross_assets", "gross_liabilities", "net_equity", "liquidity"):
        amount = rolled.get(key)
        rolled[f"{key}_display"] = (
            str(money(amount, currency or "USD", locale=locale))
            if amount not in (None, "") else "")
