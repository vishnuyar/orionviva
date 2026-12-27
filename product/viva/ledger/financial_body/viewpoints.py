"""Deterministic Financial Body viewpoint reads.

Each read walks the graph the vault already holds. A missing figure stays
missing. Nested debt is counted once through ``parent_id``.
"""
from __future__ import annotations

from decimal import Decimal


TRAVERSE = ("flow", "collateral", "protection", "reconciliation")


def nodes_by_id(graph: dict) -> dict[str, dict]:
    """Index visible graph nodes by id."""
    return {node["id"]: node for node in graph.get("nodes", ())}


def visible_nodes(graph: dict) -> list[dict]:
    """Live nodes plus evidence-driven ghosts, without duplicate inferred refs."""
    nodes = [_enrich_inferred(node, graph) for node in graph.get("nodes", ())]
    declared = [node for node in nodes
                if node.get("presence") == "inferred_absent"
                and not str(node.get("id", "")).startswith("ghost:")]
    descriptions = {
        str((node.get("inferred_from") or {}).get("description") or "")
        for node in declared
    }
    descriptions.discard("")
    has_mortgage = any(
        (node.get("health") or {}).get("role") == "secured_obligation"
        and node.get("presence") != "inferred_absent"
        for node in nodes)
    visible = []
    for node in nodes:
        node_id = str(node.get("id", ""))
        if not node_id.startswith("ghost:"):
            visible.append(node)
            continue
        inferred = str((node.get("inferred_from") or {}).get("description") or "")
        if inferred in descriptions:
            continue
        if has_mortgage and "mortgage" in inferred.lower():
            continue
        visible.append(node)
    return visible


def absence_rows(graph: dict) -> list[dict]:
    """Stale figures and inferred-absent ghosts, with the provenance that named them."""
    rows = []
    for node in visible_nodes(graph):
        presence = node.get("presence")
        if presence == "present_stale":
            figure = node.get("figure") or {}
            rows.append({
                "id": node["id"],
                "name": node.get("name", node["id"]),
                "kind": "stale",
                "as_of": figure.get("as_of") or (node.get("health") or {}).get(
                    "clarity", {}).get("as_of", ""),
                "amount": figure.get("amount"),
                "currency": figure.get("currency", ""),
                "grade": figure.get("grade", ""),
                "doc_id": figure.get("doc_id", ""),
            })
        elif presence == "inferred_absent":
            inferred = node.get("inferred_from") or {}
            rows.append({
                "id": node["id"],
                "name": node.get("name", node["id"]),
                "kind": "inferred_absent",
                "description": inferred.get("description", ""),
                "account": inferred.get("account", ""),
                "doc_id": inferred.get("doc_id", ""),
                "date": inferred.get("date", ""),
                "amount": None,
            })
    return rows


def nested_pairs(graph: dict) -> list[dict]:
    """Each parent that holds a nested child, with rollup figures."""
    by_id = nodes_by_id(graph)
    children: dict[str, list[str]] = {node_id: [] for node_id in by_id}
    for node in graph.get("nodes", ()):
        parent = node.get("parent_id")
        if parent in children:
            children[parent].append(node["id"])
    pairs = []
    for parent_id, child_ids in children.items():
        nested = [by_id[child_id] for child_id in child_ids
                  if by_id[child_id].get("kind") != "entity"]
        if not nested:
            continue
        parent = by_id[parent_id]
        if parent.get("kind") == "entity":
            continue
        pairs.append(_pair(parent, nested))
    return pairs


def nested_for(graph: dict, node_id: str) -> dict | None:
    """The nested pair for one parent, or the parent of a nested child."""
    by_id = nodes_by_id(graph)
    node = by_id.get(node_id)
    if node is None:
        return None
    parent_id = node.get("parent_id")
    if node.get("kind") == "obligation" and parent_id in by_id:
        node_id = parent_id
        node = by_id[node_id]
    children = [item for item in graph.get("nodes", ())
                if item.get("parent_id") == node_id
                and item.get("kind") != "entity"]
    if not children and node.get("kind") not in {"real_asset", "growth"}:
        return None
    return _pair(node, children)


