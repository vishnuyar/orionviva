"""Three-channel health signals. Hue is structural role, never a grade."""
from __future__ import annotations

from decimal import Decimal

from ...domain.financial_body import ROLES


def structural_role(node: dict) -> str:
    """Map a node's kind and obligation shape onto the locked role set."""
    kind = node.get("kind", "")
    if kind == "entity":
        return "legal_membrane"
    if kind == "inflow":
        return "income_source"
    if kind == "protection":
        return "protection"
    if kind == "growth":
        return "growth"
    if kind == "real_asset":
        return "real_asset"
    if kind == "liquidity":
        return "liquidity"
    if kind == "obligation":
        if node.get("secured") or node.get("parent_kind") == "real_asset":
            return "secured_obligation"
        return "high_friction_drag"
    return "liquidity" if kind in ROLES else "liquidity"


def clarity_of(presence: str, as_of: str, read_on: str, age_days: int | None) -> dict:
    """Data-state channel: freshness, stale age, or a blind spot."""
    if presence == "declared_absent":
        return {"state": "declared_absent", "as_of": "", "age_days": None}
    if presence == "inferred_absent":
        return {"state": "inferred", "as_of": "", "age_days": None}
    if presence == "present_stale":
        return {"state": "stale", "as_of": as_of, "age_days": age_days,
                "read_on": read_on}
    return {"state": "fresh", "as_of": as_of, "age_days": age_days or 0}


def vitality_of(node: dict, figures: dict, metrics_seed: dict) -> dict:
    """Strain metrics with provenance. A missing ratio is omitted, not zeroed."""
    metrics = []
    role = node.get("role") or structural_role(node)
    figure = figures.get(node.get("account_id") or "")
    if role == "high_friction_drag" and figure and figure.get("owed") is not None:
        limit = _decimal(node.get("credit_limit"))
        if limit and limit > 0:
            ratio = (figure["owed"] / limit).quantize(Decimal("0.0001"))
            metrics.append(_metric("utilization", ratio, figure, node))
        apr = _decimal(node.get("apr"))
        if apr is not None:
            metrics.append(_metric("apr_drag", apr, figure, node))
    if role == "secured_obligation":
        apr = _decimal(node.get("apr"))
        if apr is not None and figure:
            metrics.append(_metric("apr_drag", apr, figure, node))
        payment = _decimal(node.get("monthly_payment"))
        income = _decimal(metrics_seed.get("monthly_income"))
        if payment is not None and income and income > 0:
            metrics.append({
                "name": "debt_service_ratio",
                "value": str((payment / income).quantize(Decimal("0.0001"))),
                "evidence": node.get("payment_evidence") or {},
            })
    if role == "liquidity" and figure and figure.get("amount") is not None:
        outflow = _decimal(metrics_seed.get("monthly_outflow"))
        if outflow and outflow > 0 and figure["amount"] > 0:
            runway = (figure["amount"] / outflow).quantize(Decimal("0.01"))
            metrics.append(_metric("reserve_runway_months", runway, figure, node))
    if role == "real_asset":
        equity = _decimal(node.get("equity_ratio"))
        if equity is not None:
            metrics.append({
                "name": "equity_ratio",
                "value": str(equity),
                "evidence": node.get("figure_evidence") or {},
            })
    state = "calm"
    for metric in metrics:
        value = Decimal(metric["value"])
        if metric["name"] == "utilization" and value >= Decimal("0.30"):
            state = "strain" if value >= Decimal("0.70") else "watch"
        if metric["name"] == "apr_drag" and value >= Decimal("10"):
            state = "strain"
        if metric["name"] == "reserve_runway_months" and value < Decimal("3"):
            state = "strain" if value < Decimal("1") else "watch"
        if metric["name"] == "debt_service_ratio" and value >= Decimal("0.36"):
            state = "watch"
    return {"state": state, "metrics": metrics}


def _metric(name, value, figure, node) -> dict:
    return {
        "name": name,
        "value": str(value),
        "evidence": {
            "account": node.get("account_id", ""),
            "as_of": figure.get("as_of", ""),
            "grade": figure.get("grade", ""),
            "doc_id": figure.get("proves", ""),
        },
    }


def _decimal(value):
    if value in (None, ""):
        return None
    return Decimal(str(value))


def age_days(as_of: str, read_on: str) -> int | None:
    """Whole days from the measurement to the picture date."""
    from datetime import date
    try:
        start = date.fromisoformat(as_of)
        end = date.fromisoformat(read_on)
    except (TypeError, ValueError):
        return None
    return (end - start).days
