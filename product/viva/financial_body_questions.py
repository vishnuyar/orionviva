"""Answer Financial Body viewpoint questions from deterministic graph reads.

A match walks FinancialBody.v1. Missing statements stay unstated. Figures
keep the source document the graph already holds.
"""
from __future__ import annotations

import json
import pathlib
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from .ledger.financial_body import build_graph
from .ledger.financial_body.viewpoints import (absence_rows, dependency_rows,
                                               inflow_ids, membrane_rows,
                                               nested_for, nested_pairs,
                                               resolve_node, strain_rows,
                                               visible_nodes)
from .env import locale_from_env
from .render import money
from .sample.activation import reference_day
from .session import Turn
from .tools.runner import RunResult

_FORMS = json.loads(
    (pathlib.Path(__file__).resolve().parent / "financial_body_questions.json")
    .read_text(encoding="utf-8"))["forms"]
_SPACE = re.compile(r"\s+")
_PUNCT = re.compile(r"[^\w\s]+", re.UNICODE)


def _normalize(text: str) -> str:
    """Casefold, drop punctuation, and collapse whitespace."""
    return _SPACE.sub(" ", _PUNCT.sub(" ", text.casefold())).strip()


def match_financial_body_question(question: str, graph: dict | None = None) -> dict[str, Any] | None:
    """Return the reviewed Financial Body reading for ``question``, or None."""
    asked = _normalize(question)
    if not asked:
        return None
    graph = graph or {}
    for form in _FORMS:
        template = str(form.get("question") or "")
        node_id = str(form.get("node") or "")
        if "{node}" in template:
            filled = _fill_node(asked, template, graph)
            if not filled:
                continue
            return {**form, "node_id": filled}
        if asked != _normalize(template):
            continue
        if node_id and graph:
            resolved = resolve_node(graph, node_id)
            return {**form, "node_id": resolved or node_id}
        return dict(form)
    return None


def answer_financial_body_question(vault, question: str):
    """Execute one reviewed Financial Body question, or return None."""
    graph = _graph_for(vault)
    matched = match_financial_body_question(question, graph)
    if matched is None:
        return None
    filenames = {}
    projection = vault.ledger.projection()
    if hasattr(projection, "captured_filenames"):
        filenames = dict(projection.captured_filenames() or {})
    text, figures, grade = _compose(matched, graph, filenames)
    result = RunResult(
        answered=True, text=text, figures=figures, grade=grade,
        status="answered",
        outcome_tag=f"financial_body_{matched.get('viewpoint') or 'read'}")
    result.written = {figure["id"]: figure.get("written", "")
                      for figure in figures}
    result.bindings = {figure["id"]: {"figure": figure["id"]}
                       for figure in figures}
    return Turn(question=question, result=result)


def _graph_for(vault) -> dict:
    declaration = getattr(vault, "_financial_body_declaration", None)
    return build_graph(
        vault.ledger.projection(), reference_day(vault), declaration)


def _fill_node(asked: str, template: str, graph: dict) -> str:
    prefix, suffix = template.split("{node}", 1)
    head, tail = _normalize(prefix), _normalize(suffix)
    if head and not asked.startswith(head):
        return ""
    if tail and not asked.endswith(tail):
        return ""
    middle = asked[len(head):len(asked) - len(tail) if tail else None].strip()
    if not middle:
        return ""
    return resolve_node(graph, middle)


def _compose(matched: dict, graph: dict, filenames: dict) -> tuple[str, list[dict], str]:
    viewpoint = matched.get("viewpoint")
    if viewpoint == "absence":
        return _absence(graph, filenames)
    if viewpoint == "equity":
        return _equity(graph, matched, filenames)
    if viewpoint == "membrane":
        return _membrane(graph, matched, filenames)
    if viewpoint == "dependency":
        return _dependency(graph, matched, filenames)
    return _strain(graph, filenames)


def _source(doc_id, filenames: dict) -> str:
    """Human source label: the captured filename when the vault holds one."""
    held = str(doc_id or "")
    return str(filenames.get(held) or held)


