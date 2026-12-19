"""Answer reviewed core ledger questions without naming a model.

The matcher accepts only the reviewed forms in ``core_questions.json``, plus
the same forms with one vault account identity filled in. A match lowers to
the same AnswerProgram validation, registry reads, and deterministic binding
the model path uses, so every figure still carries its source and grade.
"""

from __future__ import annotations

import json
import pathlib
import re
from typing import Any

_FORMS = json.loads(
    (pathlib.Path(__file__).resolve().parent / "core_questions.json")
    .read_text(encoding="utf-8"))["forms"]
_SPACE = re.compile(r"\s+")
_PUNCT = re.compile(r"[^\w\s]+", re.UNICODE)

_FAMILY_CLAIMS = {
    "net_worth": ("net_worth",),
    "named_account_balance": ("balance", "measurement_date"),
    "credit_card_debt": ("card_debt",),
    "needs_attention": ("attention_items",),
}

_READS = {
    "balances": {
        "kind": "account_inventory",
        "text": "Supported account balances: {rows}.",
        "args": {"entity": "balances"},
        "quantity": "",
    },
    "spending": {
        "kind": "spending_by_category",
        "text": "Recorded spending by category and its total: {rows}.",
        "args": {"entity": "aggregate", "metric": "spending",
                 "group_by": "category"},
        "quantity": "spending",
    },
    "surplus": {
        "kind": "period_surplus",
        "text": "Attributed income, counted spending and their supported surplus: {rows}.",
        "args": {"entity": "aggregate", "metric": "surplus"},
        "quantity": "",
    },
    "stalest_balance": {
        "kind": "stalest_balance",
        "text": "The oldest measured account balance and its evidence date: {rows}.",
        "args": {"entity": "aggregate", "metric": "stalest_balance"},
        "quantity": "",
        "shape": "stalest",
    },
}


def _normalize(text: str) -> str:
    """Casefold, drop punctuation, and collapse whitespace."""
    return _SPACE.sub(" ", _PUNCT.sub(" ", text.casefold())).strip()


def _account_identities(catalog: dict) -> list[tuple[str, str]]:
    """Vault account ids and names, longest first so a longer name wins."""
    found: list[tuple[str, str]] = []
    for row in catalog.get("accounts") or ():
        account_id = str(row.get("id") or "").strip()
        name = str(row.get("name") or "").strip()
        if account_id:
            found.append((_normalize(account_id), account_id))
        if name and _normalize(name) != _normalize(account_id):
            found.append((_normalize(name), account_id))
    found.sort(key=lambda item: len(item[0]), reverse=True)
    return found


def _unique_account(question: str, catalog: dict) -> str:
    """The one vault account named in the question, or empty if none or many."""
    held = _normalize(question)
    matched: list[str] = []
    for label, account_id in _account_identities(catalog):
        if not label:
            continue
        if re.search(rf"(^|\s){re.escape(label)}(\s|$)", held):
            if account_id not in matched:
                matched.append(account_id)
    return matched[0] if len(matched) == 1 else ""


def match_core_question(question: str, catalog: dict | None = None) -> dict[str, Any] | None:
    """Return the reviewed core reading for ``question``, or None."""
    catalog = catalog or {}
    asked = _normalize(question)
    if not asked:
        return None
    account_id = _unique_account(question, catalog)
    for form in _FORMS:
        template = str(form.get("question") or "")
        if "{account}" in template:
            if not account_id:
                continue
            labels = [label for label, ident in _account_identities(catalog)
                      if ident == account_id]
            filled = False
            for label in labels:
                candidate = _normalize(template.replace("{account}", label))
                if asked == candidate:
                    filled = True
                    break
            if not filled:
                continue
            return {"family": "named_account_balance",
                    "parameters": {"account_phrase": account_id},
                    "claims": _FAMILY_CLAIMS["named_account_balance"]}
        if asked != _normalize(template):
            continue
        family = str(form.get("family") or "")
        if family:
            return {"family": family, "parameters": {},
                    "claims": _FAMILY_CLAIMS[family]}
        read = str(form.get("read") or "")
        if read in _READS:
            return {"read": read, "parameters": {}, "claims": ()}
    return None


