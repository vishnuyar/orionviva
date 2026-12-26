"""Infer ghost nodes and typed connections from vault evidence."""
from __future__ import annotations

import re

REF = re.compile(r"\b([A-Z][A-Z0-9]+-[A-Z0-9]+)\b")


def known_refs(projection, nodes: list[dict]) -> set[str]:
    """Account identities and declared node ids already in the graph."""
    refs = {node["id"] for node in nodes}
    refs.update(node.get("account_id", "") for node in nodes)
    for info in projection.account_infos():
        refs.add(info.account)
        if info.number:
            refs.add(info.number)
    return {item for item in refs if item}


def infer_ghosts(projection, nodes: list[dict]) -> list[dict]:
    """Name accounts that movements cite and the vault does not hold."""
    known = known_refs(projection, nodes)
    ghosts = {}
    for movement in projection.movements():
        for ref in REF.findall(movement.description or ""):
            if ref in known or ref in ghosts:
                continue
            ghosts[ref] = {
                "id": f"ghost:{ref}",
                "kind": _ghost_kind(ref, movement.description),
                "parent_id": _parent_of(movement.account, nodes),
                "name": ref,
                "presence": "inferred_absent",
                "inferred_from": {
                    "movement": movement.key,
                    "account": movement.account,
                    "date": movement.date,
                    "description": movement.description,
                    "doc_id": movement.provenance.doc_id,
                    "amount": str(movement.amount),
                },
            }
    return list(ghosts.values())


def _ghost_kind(ref: str, description: str) -> str:
    text = f"{ref} {description}".lower()
    if "policy" in text or "cover" in text or "insur" in text:
        return "protection"
    if "loan" in text or "mortgage" in text or ref.startswith("LOAN"):
        return "obligation"
    return "liquidity"


def _parent_of(account: str, nodes: list[dict]) -> str | None:
    for node in nodes:
        if node.get("account_id") == account or node["id"] == account:
            return node.get("parent_id")
    return None


def infer_flows(projection, nodes: list[dict]) -> list[dict]:
    """Verified movements that name another node become flow connections."""
    by_account = {node.get("account_id") or node["id"]: node["id"] for node in nodes}
    refs = {node["id"]: node for node in nodes}
    refs.update({node.get("name", ""): node for node in nodes})
    connections = []
    seen = set()
    for movement in projection.movements():
        source = by_account.get(movement.account)
        if not source:
            continue
        for ref in REF.findall(movement.description or ""):
            target = None
            if ref in by_account:
                target = by_account[ref]
            elif f"ghost:{ref}" in refs:
                target = f"ghost:{ref}"
            if not target or target == source:
                continue
            key = (source, target, movement.key)
            if key in seen:
                continue
            seen.add(key)
            connections.append({
                "id": f"flow:{movement.key}:{target}",
                "type": "flow",
                "from_id": source if movement.amount < 0 else target,
                "to_id": target if movement.amount < 0 else source,
                "evidence": {
                    "movement": movement.key,
                    "date": movement.date,
                    "amount": str(movement.amount),
                    "doc_id": movement.provenance.doc_id,
                    "description": movement.description,
                },
            })
    return connections