def _absence(graph: dict, filenames: dict) -> tuple[str, list[dict], str]:
    rows = absence_rows(graph)
    if not rows:
        return ("This vault holds no stale figure and no inferred-absent node.",
                [], "")
    parts = []
    figures = []
    names = {node["id"]: node.get("name", node["id"])
             for node in visible_nodes(graph)}
    for row in rows:
        if row["kind"] == "stale":
            shown = _shown_money(row.get("amount"), row.get("currency"))
            parts.append(
                f"{row['name']} is last dated {row['as_of']}"
                + (f" at {shown}" if shown else "")
                + (f" (source {_source(row['doc_id'], filenames)})" if row.get("doc_id") else "")
                + ".")
            if row.get("amount") not in (None, ""):
                figures.append(_figure(row["id"], row["name"], row["amount"],
                                       row.get("currency"), row.get("as_of"),
                                       row.get("grade"), row.get("doc_id"),
                                       shown))
        else:
            source = names.get(row.get("account") or "", row.get("account") or "")
            cite = row.get("description") or "a vault movement"
            doc = f" (source {_source(row['doc_id'], filenames)})" if row.get("doc_id") else ""
            where = f" on {source}" if source else ""
            parts.append(
                f"{row['name']} is inferred from {cite}{where}{doc}. "
                "The statement is not in this vault, so no figure is stated.")
    return (" ".join(parts), figures, _grade(figures))


def _equity(graph: dict, matched: dict, filenames: dict) -> tuple[str, list[dict], str]:
    node_id = matched.get("node_id") or ""
    pairs = [nested_for(graph, node_id)] if node_id else nested_pairs(graph)
    pairs = [pair for pair in pairs if pair]
    if not pairs:
        return ("This vault holds no nested asset and liability pair.", [], "")
    parts = []
    figures = []
    for pair in pairs:
        currency = pair.get("currency") or "USD"
        gross = _shown_money(pair.get("gross"), currency)
        debt = _shown_money(pair.get("nested_liability"), currency)
        equity = _shown_money(pair.get("net_equity"), currency)
        child_bits = []
        for child in pair.get("children") or ():
            if child.get("presence") == "inferred_absent" or child.get("amount") in (None, ""):
                child_bits.append(
                    f"{child['name']} is nested here and has no statement figure")
                continue
            owed = _shown_money(_owed(child.get("amount")), child.get("currency") or currency)
            child_bits.append(
                f"{child['name']} {owed}"
                + (f" (source {_source(child['doc_id'], filenames)})" if child.get("doc_id") else ""))
        nested = "; ".join(child_bits) if child_bits else "no nested liability"
        source = f" (source {_source(pair['doc_id'], filenames)})" if pair.get("doc_id") else ""
        parts.append(
            f"{pair['name']} is {gross} gross{source}. Nested: {nested}. "
            f"Net equity is {equity}. Nested debt is counted once.")
        if pair.get("net_equity") not in (None, ""):
            figures.append(_figure(
                pair["id"] + ":equity", pair["name"] + " equity",
                pair["net_equity"], currency, pair.get("as_of"),
                pair.get("grade"), pair.get("doc_id"), equity))
        if pair.get("gross") not in (None, ""):
            figures.append(_figure(
                pair["id"] + ":gross", pair["name"] + " gross", pair["gross"],
                currency, pair.get("as_of"), pair.get("grade"),
                pair.get("doc_id"), gross))
        if debt and pair.get("nested_liability") not in (None, "", "0"):
            figures.append(_figure(
                pair["id"] + ":nested", pair["name"] + " nested liability",
                pair["nested_liability"], currency, pair.get("as_of"),
                pair.get("grade"), pair.get("doc_id"), debt))
        for child in pair.get("children") or ():
            if child.get("presence") == "inferred_absent" or child.get("amount") in (None, ""):
                continue
            owed = _shown_money(_owed(child.get("amount")), child.get("currency") or currency)
            figures.append(_figure(
                child["id"], child["name"], _owed(child.get("amount")),
                child.get("currency") or currency, child.get("as_of"),
                child.get("grade"), child.get("doc_id"), owed))
    return (" ".join(parts), figures, _grade(figures))


