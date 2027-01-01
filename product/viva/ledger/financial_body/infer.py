"""Infer ghost nodes and typed connections from vault evidence."""
from __future__ import annotations

import re

REF = re.compile(r"\b([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\b")
INTERNAL = re.compile(r"^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$")
LEAD = re.compile(
    r"^(?:transfer|payment|open|wire)\s+(?:to|from)\s+|^(?:open|transfer|payment)\s+",
    re.I)
TAIL = re.compile(r"\s+(?:premium|installment|mortgage installment)$", re.I)


def known_refs(projection, nodes: list[dict]) -> set[str]:
    """Account identities, names, and source refs already in the graph."""
    refs = {node["id"] for node in nodes}
    refs.update(node.get("account_id", "") for node in nodes)
    refs.update(node.get("name", "") for node in nodes)
    for info in projection.account_infos():
        refs.add(info.account)
        if info.number:
            refs.add(info.number)
        if info.name:
            refs.add(info.name)
    refs.update(_stored_refs(projection))
    return {item for item in refs if item}


def infer_ghosts(projection, nodes: list[dict]) -> list[dict]:
    """Name unseen accounts that movements cite, without internal codes."""
    ghosts, _ = cited_gaps(projection, nodes)
    return ghosts


def infer_flows(projection, nodes: list[dict]) -> list[dict]:
    """Verified movements that name another node become flow connections."""
    _, gap_ids = cited_gaps(projection, nodes)
    by_account = {node.get("account_id") or node["id"]: node["id"] for node in nodes}
    connections = []
    seen = set()
    for movement in projection.movements():
        source = by_account.get(movement.account)
        if not source:
            continue
        for ref in REF.findall(movement.description or ""):
            target = by_account.get(ref) or gap_ids.get(ref)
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


def cited_gaps(projection, nodes: list[dict]) -> tuple[list[dict], dict[str, str]]:
    """Collapse cited unseen accounts onto one human-named ghost each."""
    known = known_refs(projection, nodes)
    held_names = {str(node.get("name") or "").strip().lower()
                  for node in nodes
                  if node.get("name") and not str(node.get("id", "")).startswith("ghost:")}
    existing = {str(node.get("name") or "").strip().lower(): node["id"]
                for node in nodes if str(node.get("id", "")).startswith("ghost:")}
    ghosts: dict[str, dict] = {}
    gap_ids: dict[str, str] = {}
    used_ids: set[str] = {node["id"] for node in nodes}
    for movement in projection.movements():
        description = movement.description or ""
        for ref in REF.findall(description):
            if ref in known or ref in gap_ids:
                continue
            label = human_label(description, ref)
            if not label or label.lower() in held_names:
                continue
            key = label.lower()
            if key not in ghosts:
                ghost_id = existing.get(key) or _ghost_id(label, used_ids)
                used_ids.add(ghost_id)
                ghosts[key] = {
                    "id": ghost_id,
                    "kind": _ghost_kind(ref, description),
                    "parent_id": _parent_of(movement.account, nodes),
                    "name": label,
                    "presence": "inferred_absent",
                    "inferred_from": {
                        "movement": movement.key,
                        "account": movement.account,
                        "date": movement.date,
                        "description": description,
                        "doc_id": movement.provenance.doc_id,
                        "amount": str(movement.amount),
                    },
                }
            gap_ids[ref] = ghosts[key]["id"]
    return list(ghosts.values()), gap_ids


def human_label(description: str, ref: str) -> str:
    """Read a counterparty or issuer name from the movement text."""
    text = REF.sub(" ", description or "")
    text = re.sub(r"\s+", " ", text).strip(" -")
    text = LEAD.sub("", text).strip(" -")
    text = TAIL.sub("", text).strip(" -")
    if not text or INTERNAL.fullmatch(text):
        return ""
    return text


def _stored_refs(projection) -> set[str]:
    core = getattr(projection, "core", None)
    stored = getattr(core, "_instrument_account_refs", {}) if core is not None else {}
    refs = set()
    for rows in stored.values():
        for row in rows:
            reference = row.get("reference") if isinstance(row, dict) else ""
            if reference:
                refs.add(reference)
    return refs


def _ghost_id(label: str, used: set[str]) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-") or "gap"
    ghost_id = f"ghost:{slug}"
    suffix = 2
    while ghost_id in used:
        ghost_id = f"ghost:{slug}-{suffix}"
        suffix += 1
    return ghost_id


def _ghost_kind(ref: str, description: str) -> str:
    text = f"{ref} {description}".lower()
    if "policy" in text or "cover" in text or "insur" in text:
        return "protection"
    if "loan" in text or "mortgage" in text or ref.startswith("LOAN"):
        return "obligation"
    if ref.startswith("CARD") or " card" in f" {text}":
        return "obligation"
    if ref.startswith("BROKER") or "broker" in text:
        return "growth"
    return "liquidity"


def _parent_of(account: str, nodes: list[dict]) -> str | None:
    for node in nodes:
        if node.get("account_id") == account or node["id"] == account:
            return node.get("parent_id")
    return None