def membrane_rows(graph: dict) -> list[dict]:
    """Nodes grouped by legal membrane, with ownership and sourced figures."""
    by_id = nodes_by_id(graph)
    rows = []
    for node in visible_nodes(graph):
        if node.get("kind") != "entity":
            continue
        membrane = node.get("membrane") or (node.get("ownership") or {}).get("form")
        if not membrane:
            continue
        members = []
        for child in visible_nodes(graph):
            if _membrane_of(child, by_id) != node["id"]:
                continue
            if child.get("kind") == "entity":
                continue
            members.append(_member(child))
        rows.append({
            "id": node["id"],
            "name": node.get("name", node["id"]),
            "membrane": membrane,
            "ownership": node.get("ownership") or {},
            "rollup": node.get("rollup") or {},
            "members": members,
        })
    return rows


def dependency_rows(graph: dict, start_ids: list[str]) -> list[dict]:
    """Downstream nodes reached by typed connections from the named starts."""
    visible = {node["id"]: node for node in visible_nodes(graph)}
    outgoing: dict[str, list[dict]] = {node_id: [] for node_id in visible}
    for edge in graph.get("connections", ()):
        if edge.get("type") not in TRAVERSE:
            continue
        source, target = edge.get("from_id"), edge.get("to_id")
        if source in outgoing and target in visible:
            outgoing[source].append(edge)
    for node in visible.values():
        inferred = node.get("inferred_from") or {}
        source = inferred.get("account")
        if (node.get("presence") == "inferred_absent" and source in outgoing
                and node["id"] not in start_ids):
            outgoing[source].append({
                "type": "implies",
                "from_id": source,
                "to_id": node["id"],
                "evidence": inferred,
            })
    seen = set(start_ids)
    queue = list(start_ids)
    rows = []
    while queue:
        current = queue.pop(0)
        for edge in outgoing.get(current, ()):
            target = edge["to_id"]
            node = visible.get(target)
            if node is None:
                continue
            rows.append({
                "from_id": current,
                "from_name": visible.get(current, {}).get("name", current),
                "to_id": target,
                "to_name": node.get("name", target),
                "type": edge.get("type"),
                "presence": node.get("presence"),
                "figure": node.get("figure"),
                "inferred_from": node.get("inferred_from"),
                "evidence": edge.get("evidence") or {},
            })
            if target not in seen:
                seen.add(target)
                queue.append(target)
    return rows


def strain_rows(graph: dict) -> list[dict]:
    """Nodes whose vitality is watch or strain, plus thin nested equity."""
    rows = []
    for node in visible_nodes(graph):
        vitality = ((node.get("health") or {}).get("vitality") or {})
        state = vitality.get("state")
        metrics = list(vitality.get("metrics") or ())
        thin = _thin_equity(node)
        if state not in {"watch", "strain"} and thin is None:
            continue
        rows.append({
            "id": node["id"],
            "name": node.get("name", node["id"]),
            "state": "strain" if thin is not None and state == "calm" else state,
            "metrics": metrics,
            "thin_equity": thin,
            "figure": node.get("figure"),
            "rollup": node.get("rollup") or {},
            "clarity": ((node.get("health") or {}).get("clarity") or {}),
        })
    return rows


def inflow_ids(graph: dict) -> list[str]:
    """Inflow node ids in the graph."""
    return [node["id"] for node in visible_nodes(graph)
            if node.get("kind") == "inflow"]


def resolve_node(graph: dict, phrase: str) -> str:
    """The one visible node named by ``phrase``, or empty if none or many."""
    held = _fold(phrase)
    if not held:
        return ""
    labels = _labels(graph)
    exact = _unique([node_id for label, node_id in labels if label == held])
    if exact:
        return exact
    partial = _unique([
        node_id for label, node_id in labels
        if held in label.split() or label.endswith(" " + held)
    ])
    if partial:
        return partial
    candidates = _unique_list([
        node_id for label, node_id in labels
        if held in label.split() or label.endswith(" " + held)
    ])
    if "joint" in held or "trust" in held:
        return ""
    by_id = nodes_by_id(graph)
    individual = [node_id for node_id in candidates
                  if _membrane_form(by_id.get(node_id), by_id) == "individual"]
    return individual[0] if len(individual) == 1 else ""