def _membrane(graph: dict, matched: dict, filenames: dict) -> tuple[str, list[dict], str]:
    wanted = set(matched.get("forms") or ())
    rows = [row for row in membrane_rows(graph)
            if not wanted or row.get("membrane") in wanted]
    if not rows:
        label = " or ".join(sorted(wanted)) if wanted else "legal"
        return (f"This vault holds no {label} membrane.", [], "")
    parts = []
    figures = []
    for row in rows:
        owners = _owners(row.get("ownership") or {})
        member_bits = []
        for member in row.get("members") or ():
            if member.get("presence") == "inferred_absent" or member.get("amount") in (None, ""):
                member_bits.append(
                    f"{member['name']} has no statement figure")
                continue
            shown = _shown_money(_owed_if_needed(member), member.get("currency"))
            dated = f", as of {member['as_of']}" if member.get("as_of") else ""
            source = f", source {_source(member['doc_id'], filenames)}" if member.get("doc_id") else ""
            member_bits.append(f"{member['name']} {shown}{dated}{source}")
            figures.append(_figure(
                member["id"], member["name"], member.get("amount"),
                member.get("currency"), member.get("as_of"),
                member.get("grade"), member.get("doc_id"), shown))
        held = "; ".join(member_bits) if member_bits else "no valued node"
        parts.append(
            f"{row['name']} ({row['membrane']}{owners}): {held}.")
    return (" ".join(parts), figures, _grade(figures))


def _dependency(graph: dict, matched: dict, filenames: dict) -> tuple[str, list[dict], str]:
    if matched.get("start") == "inflow":
        starts = inflow_ids(graph)
        lead = "If the paycheck stops"
    else:
        node_id = matched.get("node_id") or ""
        starts = [node_id] if node_id else []
        names = {node["id"]: node.get("name", node["id"])
                 for node in visible_nodes(graph)}
        lead = f"From {names.get(node_id, 'that node')}"
    if not starts:
        return ("This vault does not hold that node.", [], "")
    rows = dependency_rows(graph, starts)
    if not rows:
        return (f"{lead}, this graph shows no downstream connection.", [], "")
    parts = [f"{lead}, these connections follow:"]
    figures = []
    for row in rows:
        evidence = row.get("evidence") or {}
        doc = evidence.get("doc_id") or ""
        kind = _edge_word(row.get("type"), row.get("presence"))
        bit = f"{row['from_name']} {kind} {row['to_name']}"
        flow_amount = evidence.get("amount")
        if flow_amount not in (None, "") and row.get("presence") != "inferred_absent":
            shown = _shown_money(_owed(flow_amount), "USD")
            bit += f" {shown}"
        if doc:
            bit += f" (source {_source(doc, filenames)})"
        if row.get("presence") == "inferred_absent":
            inferred = (row.get("inferred_from") or {}).get("description") or ""
            bit += ". The statement is not in this vault, so no figure is stated"
            if inferred:
                bit += f"; inferred from {inferred}"
        elif (row.get("figure") or {}).get("amount") not in (None, ""):
            figure = row["figure"]
            shown = _shown_money(figure.get("amount"), figure.get("currency"))
            figures.append(_figure(
                row["to_id"], row["to_name"], figure.get("amount"),
                figure.get("currency"), figure.get("as_of"),
                figure.get("grade"), figure.get("doc_id") or doc, shown))
        parts.append(bit + ".")
    return (" ".join(parts), figures, _grade(figures))


def _strain(graph: dict, filenames: dict) -> tuple[str, list[dict], str]:
    rows = strain_rows(graph)
    if not rows:
        return ("This graph shows no watch or strain signal.", [], "")
    parts = []
    figures = []
    for row in rows:
        why = _why(row, filenames)
        parts.append(f"{row['name']} shows {row['state']}: {why}")
        figure = row.get("figure") or {}
        if figure.get("amount") not in (None, ""):
            shown = _shown_money(figure.get("amount"), figure.get("currency"))
            figures.append(_figure(
                row["id"], row["name"], figure.get("amount"),
                figure.get("currency"), figure.get("as_of"),
                figure.get("grade"), figure.get("doc_id"), shown))
        thin = row.get("thin_equity")
        if thin:
            shown = _shown_money(thin.get("net_equity"), thin.get("currency"))
            figures.append(_figure(
                row["id"] + ":equity", row["name"] + " equity",
                thin.get("net_equity"), thin.get("currency"),
                thin.get("as_of"), thin.get("grade"), thin.get("doc_id"),
                shown))
    return (" ".join(parts), figures, _grade(figures))