def _read_program(manifest, spec: dict):
    """Build a validated program for a core metric with no semantic family."""
    from .answer_program.intents import _program, _read, _rows_binding, _rows_clause

    if spec.get("shape") == "stalest":
        quantity = spec.get("quantity") or "balance"
        return _program(
            manifest, spec["kind"],
            [{"id": "core",
              "text": "The stalest measured balance is {balance}, dated {date}.",
              "slots": [{"name": "balance", "type": "money",
                         "quantity": quantity, "scope": ["account"]},
                        {"name": "date", "type": "date"}]}],
            [_read("core", "query_ledger", spec["args"])],
            [{"hole": "balance", "source": "core", "reference_kind": "figure",
              "selector": {"quantity": quantity, "scope": ["account"],
                           "cardinality": "one"}},
             {"hole": "date", "source": "core", "reference_kind": "date_of",
              "selector": {"quantity": quantity, "scope": ["account"],
                           "cardinality": "one"}}],
            required=["core"])
    return _program(
        manifest, spec["kind"],
        [_rows_clause("core", spec["text"], "rows")],
        [_read("core", "query_ledger", spec["args"])],
        [_rows_binding("rows", "core", quantity=spec["quantity"])],
        required=["core"])


def _family_program(matched: dict, registry, manifest):
    """Lower a reviewed semantic family through the catalog the model would see."""
    from .answer_program.intents import (SEMANTIC_REQUEST_VERSION,
                                         SemanticFamilyRegistry, SemanticOutcome,
                                         SemanticRequest)

    catalog = registry.semantic_entities()
    families = SemanticFamilyRegistry(
        catalog, currency_resolver=getattr(registry, "instrument_currency", None))
    request = SemanticRequest(
        matched["family"], dict(matched.get("parameters") or {}),
        tuple(matched.get("claims") or ()),
        families.catalog_digest,
        request_version=SEMANTIC_REQUEST_VERSION,
        entity_catalog_digest=families.entity_catalog_digest)
    return families.lower(SemanticOutcome("request", request=request), manifest)


def _execute_checked(registry, policy, locale, checked, question):
    """Validate, read, and bind one already-lowered program."""
    from .answer_program import DeterministicBinder, ProgramExecutor

    execution = ProgramExecutor(
        registry, policy,
        query_executor=getattr(registry, "query_executor", None),
    ).execute(checked.program, question)
    binding = DeterministicBinder(registry, locale).bind(checked.program, execution)
    result = binding.result
    if result.answered:
        result.status = "partial" if result.gaps else "answered"
    elif not result.status:
        result.status = "missing_data" if binding.unbound else "failed"
        result.outcome_tag = result.refusal or "unbound_evidence"
    return result, execution


def answer_core_question(vault, question: str):
    """Execute one reviewed core question, or return None when it does not map."""
    from .answer_program import (AnswerResourcePolicy, CapabilityManifest,
                                 ProgramValidator)
    from .env import locale_from_env
    from .instrument_runtime import vault_revision_supplier
    from .sample.activation import reference_day
    from .session import Turn
    from .tools import default_registry
    from .persona import moment
    from .tools.runner import RunResult

    locale = locale_from_env()
    today = reference_day(vault)
    registry = default_registry(
        vault.ledger.projection(), locale, today=today,
        instrument_scope=vault_revision_supplier(vault))
    matched = match_core_question(question, registry.semantic_entities())
    if matched is None:
        return None
    manifest = CapabilityManifest.from_registry(registry)
    policy = AnswerResourcePolicy()
    validator = ProgramValidator(manifest, policy)
    specs = []
    if matched.get("family"):
        specs.append(("family", None))
    else:
        spec = dict(_READS[matched["read"]])
        specs.append(("read", spec))
        if matched["read"] == "stalest_balance":
            specs.append(("read", dict(spec, quantity="owed")))
    last = None
    for kind, spec in specs:
        try:
            program = (_family_program(matched, registry, manifest)
                       if kind == "family" else _read_program(manifest, spec))
        except (ValueError, KeyError, TypeError):
            continue
        checked = validator.validate(program)
        if not checked.ok or checked.program is None:
            continue
        result, execution = _execute_checked(
            registry, policy, locale, checked, question)
        last = (checked, result, execution)
        if result.answered:
            break
    if last is None:
        return Turn(question=question, result=RunResult(
            answered=False, refusal="bad_plan",
            text=moment("refusal_bad_plan")))
    checked, result, execution = last
    return Turn(
        question=question, result=result,
        program=checked.program.to_dict(),
        validation={"defects": [item.to_dict() for item in checked.defects],
                    "static_cost": checked.static_cost},
        execution=execution.to_dict())
