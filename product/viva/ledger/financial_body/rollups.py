"""Deterministic container rollups without double-counting nested debt."""
from __future__ import annotations

from decimal import Decimal

from .measure import money


def rollup_tree(nodes: list[dict]) -> dict[str, dict]:
    """Roll every container from its children. Nested liabilities count once."""
    by_id = {node["id"]: node for node in nodes}
    children = {node["id"]: [] for node in nodes}
    for node in nodes:
        parent = node.get("parent_id")
        if parent in children:
            children[parent].append(node["id"])
    rolled = {}

    def visit(node_id: str) -> dict:
        if node_id in rolled:
            return rolled[node_id]
        node = by_id[node_id]
        assets = Decimal("0")
        liabilities = Decimal("0")
        liquidity = Decimal("0")
        missing = []
        own = _own_contribution(node)
        if own["missing"]:
            missing.append(node_id)
        assets += own["assets"]
        liabilities += own["liabilities"]
        liquidity += own["liquidity"]
        for child_id in children[node_id]:
            child = visit(child_id)
            assets += Decimal(child["gross_assets"] or "0")
            liabilities += Decimal(child["gross_liabilities"] or "0")
            liquidity += Decimal(child["liquidity"] or "0")
            missing.extend(child["missing"])
            if child["gross_assets"] is None and child["gross_liabilities"] is None:
                if by_id[child_id].get("presence") != "declared_absent":
                    missing.append(child_id)
        complete = not missing
        rolled[node_id] = {
            "gross_assets": money(assets) if complete or assets else None,
            "gross_liabilities": money(liabilities) if complete or liabilities else None,
            "net_equity": money(assets - liabilities) if complete or assets or liabilities else None,
            "liquidity": money(liquidity) if complete or liquidity else None,
            "complete": complete,
            "missing": sorted(set(missing)),
        }
        if not complete and not assets and not liabilities:
            rolled[node_id]["gross_assets"] = None
            rolled[node_id]["gross_liabilities"] = None
            rolled[node_id]["net_equity"] = None
            rolled[node_id]["liquidity"] = None
        return rolled[node_id]

    for node in nodes:
        visit(node["id"])
    return rolled


def _own_contribution(node: dict) -> dict:
    """A node's own figure. Containers contribute only through children."""
    empty = {"assets": Decimal("0"), "liabilities": Decimal("0"),
             "liquidity": Decimal("0"), "missing": False}
    if node.get("presence") in {"inferred_absent", "declared_absent"}:
        return {**empty, "missing": node.get("presence") == "inferred_absent"}
    if node.get("kind") in {"entity", "inflow", "protection"}:
        return empty
    amount = node.get("figure", {}).get("amount")
    if amount in (None, ""):
        return {**empty, "missing": node.get("kind") not in {"entity"}}
    value = Decimal(amount)
    if node.get("kind") == "obligation" or value < 0:
        owed = -value if value < 0 else value
        return {"assets": Decimal("0"), "liabilities": owed,
                "liquidity": Decimal("0"), "missing": False}
    liquidity = value if node.get("kind") == "liquidity" else Decimal("0")
    return {"assets": value, "liabilities": Decimal("0"),
            "liquidity": liquidity, "missing": False}
