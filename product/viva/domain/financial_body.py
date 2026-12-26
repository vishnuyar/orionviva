"""Closed Financial Body vocabularies.

Kinds, presence states, connection types, structural roles, and clarity
states are the locked Desk contract. A figure still comes from the vault.
Missing data is never a zero.
"""
from __future__ import annotations

KINDS = (
    "inflow",
    "liquidity",
    "growth",
    "real_asset",
    "obligation",
    "protection",
    "entity",
)

MEMBRANES = ("individual", "joint", "trust", "business")

PRESENCE = (
    "present_current",
    "present_stale",
    "inferred_absent",
    "declared_absent",
)

CONNECTIONS = ("flow", "collateral", "protection", "reconciliation")

ROLES = (
    "liquidity",
    "growth",
    "real_asset",
    "secured_obligation",
    "high_friction_drag",
    "legal_membrane",
    "income_source",
    "protection",
)

CLARITY = ("fresh", "stale", "inferred", "declared_absent")

VITALITY = ("calm", "watch", "strain")

CONTRACT = "FinancialBody.v1"


def require_member(value: str, allowed: tuple[str, ...], label: str) -> str:
    """Return ``value`` when it is in the closed set, else raise."""
    if value not in allowed:
        raise ValueError(f"{label} must be one of {allowed}")
    return value
