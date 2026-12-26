"""Default containment and sample declarations for a Financial Body graph."""
from __future__ import annotations

INDIVIDUAL_ID = "entity:individual"


def default_declaration(projection) -> dict:
    """Place every seen account under one individual membrane."""
    nodes = [{
        "id": INDIVIDUAL_ID,
        "kind": "entity",
        "parent_id": None,
        "name": "Individual",
        "membrane": "individual",
        "ownership": {"form": "individual"},
    }]
    for info in projection.account_infos():
        if info.kind not in {"depository", "liability", "investment"}:
            continue
        nodes.append({
            "id": info.account,
            "kind": _kind_for(info.kind),
            "parent_id": INDIVIDUAL_ID,
            "name": info.name or info.account,
            "account_id": info.account,
            "account_kind": info.kind,
        })
    return {"nodes": nodes, "connections": [], "declared_absent": []}


def _kind_for(account_kind: str) -> str:
    if account_kind == "liability":
        return "obligation"
    if account_kind == "investment":
        return "growth"
    return "liquidity"


def merge_declaration(base: dict, overlay: dict | None) -> dict:
    """Overlay sample or vault declarations onto the default tree."""
    if not overlay:
        return base
    by_id = {node["id"]: dict(node) for node in base["nodes"]}
    for node in overlay.get("nodes", ()):
        current = by_id.get(node["id"], {})
        current.update(node)
        by_id[node["id"]] = current
    declared = list(overlay.get("declared_absent", ()))
    for node in declared:
        by_id[node["id"]] = dict(node)
        by_id[node["id"]]["presence"] = "declared_absent"
    connections = list(base.get("connections", ())) + list(overlay.get("connections", ()))
    return {
        "nodes": list(by_id.values()),
        "connections": connections,
        "declared_absent": declared,
    }