def _ratio_percent(value: object) -> str:
    """Write a locked ratio as a percentage, such as 8.8%."""
    try:
        ratio = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return str(value)
    pct = (ratio * Decimal("100")).quantize(Decimal("0.1"))
    text = format(pct, "f")
    if text.endswith(".0"):
        text = text[:-2]
    return f"{text}%"


def _why(row: dict, filenames: dict) -> str:
    bits = []
    figure = row.get("figure") or {}
    source = f" source {_source(figure['doc_id'], filenames)}" if figure.get("doc_id") else ""
    for metric in row.get("metrics") or ():
        name = metric.get("name")
        value = metric.get("value")
        evidence = metric.get("evidence") or {}
        doc = evidence.get("doc_id") or figure.get("doc_id") or ""
        cite = f" (source {_source(doc, filenames)})" if doc else ""
        if name == "utilization":
            bits.append(f"utilization {_ratio_percent(value)}{cite}")
        elif name == "apr_drag":
            bits.append(f"APR {value}%{cite}")
        elif name == "reserve_runway_months":
            bits.append(f"reserve runway {value} months{cite}")
        elif name == "debt_service_ratio":
            bits.append(f"debt service {_ratio_percent(value)}{cite}")
        elif name == "equity_ratio":
            bits.append(f"equity ratio {_ratio_percent(value)}{cite}")
    thin = row.get("thin_equity")
    if thin:
        bits.append(
            f"net equity {_shown_money(thin.get('net_equity'), thin.get('currency'))} "
            f"on {_shown_money(thin.get('gross'), thin.get('currency'))} gross "
            f"(ratio {_ratio_percent(thin.get('ratio'))})"
            + (f", source {_source(thin['doc_id'], filenames)}" if thin.get("doc_id") else ""))
    if figure.get("amount") not in (None, "") and not bits:
        bits.append(_shown_money(figure.get("amount"), figure.get("currency")) + source)
    return "; ".join(bits) + "." if bits else "the graph marks this node."


def _owners(ownership: dict) -> str:
    form = ownership.get("form")
    if form == "joint":
        holders = ownership.get("holders") or ()
        named = ", ".join(
            f"{item.get('name')} {item.get('share')}" for item in holders
            if item.get("name"))
        return f"; {named}" if named else ""
    if form == "trust":
        bits = []
        if ownership.get("trustee"):
            bits.append(f"trustee {ownership['trustee']}")
        if ownership.get("beneficiary"):
            bits.append(f"beneficiary {ownership['beneficiary']}")
        return "; " + ", ".join(bits) if bits else ""
    if ownership.get("holder"):
        return f"; {ownership['holder']}"
    return ""


def _edge_word(kind: str, presence: str) -> str:
    if presence == "inferred_absent":
        return "implies"
    if kind == "flow":
        return "funds"
    if kind == "collateral":
        return "secures"
    if kind == "protection":
        return "shields"
    if kind == "implies":
        return "implies"
    if kind == "reconciliation":
        return "reconciles"
    return "connects to"


def _shown_money(amount, currency) -> str:
    if amount in (None, ""):
        return ""
    raw = str(amount)
    shown = raw[1:] if raw.startswith("-") else raw
    return str(money(shown, currency or "USD", locale=locale_from_env()))


def _owed(amount) -> str | None:
    if amount in (None, ""):
        return None
    text = str(amount)
    return text[1:] if text.startswith("-") else text


def _owed_if_needed(member: dict):
    amount = member.get("amount")
    if member.get("kind") == "obligation":
        return _owed(amount)
    return amount


def _figure(fid, what, amount, currency, dated, grade, doc_id, written) -> dict:
    figure = {
        "id": fid,
        "what": what,
        "written": written,
        "grade": grade or "",
        "record_ids": [doc_id] if doc_id else [],
    }
    if amount not in (None, ""):
        figure["value"] = str(amount)
        figure["quantity"] = "balance"
        figure["kind"] = "financial"
        figure["currency"] = currency or "USD"
    if dated:
        figure["dated"] = dated
    return figure


def _grade(figures: list[dict]) -> str:
    grades = [figure.get("grade") for figure in figures if figure.get("grade")]
    if not grades:
        return ""
    order = ("conflicted", "unverified", "corroborated", "verified")
    for grade in order:
        if grade in grades:
            return grade
    return grades[0]
