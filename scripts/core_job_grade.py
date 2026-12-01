"""Deterministic grading for the core-job check.

Compares spoken figures and their source filenames to the hand-computed truth
file. Nothing here calls a model or imports the product.
"""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path


def load_truth(path: Path) -> dict:
    truth = json.loads(Path(path).read_text(encoding="utf-8"))
    problems = arithmetic_problems(truth)
    if problems:
        raise ValueError("truth file does not reconcile: " + "; ".join(problems))
    return truth


def arithmetic_problems(truth: dict) -> list[str]:
    """Recompute every closing and the net from the printed lines."""
    problems = []
    assets = Decimal("0")
    owed = Decimal("0")
    for account in truth["accounts"]:
        closing = Decimal(account["opening"])
        for line in account["lines"]:
            closing += Decimal(line["delta"])
        expected = Decimal(account["closing"])
        if closing != expected:
            problems.append(
                f"{account['role']} opening + lines = {closing} but closing is {expected}")
        if account["quantity"] == "balance":
            assets += expected
        elif account["quantity"] == "owed":
            owed += expected
        else:
            problems.append(f"{account['role']} has unknown quantity {account['quantity']}")
    net = assets - owed
    stated = Decimal(truth["net_worth"]["amount"])
    if net != stated:
        problems.append(f"assets {assets} - owed {owed} = {net} but net worth is {stated}")
    sources = [account["filename"] for account in truth["accounts"]]
    if list(truth["net_worth"]["sources"]) != sources:
        problems.append("net worth sources are not the account statement filenames")
    return problems


def grade(truth: dict, figures: list[dict]) -> dict:
    """Compare one combined list of spoken figures to the truth file.

    ``figures`` are the conversation receipts: ``value``, ``quantity``,
    ``currency``, ``dated``, ``what``, ``written``, and ``evidence_links``
    whose ``label`` is the captured filename.
    """
    rows = [_net_row(truth, figures)]
    rows.extend(_account_row(account, figures, truth["currency"])
                for account in truth["accounts"])
    return {
        "passed": all(row["ok"] for row in rows),
        "rows": rows,
    }


def format_report(result: dict) -> str:
    header = (f"{'figure':<22} {'expected':>14} {'actual':>14} "
              f"{'dated':<12} sources")
    lines = [header, "-" * len(header)]
    for row in result["rows"]:
        lines.append(
            f"{row['figure']:<22} {row['expected']:>14} {row['actual']:>14} "
            f"{row['dated']:<12} {row['sources']}")
        for note in row["notes"]:
            lines.append(f"  {note}")
    lines.append("PASSED" if result["passed"] else "FAILED")
    return "\n".join(lines)


def _net_row(truth: dict, figures: list[dict]) -> dict:
    spec = truth["net_worth"]
    chosen = _pick(figures, quantity="net_worth", currency=spec["currency"],
                   filename="", last4="")
    return _compare(
        "net worth",
        Decimal(spec["amount"]),
        spec["sources"],
        spec.get("dated_on_or_after", spec["measured_on"]),
        date_mode="on_or_after",
        chosen=chosen)


def _account_row(account: dict, figures: list[dict], currency: str) -> dict:
    chosen = _pick(figures, quantity=account["quantity"], currency=currency,
                   filename=account["filename"], last4=account["last4"])
    label = f"{account['role']} {account['last4']}"
    return _compare(
        label,
        Decimal(account["closing"]),
        [account["filename"]],
        account["closing_date"],
        date_mode="exact",
        chosen=chosen)


def _pick(figures, *, quantity, currency, filename, last4):
    pool = [fig for fig in figures
            if fig.get("quantity") == quantity and (fig.get("currency") or currency) == currency]
    if filename:
        cited = [fig for fig in pool if filename in _labels(fig)]
        if cited:
            return cited[0]
    if last4:
        named = [fig for fig in pool if last4 in _blob(fig)]
        if named:
            return named[0]
    if quantity == "net_worth" and pool:
        return pool[0]
    return None


def _compare(figure, expected, sources, dated, *, date_mode, chosen) -> dict:
    notes = []
    if chosen is None:
        return {
            "figure": figure, "expected": _money(expected), "actual": "(missing)",
            "dated": "(missing)", "sources": "expected " + ", ".join(sources),
            "notes": ["no spoken figure matched"], "ok": False,
        }
    actual = _decimal(chosen.get("value"))
    actual_labels = _labels(chosen)
    missing = [name for name in sources if name not in actual_labels]
    extra = [name for name in actual_labels if name not in sources]
    if actual is None or actual != expected:
        shown_amount = "(unreadable)" if actual is None else _money(actual)
        notes.append(f"amount: expected {_money(expected)}, actual {shown_amount}")
    if missing:
        notes.append("missing source: " + ", ".join(missing))
    if extra:
        notes.append("extra source: " + ", ".join(extra))
    actual_dated = str(chosen.get("dated") or "")
    if date_mode == "exact":
        if actual_dated != dated:
            notes.append(f"dated: expected {dated}, actual {actual_dated or '(none)'}")
    elif actual_dated < dated:
        notes.append(f"dated: expected on or after {dated}, actual {actual_dated or '(none)'}")
    shown = ", ".join(actual_labels) if actual_labels else "(none)"
    return {
        "figure": figure,
        "expected": _money(expected),
        "actual": "(unreadable)" if actual is None else _money(actual),
        "dated": actual_dated or "(none)",
        "sources": f"expected {', '.join(sources)}; actual {shown}",
        "notes": notes,
        "ok": not notes and actual is not None,
    }


def _labels(figure: dict) -> list[str]:
    labels = []
    for link in figure.get("evidence_links") or []:
        label = str(link.get("label") or "")
        if label and label not in labels:
            labels.append(label)
    return labels


def _blob(figure: dict) -> str:
    parts = [str(figure.get("what") or ""), str(figure.get("written") or "")]
    parts.extend(str(item) for item in figure.get("record_ids") or [])
    subject = figure.get("subject")
    if isinstance(subject, dict):
        parts.extend(str(value) for value in subject.values())
    return " ".join(parts)


def _decimal(value):
    try:
        amount = Decimal(str(value))
    except Exception:
        return None
    return amount if amount.is_finite() else None


def _money(amount: Decimal) -> str:
    return f"{amount:.2f}"
