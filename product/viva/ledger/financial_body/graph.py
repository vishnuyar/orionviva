"""Build the recursive Financial Body graph from a vault projection."""
from __future__ import annotations

from ...domain.financial_body import CONTRACT, KINDS, PRESENCE, require_member
from .declare import default_declaration, merge_declaration
from .health import age_days, clarity_of, structural_role, vitality_of
from .infer import infer_flows, infer_ghosts
from .measure import account_figures, money, stale_against
from .rollups import rollup_tree


def build_graph(projection, read_on: str, declaration: dict | None = None) -> dict:
    """Return nodes, connections, health, rollups, and provenance."""
    figures = account_figures(projection, read_on)
    declared = merge_declaration(default_declaration(projection), declaration)
    nodes = [_prepare(node, figures, read_on) for node in declared["nodes"]]
    known = {node["id"] for node in nodes}
    for ghost in infer_ghosts(projection, nodes):
        if ghost["id"] not in known:
            nodes.append(_prepare(ghost, figures, read_on))
            known.add(ghost["id"])
    _attach_parent_kinds(nodes)
    seed = _seed_metrics(nodes, figures)
    for node in nodes:
        node["role"] = structural_role(node)
        node["health"] = {
            "role": node["role"],
            "vitality": vitality_of(node, figures, seed),
            "clarity": clarity_of(node["presence"], node.get("as_of", ""),
                                  read_on, age_days(node.get("as_of", ""), read_on)),
        }
        if node["presence"] == "declared_absent":
            node["figure"] = None
    connections = _connections(declared.get("connections", ()),
                               infer_flows(projection, nodes), nodes)
    rolled = rollup_tree(nodes)
    visible = [node for node in nodes if node["presence"] != "declared_absent"]
    return {
        "contract": CONTRACT,
        "read_on": read_on,
        "nodes": [_public(node, rolled.get(node["id"])) for node in visible],
        "declared_absent": [_public(node, None) for node in nodes
                            if node["presence"] == "declared_absent"],
        "connections": connections,
        "roots": [node["id"] for node in visible if not node.get("parent_id")],
    }


def _prepare(node: dict, figures: dict, read_on: str) -> dict:
    prepared = dict(node)
    require_member(prepared.get("kind", ""), KINDS, "kind")
    account_id = prepared.get("account_id")
    figure = figures.get(account_id) if account_id else None
    if prepared.get("presence") == "declared_absent":
        prepared["figure"] = None
        return prepared
    if figure:
        prepared["figure"] = {
            "amount": money(figure["amount"]),
            "currency": figure["currency"],
            "as_of": figure["as_of"],
            "grade": figure["grade"],
            "doc_id": figure["proves"],
        }
        prepared["as_of"] = figure["as_of"]
        prepared["presence"] = (
            "present_stale" if stale_against(figure["as_of"], read_on)
            else "present_current")
    elif prepared.get("figure"):
        as_of = prepared["figure"].get("as_of", "")
        prepared["as_of"] = as_of
        prepared.setdefault(
            "presence",
            "present_stale" if stale_against(as_of, read_on) else "present_current")
    elif prepared.get("presence") == "inferred_absent":
        prepared["figure"] = None
    elif prepared["kind"] in {"entity", "inflow", "protection"}:
        prepared.setdefault("presence", "present_current")
    else:
        prepared["presence"] = "inferred_absent"
        prepared["figure"] = None
    require_member(prepared["presence"], PRESENCE, "presence")
    if prepared["presence"] == "inferred_absent":
        prepared["figure"] = None
    return prepared


def _attach_parent_kinds(nodes: list[dict]) -> None:
    by_id = {node["id"]: node for node in nodes}
    for node in nodes:
        parent = by_id.get(node.get("parent_id") or "")
        if parent:
            node["parent_kind"] = parent.get("kind")
            if parent.get("kind") == "real_asset" and node.get("kind") == "obligation":
                node["secured"] = True


def _seed_metrics(nodes: list[dict], figures: dict) -> dict:
    income = None
    outflow = None
    for node in nodes:
        if node.get("kind") == "inflow" and node.get("monthly_gross"):
            income = node["monthly_gross"]
        if node.get("monthly_outflow"):
            outflow = node["monthly_outflow"]
    return {"monthly_income": income, "monthly_outflow": outflow}


def _connections(declared, inferred, nodes) -> list[dict]:
    ids = {node["id"] for node in nodes}
    out = []
    seen = set()
    for row in list(declared) + list(inferred):
        if row.get("from_id") not in ids or row.get("to_id") not in ids:
            continue
        key = (row.get("type"), row.get("from_id"), row.get("to_id"), row.get("id"))
        if key in seen:
            continue
        seen.add(key)
        out.append(row)
    return out


def _public(node: dict, rolled: dict | None) -> dict:
    payload = {
        "id": node["id"],
        "kind": node["kind"],
        "parent_id": node.get("parent_id"),
        "name": node.get("name", node["id"]),
        "presence": node["presence"],
        "membrane": node.get("membrane"),
        "ownership": node.get("ownership"),
        "figure": node.get("figure"),
        "health": node.get("health"),
        "inferred_from": node.get("inferred_from"),
        "rollup": rolled,
    }
    return payload