def _pair(parent: dict, children: list[dict]) -> dict:
    rollup = parent.get("rollup") or {}
    figure = parent.get("figure") or {}
    return {
        "id": parent["id"],
        "name": parent.get("name", parent["id"]),
        "gross": rollup.get("gross_assets") or figure.get("amount"),
        "nested_liability": rollup.get("gross_liabilities"),
        "net_equity": rollup.get("net_equity"),
        "currency": figure.get("currency") or "USD",
        "doc_id": figure.get("doc_id", ""),
        "as_of": figure.get("as_of", ""),
        "grade": figure.get("grade", ""),
        "children": [_member(child) for child in children],
    }


def _member(node: dict) -> dict:
    figure = node.get("figure") or {}
    inferred = node.get("inferred_from") or {}
    return {
        "id": node["id"],
        "name": node.get("name", node["id"]),
        "kind": node.get("kind"),
        "presence": node.get("presence"),
        "amount": None if node.get("presence") == "inferred_absent"
        else figure.get("amount"),
        "currency": figure.get("currency", ""),
        "as_of": figure.get("as_of", ""),
        "grade": figure.get("grade", ""),
        "doc_id": figure.get("doc_id") or inferred.get("doc_id", ""),
        "inferred_from": inferred,
    }


def _membrane_of(node: dict, by_id: dict[str, dict]) -> str:
    current = node
    seen = set()
    while current and current["id"] not in seen:
        seen.add(current["id"])
        if current.get("kind") == "entity":
            return current["id"]
        current = by_id.get(current.get("parent_id") or "")
    return ""


def _thin_equity(node: dict) -> dict | None:
    if node.get("kind") != "real_asset":
        return None
    rollup = node.get("rollup") or {}
    gross = rollup.get("gross_assets")
    equity = rollup.get("net_equity")
    if gross in (None, "") or equity in (None, ""):
        return None
    assets = Decimal(gross)
    if assets <= 0:
        return None
    ratio = (Decimal(equity) / assets).quantize(Decimal("0.0001"))
    if ratio >= Decimal("0.20"):
        return None
    figure = node.get("figure") or {}
    return {
        "gross": gross,
        "nested_liability": rollup.get("gross_liabilities"),
        "net_equity": equity,
        "ratio": str(ratio),
        "doc_id": figure.get("doc_id", ""),
        "currency": figure.get("currency") or "USD",
        "grade": figure.get("grade", ""),
        "as_of": figure.get("as_of", ""),
    }


def _labels(graph: dict) -> list[tuple[str, str]]:
    found = []
    for node in visible_nodes(graph):
        name = _fold(node.get("name") or "")
        node_id = node["id"]
        if name:
            found.append((name, node_id))
        parts = name.split()
        if parts:
            found.append((parts[-1], node_id))
        if node.get("kind") == "real_asset":
            found.append(("home", node_id))
        if node.get("kind") == "inflow":
            found.append(("paycheck", node_id))
            found.append(("wages", node_id))
        if node.get("kind") == "protection":
            found.append(("cover", node_id))
    found.sort(key=lambda item: len(item[0]), reverse=True)
    return found


def _enrich_inferred(node: dict, graph: dict) -> dict:
    """Copy movement provenance onto a declared ghost that named only a description."""
    if node.get("presence") != "inferred_absent":
        return node
    inferred = dict(node.get("inferred_from") or {})
    if inferred.get("doc_id"):
        return node
    description = str(inferred.get("description") or "")
    if not description:
        return node
    for other in graph.get("nodes", ()):
        held = other.get("inferred_from") or {}
        if str(held.get("description") or "") != description:
            continue
        if not held.get("doc_id"):
            continue
        merged = dict(node)
        merged["inferred_from"] = {**held, **inferred, "doc_id": held["doc_id"],
                                   "date": held.get("date", ""),
                                   "amount": held.get("amount", "")}
        return merged
    return node


def _fold(text: str) -> str:
    return " ".join(str(text).casefold().split())


def _unique(ids: list[str]) -> str:
    held = _unique_list(ids)
    return held[0] if len(held) == 1 else ""


def _unique_list(ids: list[str]) -> list[str]:
    found = []
    for node_id in ids:
        if node_id not in found:
            found.append(node_id)
    return found


def _membrane_form(node: dict | None, by_id: dict[str, dict]) -> str:
    if not node:
        return ""
    membrane_id = _membrane_of(node, by_id)
    membrane = by_id.get(membrane_id) or {}
    return str(membrane.get("membrane")
               or (membrane.get("ownership") or {}).get("form") or "")
