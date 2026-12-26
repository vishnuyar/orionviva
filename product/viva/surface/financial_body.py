"""Serialize the Financial Body graph for the sidecar read boundary.

The graph, figures, grades, and provenance come from the ledger builder.
This module chooses the contract envelope and does not invent a number.
"""
from __future__ import annotations

from ..domain.financial_body import CONTRACT
from ..ledger.financial_body import build_graph


def financial_body(projection, read_on: str, declaration: dict | None = None) -> dict:
    """Return the FinancialBody.v1 read model for one picture date."""
    graph = build_graph(projection, read_on, declaration)
    graph["contract"] = CONTRACT
    graph["state"] = "ready"
    return graph
