"""Reviewed semantic families lowered to data-blind AnswerPrograms.

Model-visible requested claims are canonical answer effects.  Two labels may
not describe the same deterministic clause: if lowering cannot distinguish
them, they are one effect here and safety disclosures remain code-owned.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
import copy
import datetime
import calendar
import hashlib
import inspect
import json
import pathlib
import re
import sys

from vivacore import versions

from .schema import (ANSWER_PROGRAM_VERSION, CAPABILITY_MANIFEST_VERSION,
                     AnswerProgram, ContractError)

SEMANTIC_REQUEST_VERSION = versions.active(
    pathlib.Path(__file__).resolve().parent.parent, "semantic_request")
SEMANTIC_OUTCOMES = ("request", "clarify", "needs_assumption",
                     "outside_domain", "unsupported")
CLARIFICATION_TAGS = ("ambiguous_account", "ambiguous_movement",
                      "ambiguous_period")
_ENTITY_PARAMETER_GROUPS = {
    "account_phrase": "accounts",
    **{f"account_phrase_{i}": "accounts" for i in range(1, 8)},
    "plans_phrase": "retirement_plan_sets",
    "category": "categories",
    "movement_phrase": "counterparties",
    "merchant": "counterparties",
}


def _object(properties=None, required=()):
    return {"type": "object", "properties": dict(properties or {}),
            "required": list(required), "additionalProperties": False}


_STRING = {"type": "string", "minLength": 1}
_DATE = {"type": "string", "format": "date"}
_SCENARIO_FAMILY = {"type":"string","enum":["savings_scenario","loan_payoff_scenario","cash_flow_scenario"]}


@dataclass(frozen=True)
class SemanticRequest:
    family: str
    parameters: dict
    requested_claims: tuple[str, ...]
    catalog_digest: str
    request_version: str = SEMANTIC_REQUEST_VERSION
    parameter_sources: dict = None
    entity_catalog_digest: str = ""

    def to_dict(self) -> dict:
        return {"request_version": self.request_version,
                "catalog_digest": self.catalog_digest,
                "entity_catalog_digest": self.entity_catalog_digest,
                "outcome": "request", "family": self.family,
                "parameters": dict(self.parameters),
                "parameter_sources": dict(self.parameter_sources or {}),
                "requested_claims": list(self.requested_claims)}


@dataclass(frozen=True)
class SemanticOutcome:
    kind: str
    request: SemanticRequest | None = None
    detail: dict | None = None

    def to_dict(self) -> dict:
        if self.request is not None:
            return self.request.to_dict()
        return {"request_version": SEMANTIC_REQUEST_VERSION,
                "outcome": self.kind, **dict(self.detail or {})}


@dataclass(frozen=True)
class SemanticFamily:
    id: str
    parameter_schema: dict
    claims: tuple[str, ...]
    builder: object
    runtime_selectable: bool = True
    user_label: str = ""
    user_example: str = ""

    def catalog_entry(self) -> dict:
        return {"id": self.id,
                "user_label": self.user_label,
                "user_example": self.user_example,
                "parameter_schema": dict(self.parameter_schema),
                "requested_claims": list(self.claims)}

    def report_entry(self) -> dict:
        return {**self.catalog_entry(),
                "runtime_selectable": self.runtime_selectable}


def _read(node_id, tool, args):
    return {"id": node_id, "kind": "tool_read", "depends_on": [],
            "importance": "required", "tool": tool, "args": args}


def _program(manifest, family, clauses, nodes, bindings, *, required,
             allow_partial=False):
    return AnswerProgram.from_dict({
        "program_version": ANSWER_PROGRAM_VERSION,
        "capability_manifest_version": CAPABILITY_MANIFEST_VERSION,
        "capability_manifest_digest": manifest.digest,
        "mode": "answer", "question_kind": family,
        "shape": {"clauses": clauses}, "nodes": nodes,
        "bindings": bindings, "assumptions": [], "clarification": None,
        "result_policy": {"allow_partial": allow_partial,
                          "required_clauses": required},
    })


def _rows_clause(clause_id, text, hole, *, scope=()):
    slot = {"name": hole, "type": "rows"}
    if scope:
        slot["scope"] = list(scope)
    return {"id": clause_id, "text": text, "slots": [slot]}


def _rows_binding(hole, source, *, quantity="", kind="read_figures", scope=()):
    selector = {"cardinality": "one"}
    if quantity:
        selector["quantity"] = quantity
    if scope:
        selector["scope"] = list(scope)
    return {"hole": hole, "source": source, "reference_kind": kind,
            "selector": selector}


def _required(request, claim_clauses):
    return list(dict.fromkeys(
        claim_clauses[claim]
        for claim in request.requested_claims))


def _named_account(request, manifest, account_kind):
    quantity = "owed" if account_kind == "liability" else "balance"
    label = "amount owed" if quantity == "owed" else "balance"
    if "balance" not in request.requested_claims:
        return _program(manifest, request.family, [{
            "id": "measurement_date", "text": "The account measurement is dated {date}.",
            "slots": [{"name": "date", "type": "date"}]}],
            [_read("account_balance", "query_ledger", {"entity": "balances",
                "filters": {"account": request.parameters["account_phrase"]}})],
            [{"hole": "date", "source": "account_balance",
              "reference_kind": "measurement_date_of",
              "selector": {"quantity": quantity, "scope": ["account"],
                           "cardinality": "one"}}], required=["measurement_date"])
    clauses = [{
        "id": "balance_and_date",
        "text": f"The supported {label} is {{balance}}, measured on {{date}}.",
        "slots": [{"name": "balance", "type": "money",
                   "quantity": quantity, "scope": ["account"]},
                  {"name": "date", "type": "date"}]}]
    node = _read("account_balance", "query_ledger", {
        "entity": "balances",
        "filters": {"account": request.parameters["account_phrase"]}})
    selector = {"quantity": quantity, "scope": ["account"],
                "cardinality": "one"}
    bindings = [{"hole": "balance", "source": "account_balance",
                 "reference_kind": "figure", "selector": selector}]
    bindings.append({"hole": "date", "source": "account_balance",
                     "reference_kind": "date_of", "selector": selector})
    return _program(manifest, request.family, clauses, [node], bindings,
                    required=[clauses[0]["id"]])


def _attention(request, manifest):
    clauses = [
        _rows_clause("attention_items",
                     "These open questions need your attention: {items}.",
                     "items"),
        _rows_clause("attention_coverage", "About this list: {coverage}.",
                     "coverage"),
    ]
    nodes = [_read("attention", "check_completeness", {"view": "attention"})]
    return _program(
        manifest, request.family, clauses, nodes,
        [_rows_binding("items", "attention", quantity="count",
                       kind="read_labels", scope=("whole",)),
         _rows_binding("coverage", "attention", quantity="count",
                       scope=("kind",))],
        required=["attention_coverage"], allow_partial=True)


def _category_period(request, manifest):
    parameters = request.parameters
    node = _read("category_spending", "query_ledger", {
        "entity": "aggregate", "metric": "spending", "group_by": "category",
        "filters": {"category": parameters["category"],
                    "window": {"from": parameters["from"],
                               "to": parameters["to"]}}})
    clauses = [{"id": "category_total",
                "text": "Supported spending for that category and period is {total}.",
                "slots": [{"name": "total", "type": "money",
                           "quantity": "spending",
                           "scope": ["category", "period"]}]}]
    binding = {"hole": "total", "source": "category_spending",
               "reference_kind": "figure",
               "selector": {"quantity": "spending",
                            "scope": ["category", "period"],
                            "order": "largest", "cardinality": "one"}}
    return _program(manifest, request.family, clauses, [node], [binding],
                    required=_required(request, {
                        "spending": "category_total"}))


def _net_worth(request, manifest):
    clauses = [_rows_clause(
        "net_worth", "Current supported net worth by currency: {totals}.",
        "totals")]
    nodes = [_read("net_worth", "query_ledger", {
        "entity": "aggregate", "metric": "net_worth",
        "view": "net_by_currency"})]
    return _program(
        manifest, request.family, clauses, nodes,
        [_rows_binding("totals", "net_worth", quantity="net_worth")],
        required=_required(request, {"net_worth": "net_worth"}))


def _card_debt(request, manifest):
    clauses = [_rows_clause(
        "card_debt",
        "Supported card-debt totals by currency and every measured card row "
        "from that same population are {debt}.", "debt")]
    nodes = [_read("card_debt", "query_ledger", {
        "entity": "balances", "filters": {"kind": "card_account"}})]
    bindings = [_rows_binding("debt", "card_debt", quantity="owed")]
    return _program(manifest, request.family, clauses, nodes, bindings,
                    required=_required(request, {"card_debt": "card_debt"}))


def _classification(request, manifest):
    parameters = request.parameters
    args = {"movement_phrase": parameters["movement_phrase"]}
    if parameters.get("from"):
        args["from"] = parameters["from"]
    if parameters.get("to"):
        args["to"] = parameters["to"]
    clauses = [_rows_clause(
        "treatment", "The matching movement treatment and its reason are {rows}.",
        "rows")]
    nodes = [_read("treatment", "get_provenance", args)]
    return _program(
        manifest, request.family, clauses, nodes,
        [_rows_binding("rows", "treatment", quantity="movement")],
        required=_required(request, {"explanation": "treatment"}))


def _account_inventory(request, manifest):
    clauses = [
        _rows_clause("balances", "Supported asset balances by account: {assets}.",
                     "assets"),
        _rows_clause("debts", "Supported amounts owed by account: {debts}.",
                     "debts"),
        _rows_clause("completeness",
                     "Completeness gaps found in the account inventory: {gaps}.",
                     "gaps"),
    ]
    nodes = [_read("balances", "query_ledger", {"entity": "balances"}),
             _read("completeness", "check_completeness", {})]
    bindings = [_rows_binding("assets", "balances", quantity="balance"),
                _rows_binding("debts", "balances", quantity="owed"),
                _rows_binding("gaps", "completeness", quantity="count")]
    return _program(manifest, request.family, clauses, nodes, bindings,
                    required=["balances", "debts", "completeness"])


class SemanticFamilyRegistry:
    """One authority for the model catalog, schemas, builders and digests."""

    def __init__(self, entity_catalog=None, *, entity_catalog_digest="", currency_resolver=None):
        self._currency_resolver=currency_resolver
        self.entity_catalog = copy.deepcopy(dict(entity_catalog or {}))
        encoded_entities = json.dumps(
            self.entity_catalog, sort_keys=True, separators=(",", ":"))
        self.entity_catalog_digest = str(entity_catalog_digest or
            hashlib.sha256(encoded_entities.encode()).hexdigest()[:16])
        self._entity_values = {
            "plans_phrase": {str(item.get("id") or "") for item in self.entity_catalog.get("retirement_plan_sets",())},
            "account_phrase": {str(item.get("id") or "") for item in
                               self.entity_catalog.get("accounts", ())},
            "category": {str(item.get("id") or "") for item in
                         self.entity_catalog.get("categories", ())},
            "movement_phrase": {str(item.get("id") or "") for item in
                                self.entity_catalog.get("counterparties", ())},
            "merchant": {str(item.get("id") or "") for item in
                         self.entity_catalog.get("counterparties", ())},
        }
        for i in range(1, 8):
            self._entity_values[f"account_phrase_{i}"] = self._entity_values["account_phrase"]
        self._entity_rows = {
            name: {str(item.get("id") or ""): dict(item)
                   for item in self.entity_catalog.get(group, ())
                   if str(item.get("id") or "")}
            for name, group in _ENTITY_PARAMETER_GROUPS.items()
        }
        self._families = {
            "named_account_balance": SemanticFamily(
                "named_account_balance",
                _object({"account_phrase": _STRING}, ("account_phrase",)),
                ("balance", "measurement_date"), _named_account,
                user_label="one account's latest whole-account amount",
                user_example="the latest whole-account amount and optional measurement date for one named account"),
            "needs_attention": SemanticFamily(
                "needs_attention", _object(), ("attention_items",), _attention,
                user_label="queued account and document decisions",
                user_example="show queued accounts or documents that need a decision"),
            "category_spending_period": SemanticFamily(
                "category_spending_period",
                _object({"category": _STRING, "from": _DATE, "to": _DATE},
                        ("category", "from", "to")),
                ("spending",), _category_period,
                user_label="spending for a category and date range",
                user_example="show category spending over explicit inclusive dates"),
            "net_worth": SemanticFamily(
                "net_worth", _object(), ("net_worth",), _net_worth,
                user_label="the single net total by currency",
                user_example="the single net total by currency, not the separate balance of each account"),
            "credit_card_debt": SemanticFamily(
                "credit_card_debt", _object(),
                ("card_debt",), _card_debt,
                user_label="measured credit-card debt",
                user_example="list measured card amounts and their totals by currency"),
            "classification_explanation": SemanticFamily(
                "classification_explanation",
                _object({"movement_phrase": _STRING, "from": _DATE, "to": _DATE},
                        ("movement_phrase",)),
                ("explanation",), _classification,
                user_label="why a transaction was treated that way",
                user_example="explain why an identified movement was treated a certain way"),
            "account_inventory": SemanticFamily(
                "account_inventory", _object(),
                ("balance", "owed", "measurement_date", "evidence_grade",
                 "completeness"), _account_inventory,
                user_label="each account's balance and each amount owed",
                user_example="the balance of each account and each amount owed, not the single net total"),
        }
        from .selected_balances import family as selected_balance_family
        self._families["selected_account_balances"] = selected_balance_family()
        from .capabilities import analysis_families, measurement_projection_families, scenario_families
        self._families.update(analysis_families())
        self._families.update(measurement_projection_families())
        self._families.update(scenario_families())
        from .instrument_families import families
        self._families.update(families())
        from viva.investment.semantic import families as investment_families
        self._families.update(investment_families())
        from viva.retirement_funding.semantic import families as retirement_families
        self._families.update(retirement_families())
        self.instrument_context = None

    @property
    def ids(self):
        return tuple(self._families)

    @property
    def supported_ids(self):
        return tuple(family.id for family in self._families.values()
                     if family.runtime_selectable)

    def get(self, family_id):
        return self._families.get(family_id)

    def supported_family_report(self):
        return tuple(self._families[name].report_entry() for name in self.ids)

    def manifest(self):
        return self.supported_family_report()

    def model_catalog(self):
        return tuple(self._families[name].catalog_entry()
                     for name in self.supported_ids)

    @property
    def catalog_digest(self):
        raw = json.dumps(self.model_catalog(), sort_keys=True,
                         separators=(",", ":"))
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    def model_tools(self):
        tools = []
        for family_id in self.supported_ids:
            family = self._families[family_id]
            parameter_schema = self._model_parameter_schema(family)
            schema = _object({
                "parameters": parameter_schema,
                "parameter_sources": self._parameter_sources_schema(family),
                "requested_claims": {
                    "type": "array", "items": {"type": "string",
                                                   "enum": list(family.claims)},
                    "uniqueItems": True, "minItems": 1,
                    "maxItems": len(family.claims)},
            }, ("parameters", "parameter_sources", "requested_claims"))
            description = family.user_example
            if set(family.parameter_schema.get("properties", {})) & set(
                    _ENTITY_PARAMETER_GROUPS):
                description += (
                    ". Resolve direct names and indirect descriptions against "
                    "the entity catalog before using a grounded phrase")
            tools.append({"name": "select_" + family_id,
                          "description": description,
                          "parameters": schema})
        tools.extend([
            {"name": "semantic_clarification", "description": "clarify",
             "parameters": _object({"tag": {"type": "string",
                                               "enum": list(CLARIFICATION_TAGS)},
                 "question": _STRING,
                 "options": {"type": "array", "items": _object(
                     {"id": _STRING, "label": _STRING}, ("id", "label"))}},
                 ("tag", "question", "options"))},
            {"name": "semantic_assumption", "description": "assumption",
             "parameters": _object({"tag": _STRING, "label": _STRING,
                                    "question": _STRING, "scenario_family": _SCENARIO_FAMILY,
                                    "type": {"type": "string",
                                             "enum": ["user_stipulation"]}},
                                   ("tag", "label", "question", "type"))},
            {"name": "semantic_outside_domain", "description": "outside_domain",
             "parameters": _object()},
            {"name": "semantic_unsupported", "description": "unsupported",
             "parameters": _object({"requested_family": _STRING},
                                   ("requested_family",))},
        ])
        return tuple(tools)

    def model_output_schema(self):
        branches = []
        for tool in self.model_tools():
            name = tool["name"]
            if not name.startswith("select_"):
                continue
            family = name[len("select_"):]
            branches.append(_object({
                "request_version": {"type": "string",
                                    "enum": [SEMANTIC_REQUEST_VERSION]},
                "catalog_digest": {"type": "string",
                                   "enum": [self.catalog_digest]},
                "entity_catalog_digest": {"type": "string",
                                           "enum": [self.entity_catalog_digest]},
                "outcome": {"type": "string", "enum": ["request"]},
                "family": {"type": "string", "enum": [family]},
                **tool["parameters"]["properties"],
            }, ("request_version", "catalog_digest", "entity_catalog_digest",
                "outcome", "family", "parameters", "parameter_sources",
                "requested_claims")))
        for branch in self.output_schema()["oneOf"]:
            if branch["properties"]["outcome"]["enum"][0] != "request":
                branches.append(copy.deepcopy(branch))
        return {"oneOf": branches}

    def output_schema(self):
        branches = []
        for family in self.supported_ids:
            definition = self._families[family]
            branches.append(_object({
                "request_version": {"type": "string",
                                    "enum": [SEMANTIC_REQUEST_VERSION]},
                "catalog_digest": {"type": "string",
                                   "enum": [self.catalog_digest]},
                "entity_catalog_digest": {"type": "string",
                                           "enum": [self.entity_catalog_digest]},
                "outcome": {"type": "string", "enum": ["request"]},
                "family": {"type": "string", "enum": [family]},
                "parameters": copy.deepcopy(definition.parameter_schema),
                "parameter_sources": self._parameter_sources_schema(definition),
                "requested_claims": {
                    "type": "array", "items": {"type": "string",
                                                  "enum": list(definition.claims)},
                    "uniqueItems": True, "minItems": 1,
                    "maxItems": len(definition.claims)},
            }, ("request_version", "catalog_digest", "entity_catalog_digest",
                "outcome", "family",
                "parameters", "parameter_sources", "requested_claims")))
        for outcome, fields, required in (
                ("clarify", {"tag": {"type": "string",
                                       "enum": list(CLARIFICATION_TAGS)},
                             "question": _STRING,
                             "options": {"type": "array", "items": _object(
                                 {"id": _STRING, "label": _STRING},
                                 ("id", "label"))}},
                 ("tag", "question", "options")),
                ("needs_assumption", {"tag": _STRING, "label": _STRING,
                                      "question": _STRING, "scenario_family": _SCENARIO_FAMILY,
                                      "type": {"type": "string",
                                               "enum": ["user_stipulation"]}},
                 ("tag", "label", "question", "type")),
                ("outside_domain", {}, ()),
                ("unsupported", {"requested_family": _STRING},
                 ("requested_family",))):
            branches.append(_object({
                "request_version": {"type": "string",
                                    "enum": [SEMANTIC_REQUEST_VERSION]},
                "outcome": {"type": "string", "enum": [outcome]},
                **fields}, ("request_version", "outcome", *required)))
        return {"oneOf": branches}

    def materialize_model_output(self, raw):
        """Turn an explicit model entity reference into the canonical request."""
        held = copy.deepcopy(raw)
        if not isinstance(held, dict) or held.get("outcome") != "request":
            return held
        parameters = held.get("parameters")
        sources = held.get("parameter_sources")
        if not isinstance(parameters, dict) or not isinstance(sources, dict):
            return held
        for name, selection in tuple(parameters.items()):
            if name not in _ENTITY_PARAMETER_GROUPS:
                continue
            proof = sources.get(name)
            if not isinstance(selection, dict) or not isinstance(proof, dict):
                raise ContractError(
                    f"model entity parameter {name!r} must select a catalog id "
                    "or a grounded phrase")
            if set(selection) == {"catalog_id"}:
                if (not isinstance(selection["catalog_id"], str)
                        or not selection["catalog_id"].strip()):
                    raise ContractError(
                        f"model entity parameter {name!r} catalog_id must be "
                        "a non-empty string")
                if proof.get("derivation") != "catalog_selection":
                    raise ContractError(
                        f"model entity parameter {name!r} selected a catalog id "
                        "without catalog_selection grounding")
                parameters[name] = selection["catalog_id"]
                continue
            if (set(selection) == {"grounded_phrase"}
                    and selection.get("grounded_phrase") is True):
                if proof.get("derivation") != "verbatim":
                    raise ContractError(
                        f"model entity parameter {name!r} selected a grounded "
                        "phrase without verbatim grounding")
                quote = str(proof.get("quote") or "")
                candidates = self._catalog_candidates(name, quote)
                if (name == "account_phrase"
                        and held.get("family") in _SCENARIO_FAMILY["enum"]):
                    candidates = self._account_role_candidates(quote)
                coverage = self.entity_catalog.get("coverage", {}).get("accounts", {})
                if (held.get("family") == "named_account_balance"
                        and name == "account_phrase"
                        and coverage.get("complete") is False):
                    candidates = []
                if len(candidates) == 1:
                    parameters[name] = candidates[0]["id"]
                    proof["derivation"] = "catalog_selection"
                else:
                    parameters[name] = quote
                continue
            raise ContractError(
                f"model entity parameter {name!r} must select a catalog id "
                "or a grounded phrase")
        return held

    def interpretations(self, outcome: SemanticOutcome) -> tuple[dict, ...]:
        request = outcome.request if outcome is not None else None
        if request is None:
            return ()
        found = []
        for name, value in request.parameters.items():
            proof = dict((request.parameter_sources or {}).get(name) or {})
            if proof.get("derivation") != "catalog_selection":
                continue
            row = self._entity_rows.get(name, {}).get(str(value))
            if row is None:
                continue
            label = self._display_label(name, row)
            quote = " ".join(str(proof.get("quote") or "").split())
            if quote and label and self._normalized(quote) != self._normalized(label):
                found.append({"parameter": name, "asked": quote[:160],
                              "matched": label[:160]})
        return tuple(found)

    def clarification_candidates(self, outcome: SemanticOutcome) -> tuple[dict, ...]:
        request = outcome.request if outcome is not None else None
        if request is None:
            return ()
        for name, value in request.parameters.items():
            proof = dict((request.parameter_sources or {}).get(name) or {})
            if (name in _ENTITY_PARAMETER_GROUPS
                    and proof.get("derivation") == "verbatim"):
                return tuple(self._catalog_candidates(name, str(value))[:3])
        return ()

    def parse(self, raw, context=None, *, require_grounding=True) -> SemanticOutcome:
        if not isinstance(raw, dict):
            raise ContractError("semantic output must be an object")
        if raw.get("request_version") != SEMANTIC_REQUEST_VERSION:
            raise ContractError("unsupported semantic request version")
        kind = str(raw.get("outcome") or "")
        if kind not in SEMANTIC_OUTCOMES:
            raise ContractError("semantic output has an unknown outcome")
        if kind == "request":
            allowed = {"request_version", "catalog_digest",
                       "entity_catalog_digest", "outcome", "family",
                       "parameters", "parameter_sources", "requested_claims"}
            self._fields(raw, allowed, allowed, "semantic request")
            if raw["catalog_digest"] != self.catalog_digest:
                raise ContractError("semantic request used a different catalog")
            if raw["entity_catalog_digest"] != self.entity_catalog_digest:
                raise ContractError(
                    "semantic request used a different entity catalog")
            family_id = str(raw["family"])
            family = self.get(family_id)
            if family is None or not family.runtime_selectable:
                return SemanticOutcome("unsupported",
                                       detail={"requested_family": family_id})
            from ..tools.scenarios import FAMILIES, validate_premises, ScenarioError, scenario_request
            if family_id in FAMILIES:
                try:
                    validate_premises(family_id,raw["parameters"],raw["parameter_sources"],
                                      context.question if context is not None else "")
                    if "account_phrase" in raw["parameters"]:
                        quote = raw["parameter_sources"]["account_phrase"]["quote"]
                        if (quote not in self._entity_rows.get("account_phrase", {})
                                and self.entity_catalog.get("coverage", {}).get("accounts", {}).get("complete") is False):
                            raise ScenarioError("scenario_premise_source_mismatch")
                except ScenarioError as exc:
                    message=scenario_request(exc.tag,family_id)
                    return SemanticOutcome("needs_assumption",detail={"tag":exc.tag,"label":message,
                        "question":message,"type":"user_stipulation","scenario_family":family_id})
            self._validate_parameters(family.parameter_schema, raw["parameters"])
            if family_id=="instrument_allocation_target":
                if self.instrument_context is None:raise ContractError("allocation continuation context is unavailable")
                try:prepared=self.instrument_context.prepare_target(raw["parameters"],raw["parameter_sources"],context,self)
                except ContractError:
                    return SemanticOutcome("clarify",detail={"tag":"ambiguous_account","question":"Which allocation account, snapshot date, and current target should I use?","options":[]})
            elif family_id not in FAMILIES:
                self._validate_parameter_sources(
                    raw["parameters"], raw["parameter_sources"], context,
                    require_grounding=require_grounding)
            elif "account_phrase" in raw["parameters"]:
                self._validate_parameter_sources(
                    {"account_phrase":raw["parameters"]["account_phrase"]},
                    {"account_phrase":raw["parameter_sources"]["account_phrase"]},context,
                    require_grounding=True)
            claims = raw["requested_claims"]
            if (not isinstance(claims, list) or not claims
                    or any(not isinstance(item, str) for item in claims)
                    or len(claims) != len(set(claims))
                    or not set(claims) <= set(family.claims)):
                raise ContractError(
                    "requested_claims must be a non-empty subset of the family's reviewed claims")
            if (family_id=="instrument_period_components"
                    and raw["parameters"].get("component_set")=="payment_escrow"
                    and set(claims)&{"principal_repayment","principal_payoff"}):
                raise ContractError("component_claim_incompatible: payment_escrow cannot emit principal repayment or payoff")
            request = SemanticRequest(
                family_id, dict(prepared if family_id=="instrument_allocation_target" else raw["parameters"]), tuple(claims),
                self.catalog_digest,
                parameter_sources=dict(raw["parameter_sources"]),
                entity_catalog_digest=self.entity_catalog_digest)
            outcome = SemanticOutcome("request", request)
            if family_id == "selected_account_balances":
                from .selected_balances import resolve
                selected = resolve(self, outcome)
                return selected[0] if isinstance(selected, tuple) else selected
            if "account_phrase" in raw["parameters"] and family_id!="instrument_allocation_target":
                return self._named_account_outcome(outcome)
            if family_id.startswith('retirement_') and raw['parameters'].get('plans_phrase') not in self._entity_rows.get('plans_phrase',{}):
                return SemanticOutcome('clarify',detail={'tag':'ambiguous_account','question':'Which source-backed retirement plans should I use?','options':[]})
            return outcome
        required = {
            "clarify": {"request_version", "outcome", "tag", "question", "options"},
            "needs_assumption": {"request_version", "outcome", "tag", "label",
                                 "question", "type"},
            "outside_domain": {"request_version", "outcome"},
            "unsupported": {"request_version", "outcome", "requested_family"},
        }[kind]
        allowed = required | ({"scenario_family"} if kind == "needs_assumption" else set())
        self._fields(raw, allowed, required, "semantic outcome")
        detail = {key: raw[key] for key in raw
                  if key not in {"request_version", "outcome"}}
        self._validate_non_answer(kind, detail, context)
        return SemanticOutcome(kind, detail=detail)

    def lower(self, outcome: SemanticOutcome, manifest) -> AnswerProgram:
        if outcome.request is not None:
            family = self._families[outcome.request.family]
            if family.id == "selected_account_balances":
                from .selected_balances import resolve
                selected = resolve(self, outcome)
                if not isinstance(selected, tuple):
                    return self.lower(selected, manifest)
                resolved, kinds = selected
                return family.builder(resolved.request, manifest, kinds)
            if family.id == "named_account_balance":
                resolved = self._named_account_outcome(outcome)
                if resolved.kind != "request":
                    return self.lower(resolved, manifest)
                row = self._account_role_candidates(
                    outcome.request.parameters["account_phrase"])[0]
                request = replace(outcome.request, parameters={
                    **outcome.request.parameters, "account_phrase": row["id"]})
                return family.builder(request, manifest, row["kind"])
            if outcome.request.family.startswith('retirement_'):
                from ..retirement_funding.contracts import Request,ANNUAL
                request=outcome.request
                selected=self._entity_rows.get('plans_phrase',{}).get(request.parameters['plans_phrase'])
                if selected is None:raise ContractError('retirement selected set is unresolved')
                members=selected.get('member_ids')
                if type(members) is not list or Request(ANNUAL,tuple(members),'USD',year=2000).subject_id!=selected.get('id'):
                    raise ContractError('retirement selected set identity differs')
                currencies={self.resolve_instrument_currency(member) for member in members}
                if len(currencies)!=1:raise ContractError('retirement selected set currencies differ')
                request=replace(request,parameters={**request.parameters,'plans':members,'currency':next(iter(currencies))})
                return family.builder(request,manifest)
            if outcome.request.family.startswith(("instrument_","investment_")):
                request=outcome.request
                if request.family=="instrument_allocation_target":
                    return family.builder(request,manifest)
                resolved=self._named_account_outcome(outcome)
                if resolved.kind!="request":return self.lower(resolved,manifest)
                row=self._account_role_candidates(request.parameters["account_phrase"])[0]
                if request.family.startswith("investment_") and row.get("kind")!="investment":raise ContractError("selected investment account is unavailable")
                currency=self.resolve_instrument_currency(row["id"])
                if not currency:raise ContractError("selected instrument currency is unavailable")
                request=replace(request,parameters={**request.parameters,"account_phrase":row["id"],"currency":currency})
                return family.builder(request,manifest)
            if "account_phrase" in outcome.request.parameters:
                resolved = self._named_account_outcome(outcome)
                if resolved.kind != "request":
                    return self.lower(resolved, manifest)
                row = self._account_role_candidates(outcome.request.parameters["account_phrase"])[0]
                request = replace(outcome.request, parameters={**outcome.request.parameters,"account_phrase":row["id"]})
                return family.builder(request, manifest)
            return family.builder(outcome.request, manifest)
        if outcome.kind == "clarify":
            return self._non_answer_program(
                manifest, "clarify", "semantic_clarification",
                clarification=self._scenario_detail(outcome.detail))
        if outcome.kind == "needs_assumption":
            return self._non_answer_program(
                manifest, "needs_assumption", "semantic_assumption",
                assumptions=[self._scenario_detail(outcome.detail)])
        if outcome.kind == "outside_domain":
            return self._non_answer_program(
                manifest, "outside_domain", "outside_domain")
        raise ValueError("an unsupported semantic outcome has no executable program")

    def resolve_instrument_currency(self, account):
        if account not in self._entity_rows["account_phrase"] or not callable(self._currency_resolver):
            raise ContractError("selected instrument currency is unavailable")
        value=self._currency_resolver(account)
        if not isinstance(value,str) or not re.fullmatch(r"[A-Z]{3}",value):
            raise ContractError("selected instrument currency is unavailable")
        return value

    def _account_role_candidates(self, phrase):
        """Resolve a named account using the ledger's whole-word label policy."""
        rows = self._entity_rows.get("account_phrase", {})
        if phrase in rows:
            row = rows[phrase]
            return [{"id": phrase, "label": self._display_label("account_phrase", row),
                     "kind": str(row.get("kind") or "")}]
        wanted = self._tokens(phrase)
        candidates = []
        for identity, row in rows.items():
            if wanted and any(self._contains_token_sequence(self._tokens(surface), wanted)
                              for surface in (row.get("name"), row.get("institution"))
                              if surface):
                candidates.append({"id": identity,
                                   "label": self._display_label("account_phrase", row),
                                   "kind": str(row.get("kind") or "")})
        return sorted(candidates, key=lambda item: (item["label"], item["id"]))

    def _named_account_options(self, candidates):
        """Distinguish named-account choices using only recorded metadata."""
        options = [{"id": row["id"], "label": row["label"]} for row in candidates]
        labels = [self._normalized(option["label"]) for option in options]
        for option, label in zip(options, labels):
            if labels.count(label) > 1:
                row = self._entity_rows["account_phrase"][option["id"]]
                institution = str(row.get("institution") or "").strip()
                if institution:
                    name = str(row.get("name") or option["label"]).strip()
                    option["label"] = f"{name} — {institution}"
        labels = [self._normalized(option["label"]) for option in options]
        for option, label in zip(options, labels):
            if labels.count(label) > 1:
                option["label"] = option["id"]
        if len({option["label"] for option in options}) != len(options):
            for option in options:
                option["label"] = option["id"]
        return options[:3]

    def _named_account_outcome(self, outcome):
        phrase = outcome.request.parameters["account_phrase"]
        canonical = phrase in self._entity_rows.get("account_phrase", {})
        coverage = self.entity_catalog.get("coverage", {}).get("accounts", {})
        if not canonical and coverage.get("complete") is False:
            return SemanticOutcome("unsupported", detail={
                "requested_family": "a named account amount with a known account kind"})
        candidates = self._account_role_candidates(phrase)
        if len(candidates) > 1:
            detail={"tag":"ambiguous_account","question":"Which account do you mean?",
                    "options":self._named_account_options(candidates)}
            if outcome.request.family in _SCENARIO_FAMILY["enum"]:
                detail["scenario_family"]=outcome.request.family
            return SemanticOutcome("clarify",detail=detail)
        if (len(candidates) != 1
                or candidates[0]["kind"] not in {"depository", "investment", "liability"}):
            return SemanticOutcome("unsupported", detail={
                "requested_family": "a named account amount with a known account kind"})
        return outcome

    def admission_digest(self, manifest) -> str:
        samples = {
            "named_account_balance": {"account_phrase": "Everyday account"},
            "selected_account_balances": {"account_phrase_1":"account-held", "account_phrase_2":"account-owed"},
            "needs_attention": {},
            "category_spending_period": {
                "category": "food", "from": "2000-01-01", "to": "2000-01-31"},
            "net_worth": {}, "credit_card_debt": {},
            "classification_explanation": {"movement_phrase": "Example shop"},
            "account_inventory": {},
        }
        from .capabilities import analysis_samples, measurement_projection_samples, scenario_samples
        samples.update(analysis_samples())
        samples.update(measurement_projection_samples())
        samples.update(scenario_samples())
        from .instrument_families import samples as instrument_samples
        samples.update(instrument_samples())
        from viva.investment.semantic import samples as investment_samples
        samples.update(investment_samples())
        from viva.retirement_funding.semantic import samples as retirement_samples
        from viva.retirement_funding.contracts import Request, ANNUAL
        probe_set = Request(ANNUAL, ("account-investment",), "USD", year=2000).subject
        samples.update({family: {**parameters, "plans_phrase": probe_set["account_set_id"]}
                        for family, parameters in retirement_samples().items()})
        probe = type(self)({"retirement_plan_sets": [{
            "id": probe_set["account_set_id"], "set_type": "retirement_plans",
            "member_ids": ["account-investment"], "label": "Example retirement plan"}],
            "accounts": [
            {"id": "account-held", "name": "Everyday account", "kind": "depository"},
            {"id": "account-owed", "name": "Example debt", "kind": "liability"},
            {"id": "account-investment", "name": "Example investment account", "kind": "investment"},
        ]},currency_resolver=lambda account: "USD" if account in {"account-held","account-owed","account-investment"} else None)
        programs = []
        for family_id in self.ids:
            family = self._families[family_id]
            claim_sets=([(claim,) for claim in family.claims] if family_id.startswith("instrument_") and family_id!="instrument_allocation_target" else [family.claims])
            for claimed in claim_sets:
                request = SemanticRequest(family_id, samples[family_id], claimed,
                                          self.catalog_digest)
                programs.append(probe.lower(SemanticOutcome("request", request),
                                           manifest).to_dict())
        for claims in (("balance",), ("balance", "measurement_date")):
            request = SemanticRequest("named_account_balance",
                                      {"account_phrase": "account-owed"},
                                      claims, probe.catalog_digest)
            programs.append(probe.lower(SemanticOutcome("request", request),
                                        manifest).to_dict())
        payload = {
            "catalog": self.supported_family_report(),
            "output_schema": self.output_schema(),
            "model_reference_contract": self._model_reference_contract(),
            "implementation": self._admitted_implementation_digests(),
            "programs": programs,
        }
        raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    @classmethod
    def _model_reference_contract(cls):
        """Stable probes bind provider schema and entity matching to admission."""
        probe = cls({
            "accounts": [{"id": "account-alpha", "name": "Primary Reserve",
                          "institution": "Example Bank", "kind": "depository"}],
            "categories": [{"id": "daily-goods", "label": "Daily Goods"}],
            "counterparties": [
                {"id": "alpha", "label": "Alpha"},
                {"id": "alpha-beta", "label": "Alpha Beta"},
                {"id": "beta", "label": "Beta"},
            ],
        })

        def materialized(selection, quote, derivation):
            raw = {
                "request_version": SEMANTIC_REQUEST_VERSION,
                "catalog_digest": probe.catalog_digest,
                "entity_catalog_digest": probe.entity_catalog_digest,
                "outcome": "request",
                "family": "classification_explanation",
                "parameters": {"movement_phrase": selection},
                "parameter_sources": {"movement_phrase": {
                    "source": "question", "quote": quote,
                    "derivation": derivation}},
                "requested_claims": ["explanation"],
            }
            try:
                held = probe.materialize_model_output(raw)
            except ContractError as error:
                return {"error": str(error)}
            return {
                "parameter": held["parameters"]["movement_phrase"],
                "derivation": held["parameter_sources"]["movement_phrase"][
                    "derivation"],
            }

        phrases = (
            "Alpha Beta purchase",
            "Alpha-Beta purchase",
            "Beta near Alpha purchase",
            "Alpha nearby Beta purchase",
            "Alpha Beta",
            "unlisted merchant",
        )
        return {
            "model_output_schema": probe.model_output_schema(),
            "named_account_roles": {
                phrase: probe._account_role_candidates(phrase)
                for phrase in ("account-alpha", "reserve", "Example Bank", "serv")
            },
            "candidates": {
                phrase: probe._catalog_candidates("movement_phrase", phrase)
                for phrase in phrases
            },
            "materialized": {
                "catalog": materialized(
                    {"catalog_id": "alpha-beta"}, "warehouse purchase",
                    "catalog_selection"),
                "grounded_contiguous": materialized(
                    {"grounded_phrase": True}, "Alpha Beta purchase", "verbatim"),
                "grounded_reordered": materialized(
                    {"grounded_phrase": True}, "Beta near Alpha purchase", "verbatim"),
                "wrong_type": materialized(
                    {"catalog_id": 123}, "Alpha Beta", "catalog_selection"),
            },
        }

    @staticmethod
    def _admitted_implementation_digests():
        """Bind executable selection, materialization and disclosure code."""
        from vivacore.models import openai_compat, spec as model_spec
        from . import compiler, runtime, replay, bind, execute, evidence, validate, schema
        from . import capabilities, admission, eval as evaluation, admission_fixture, capability_fixture
        from ..tools import (ledger_aggregates, ledger_common,
                             ledger_movements, ledger_vocabulary)
        from .. import tools
        from ..tools import registry as tool_registry
        from ..tools import envelope, boundary, shape, runner_binding, runner_delivery, runner
        from ..tools.compute import compute as compute_function
        compute = inspect.getmodule(compute_function)
        from .. import quantity, render, speak
        from ..ledger.projection import (movements, categories, merchants,
                                        core, accounts, balances, rhythm, measurements,
                                        positions, current_period, obligations, goals)
        from ..ledger import streams, scenarios as scenario_calculators, movement_identity, events, postings, networth, accounting
        from ..read_store import overview as read_overview
        from ..tools import scenarios as scenario_tools
        from ..tools import measurements as measurement_tools, projections as projection_tools
        from ..ingest import brokerage
        from vivacore.verify import arithmetic, normalize
        from ..ledger import statements
        from ..ledger import projection as projection_facade

        modules = {
            "intents": inspect.getmodule(SemanticFamilyRegistry),
            "compiler": compiler,
            "runtime": runtime,
            "replay": replay,
            "openai_compat": openai_compat,
            "model_spec": model_spec, "speak": speak,
            "capabilities": capabilities,
            "scenario_calculators": scenario_calculators, "scenario_tools": scenario_tools,
            "capability_fixture": capability_fixture, "admission_fixture": admission_fixture,
            "admission_gate": admission, "admission_evaluation": evaluation,
            "movement_identity": movement_identity, "typed_events": events, "posting_construction": postings,
            "ledger_networth": networth, "ledger_accounting": accounting,
            "financial_read_overview": read_overview,
            "ledger_aggregates": ledger_aggregates,
            "ledger_common": ledger_common,
            "ledger_movements": ledger_movements,
            "ledger_vocabulary": ledger_vocabulary,
            "movement_projection": movements,
            "category_projection": categories,
            "merchant_projection": merchants,
            "statement_register": statements,
            "tool_registrations": tools,
            "tool_registry": tool_registry,
            "ledger_tools": tools.ledger_tools,
            "projection_core": core,
            "account_projection": accounts,
            "balance_projection": balances,
            "rhythm_projection": rhythm,
            "financial_streams": streams,
            "answer_binding": bind, "answer_execution": execute, "answer_evidence": evidence,
            "answer_validation": validate, "answer_contract_schema": schema,
            "figure_envelope": envelope, "claim_boundary": boundary, "claim_shape": shape,
            "figure_binding": runner_binding, "answer_delivery": runner_delivery,
            "evidence_ground": runner, "arithmetic_tool": compute,
            "financial_quantity": quantity, "financial_rendering": render,
            "projection_facade": projection_facade,
            "measurements": measurements, "measurement_tools": measurement_tools,
            "projection_tools": projection_tools, "position_projection": positions,
            "current_period_projection": current_period, "obligation_projection": obligations,
            "goal_projection": goals, "brokerage_normalization": brokerage,
            "arithmetic_verification": arithmetic, "number_normalization": normalize,
        }
        digests = {
            name: hashlib.sha256(pathlib.Path(inspect.getsourcefile(module)).read_bytes()).hexdigest()[:16]
            for name, module in modules.items()
        }
        digests.update({
            name: hashlib.sha256(path.read_bytes()).hexdigest()[:16]
            for name, path in SemanticFamilyRegistry._admitted_source_only_paths().items()
        })
        # Hash the added finite source closure without executing surface tiers.
        resources = {'foundation_dependency:viva.ingest.cash_source_pages': ('viva.ingest.cash_source_pages', 'viva/ingest/cash_source_pages.py'),
                     'foundation_dependency:viva.ledger.projection.investment_snapshots': ('viva.ledger.projection.investment_snapshots', 'viva/ledger/projection/investment_snapshots.py'),
                     'foundation_dependency:viva.read_store.investment_bindings': ('viva.read_store.investment_bindings', 'viva/read_store/investment_bindings.py'),
                     'foundation_dependency:viva.vault': ('viva.vault', 'viva/vault.py'),
                     'foundation_dependency:viva.acquisition': ('viva.acquisition', 'viva/acquisition.py'),
 'foundation_dependency:viva.demo': ('viva.demo', 'viva/demo.py'),
 'foundation_dependency:viva.ingest.mortgage_known_allocation': ('viva.ingest.mortgage_known_allocation',
                                                                 'viva/ingest/mortgage_known_allocation.py'),
 'foundation_dependency:viva.ingest.paystub': ('viva.ingest.paystub', 'viva/ingest/paystub.py'),
 'foundation_dependency:viva.ingest.paystub_projector': ('viva.ingest.paystub_projector',
                                                         'viva/ingest/paystub_projector.py'),
 'foundation_dependency:viva.investment': ('viva.investment', 'viva/investment/__init__.py'),
 'foundation_dependency:viva.investment.authenticated': ('viva.investment.authenticated',
                                                         'viva/investment/authenticated.py'),
 'foundation_dependency:viva.investment.authority': ('viva.investment.authority',
                                                     'viva/investment/authority.py'),
 'foundation_dependency:viva.investment.composition': ('viva.investment.composition',
                                                       'viva/investment/composition.py'),
 'foundation_dependency:viva.investment.contracts': ('viva.investment.contracts',
                                                     'viva/investment/contracts.py'),
 'foundation_dependency:viva.investment.events': ('viva.investment.events', 'viva/investment/events.py'),
 'foundation_dependency:viva.investment.extraction': ('viva.investment.extraction',
                                                      'viva/investment/extraction.py'),
 'foundation_dependency:viva.investment.funding': ('viva.investment.funding',
                                                   'viva/investment/funding.py'),
 'foundation_dependency:viva.investment.healing': ('viva.investment.healing',
                                                   'viva/investment/healing.py'),
 'foundation_dependency:viva.investment.identity': ('viva.investment.identity',
                                                    'viva/investment/identity.py'),
 'foundation_dependency:viva.investment.lifecycle': ('viva.investment.lifecycle',
                                                     'viva/investment/lifecycle.py'),
 'foundation_dependency:viva.investment.lineage': ('viva.investment.lineage',
                                                   'viva/investment/lineage.py'),
 'foundation_dependency:viva.investment.payroll': ('viva.investment.payroll',
                                                   'viva/investment/payroll.py'),
 'foundation_dependency:viva.investment.payroll_extraction': ('viva.investment.payroll_extraction',
                                                              'viva/investment/payroll_extraction.py'),
 'foundation_dependency:viva.investment.projector': ('viva.investment.projector',
                                                     'viva/investment/projector.py'),
 'foundation_dependency:viva.investment.semantic': ('viva.investment.semantic',
                                                    'viva/investment/semantic.py'),
 'foundation_dependency:viva.investment.sql': ('viva.investment.sql', 'viva/investment/sql.py'),
 'foundation_dependency:viva.investment.tool': ('viva.investment.tool', 'viva/investment/tool.py'),
 'foundation_dependency:viva.investment.units': ('viva.investment.units', 'viva/investment/units.py'),
 'foundation_dependency:viva.normalization_context': ('viva.normalization_context',
                                                      'viva/normalization_context.py'),
 'foundation_dependency:viva.retirement_funding': ('viva.retirement_funding',
                                                   'viva/retirement_funding/__init__.py'),
 'foundation_dependency:viva.retirement_funding.authority': ('viva.retirement_funding.authority',
                                                             'viva/retirement_funding/authority.py'),
 'foundation_dependency:viva.retirement_funding.catalog': ('viva.retirement_funding.catalog',
                                                           'viva/retirement_funding/catalog.py'),
 'foundation_dependency:viva.retirement_funding.contracts': ('viva.retirement_funding.contracts',
                                                             'viva/retirement_funding/contracts.py'),
 'foundation_dependency:viva.retirement_funding.lineage': ('viva.retirement_funding.lineage',
                                                           'viva/retirement_funding/lineage.py'),
 'foundation_dependency:viva.retirement_funding.payroll_v2': ('viva.retirement_funding.payroll_v2',
                                                              'viva/retirement_funding/payroll_v2.py'),
 'foundation_dependency:viva.retirement_funding.population': ('viva.retirement_funding.population',
                                                              'viva/retirement_funding/population.py'),
 'foundation_dependency:viva.retirement_funding.posting_closure': ('viva.retirement_funding.posting_closure',
                                                                   'viva/retirement_funding/posting_closure.py'),
 'foundation_dependency:viva.retirement_funding.semantic': ('viva.retirement_funding.semantic',
                                                            'viva/retirement_funding/semantic.py'),
 'foundation_dependency:viva.retirement_funding.sql': ('viva.retirement_funding.sql',
                                                       'viva/retirement_funding/sql.py'),
 'foundation_dependency:viva.retirement_funding.tool': ('viva.retirement_funding.tool',
                                                        'viva/retirement_funding/tool.py'),
 'foundation_dependency:viva.sample': ('viva.sample', 'viva/sample/__init__.py'),
 'foundation_dependency:viva.sample.activation': ('viva.sample.activation', 'viva/sample/activation.py'),
 'foundation_dependency:viva.sample.curation': ('viva.sample.curation', 'viva/sample/curation.py'),
 'foundation_dependency:viva.sample.instances': ('viva.sample.instances', 'viva/sample/instances.py'),
 'foundation_dependency:viva.sample.worker': ('viva.sample.worker', 'viva/sample/worker.py'),
 'foundation_dependency:viva.extraction_responses': ('viva.extraction_responses', 'viva/extraction_responses.py'),
 'foundation_dependency:viva.desktop_bridge.bulk_documents': ('viva.desktop_bridge.bulk_documents', 'viva/desktop_bridge/bulk_documents.py'),
 'foundation_dependency:viva.sample.resources': ('viva.sample.resources', 'viva/sample/resources.py'),
 'instrument_dependency:viva.allocation_continuation': ('viva.allocation_continuation',
                                                        'viva/allocation_continuation.py'),
 'instrument_dependency:viva.allocation_target': ('viva.allocation_target', 'viva/allocation_target.py'),
 'instrument_dependency:viva.answer_program.instrument_families': ('viva.answer_program.instrument_families',
                                                                   'viva/answer_program/instrument_families.py'),
 'instrument_dependency:viva.desktop_bridge.conversation_actions': ('viva.desktop_bridge.conversation_actions',
                                                                    'viva/desktop_bridge/conversation_actions.py'),
 'instrument_dependency:viva.desktop_bridge.documents_page': ('viva.desktop_bridge.documents_page',
                                                              'viva/desktop_bridge/documents_page.py'),
 'instrument_dependency:viva.desktop_bridge.rpc': ('viva.desktop_bridge.rpc',
                                                   'viva/desktop_bridge/rpc.py'),
 'instrument_dependency:viva.desktop_bridge.surface_read': ('viva.desktop_bridge.surface_read',
                                                            'viva/desktop_bridge/surface_read.py'),
 'instrument_dependency:viva.desktop_bridge.vault_surface': ('viva.desktop_bridge.vault_surface',
                                                             'viva/desktop_bridge/vault_surface.py'),
 'instrument_dependency:viva.ingest.apr_context_contracts': ('viva.ingest.apr_context_contracts',
                                                             'viva/ingest/apr_context_contracts.py'),
 'instrument_dependency:viva.ingest.apr_context_grounding': ('viva.ingest.apr_context_grounding',
                                                             'viva/ingest/apr_context_grounding.py'),
 'instrument_dependency:viva.ingest.apr_context_local': ('viva.ingest.apr_context_local',
                                                         'viva/ingest/apr_context_local.py'),
 'instrument_dependency:viva.ingest.apr_context_parser': ('viva.ingest.apr_context_parser',
                                                          'viva/ingest/apr_context_parser.py'),
 'instrument_dependency:viva.ingest.instrument_contracts': ('viva.ingest.instrument_contracts',
                                                            'viva/ingest/instrument_contracts.py'),
 'instrument_dependency:viva.ingest.instrument_effects': ('viva.ingest.instrument_effects',
                                                          'viva/ingest/instrument_effects.py'),
 'instrument_dependency:viva.ingest.instrument_observations': ('viva.ingest.instrument_observations',
                                                               'viva/ingest/instrument_observations.py'),
 'instrument_dependency:viva.ingest.instrument_parser': ('viva.ingest.instrument_parser',
                                                         'viva/ingest/instrument_parser.py'),
 'instrument_dependency:viva.ingest.instrument_projector': ('viva.ingest.instrument_projector',
                                                            'viva/ingest/instrument_projector.py'),
 'instrument_dependency:viva.ingest.instrument_read': ('viva.ingest.instrument_read',
                                                       'viva/ingest/instrument_read.py'),
 'instrument_dependency:viva.ingest.pipeline': ('viva.ingest.pipeline', 'viva/ingest/pipeline.py'),
 'instrument_dependency:viva.ingest.pipeline_models': ('viva.ingest.pipeline_models',
                                                       'viva/ingest/pipeline_models.py'),
 'instrument_dependency:viva.ingest.reader': ('viva.ingest.reader', 'viva/ingest/reader.py'),
 'instrument_dependency:viva.ingest.registry': ('viva.ingest.registry', 'viva/ingest/registry.py'),
 'instrument_dependency:viva.instrument_claims': ('viva.instrument_claims', 'viva/instrument_claims.py'),
 'instrument_dependency:viva.instrument_conversation': ('viva.instrument_conversation',
                                                        'viva/instrument_conversation.py'),
 'instrument_dependency:viva.instrument_evidence': ('viva.instrument_evidence',
                                                    'viva/instrument_evidence.py'),
 'selected_balance_dependency:viva.answer_program.selected_balances': ('viva.answer_program.selected_balances', 'viva/answer_program/selected_balances.py'),
 'selected_balance_dependency:viva.tools.account_balances': ('viva.tools.account_balances', 'viva/tools/account_balances.py'),
 'selected_balance_dependency:viva.ledger.ledger': ('viva.ledger.ledger', 'viva/ledger/ledger.py'),
 'instrument_dependency:viva.instrument_runtime': ('viva.instrument_runtime',
                                                   'viva/instrument_runtime.py'),
 'instrument_dependency:viva.ledger.apr_context': ('viva.ledger.apr_context',
                                                   'viva/ledger/apr_context.py'),
 'instrument_dependency:viva.ledger.instruments': ('viva.ledger.instruments',
                                                   'viva/ledger/instruments.py'),
 'instrument_dependency:viva.read_store.allocation_continuation': ('viva.read_store.allocation_continuation',
                                                                   'viva/read_store/allocation_continuation.py'),
 'instrument_dependency:viva.read_store.apr_context_sql': ('viva.read_store.apr_context_sql',
                                                           'viva/read_store/apr_context_sql.py'),
 'instrument_dependency:viva.read_store.document_index': ('viva.read_store.document_index',
                                                          'viva/read_store/document_index.py'),
 'instrument_dependency:viva.read_store.document_sections': ('viva.read_store.document_sections',
                                                             'viva/read_store/document_sections.py'),
 'instrument_dependency:viva.read_store.documents_page': ('viva.read_store.documents_page',
                                                          'viva/read_store/documents_page.py'),
 'instrument_dependency:viva.read_store.instrument_authority': ('viva.read_store.instrument_authority',
                                                                'viva/read_store/instrument_authority.py'),
 'instrument_dependency:viva.read_store.instrument_authority_contracts': ('viva.read_store.instrument_authority_contracts',
                                                                          'viva/read_store/instrument_authority_contracts.py'),
 'instrument_dependency:viva.read_store.instrument_authority_sql': ('viva.read_store.instrument_authority_sql',
                                                                    'viva/read_store/instrument_authority_sql.py'),
 'instrument_dependency:viva.read_store.instrument_math': ('viva.read_store.instrument_math',
                                                           'viva/read_store/instrument_math.py'),
 'instrument_dependency:viva.read_store.instrument_review': ('viva.read_store.instrument_review',
                                                             'viva/read_store/instrument_review.py'),
 'instrument_dependency:viva.read_store.instrument_sql': ('viva.read_store.instrument_sql',
                                                          'viva/read_store/instrument_sql.py'),
 'instrument_dependency:viva.read_store.store': ('viva.read_store.store', 'viva/read_store/store.py'),
 'instrument_dependency:viva.rebuild': ('viva.rebuild', 'viva/rebuild.py'),
 'instrument_dependency:viva.session': ('viva.session', 'viva/session.py'),
 'instrument_dependency:viva.surface.capabilities': ('viva.surface.capabilities',
                                                     'viva/surface/capabilities.py'),
 'instrument_dependency:viva.surface.conversation': ('viva.surface.conversation',
                                                     'viva/surface/conversation.py'),
 'instrument_dependency:viva.surface.numerical_receipts': ('viva.surface.numerical_receipts',
                                                           'viva/surface/numerical_receipts.py'),
 'instrument_dependency:viva.surface.operations': ('viva.surface.operations',
                                                   'viva/surface/operations.py'),
 'instrument_dependency:viva.tools.instruments': ('viva.tools.instruments', 'viva/tools/instruments.py'),
 'instrument_dependency:viva.domain': ('viva.domain', 'viva/domain/__init__.py'),
 'instrument_dependency:viva.domain.apr_context_contracts': ('viva.domain.apr_context_contracts', 'viva/domain/apr_context_contracts.py'),
 'instrument_dependency:viva.domain.brokerage_kinds': ('viva.domain.brokerage_kinds', 'viva/domain/brokerage_kinds.py'),
 'instrument_dependency:viva.domain.curated_reading': ('viva.domain.curated_reading', 'viva/domain/curated_reading.py'),
 'instrument_dependency:viva.domain.instrument_codec': ('viva.domain.instrument_codec', 'viva/domain/instrument_codec.py'),
 'instrument_dependency:viva.domain.instrument_contracts': ('viva.domain.instrument_contracts', 'viva/domain/instrument_contracts.py'),
 'instrument_dependency:viva.domain.instrument_observations': ('viva.domain.instrument_observations', 'viva/domain/instrument_observations.py'),
 'instrument_dependency:viva.domain.instrument_parser': ('viva.domain.instrument_parser', 'viva/domain/instrument_parser.py'),
 'instrument_dependency:viva.domain.registry': ('viva.domain.registry', 'viva/domain/registry.py'),
 'instrument_dependency:viva.domain.statement_period': ('viva.domain.statement_period', 'viva/domain/statement_period.py'),
 'instrument_dependency:viva.ledger.brokerage': ('viva.ledger.brokerage', 'viva/ledger/brokerage.py'),
 'instrument_dependency:viva.ledger.instrument_effects': ('viva.ledger.instrument_effects', 'viva/ledger/instrument_effects.py'),
 'instrument_dependency:viva.ledger.mortgage_known_allocation': ('viva.ledger.mortgage_known_allocation', 'viva/ledger/mortgage_known_allocation.py')}
        resources['instrument_dependency:viva.surface.documents_page']=('viva.surface.documents_page','viva/surface/documents_page.py')
        resources['instrument_dependency:viva.ledger.projection.coverage']=('viva.ledger.projection.coverage','viva/ledger/projection/coverage.py')
        resources['instrument_dependency:viva.read_store.documents']=('viva.read_store.documents','viva/read_store/documents.py')
        digests.update({name: hashlib.sha256(path.read_bytes()).hexdigest()[:16]
                        for name, path in SemanticFamilyRegistry._admitted_source_only_paths(resources).items()})
        return digests

    @staticmethod
    def _admitted_source_only_paths(resources=None):
        """Authenticate disclosure source bytes without executing their tier."""
        anchor = pathlib.Path(inspect.getsourcefile(inspect.getmodule(SemanticFamilyRegistry)))
        package = anchor.parent.parent
        if anchor.resolve(strict=True) != anchor or package.resolve(strict=True) != package:
            raise RuntimeError("admission source artifact: noncanonical package anchor")
        if resources is None:
            resources = {
                "financial_surface_overview": ("viva.surface.overview", "viva/surface/overview.py"),
            }
        if getattr(sys, "frozen", False) is True:
            extraction = pathlib.Path(sys._MEIPASS)
            if not extraction.is_absolute() or not extraction.is_dir():
                raise RuntimeError("admission source artifact: inconsistent frozen package root")
            root = extraction.resolve(strict=True)
            if package != root / "viva":
                raise RuntimeError("admission source artifact: inconsistent frozen package root")
            manifest = root / "admission-source-map.json"
            if manifest.resolve(strict=True) != manifest or not manifest.is_file():
                raise RuntimeError("admission source artifact: invalid source map resource")
            mapping = json.loads(manifest.read_bytes())
            if not isinstance(mapping, dict) or len(mapping) != 176:
                raise RuntimeError("admission source artifact: incomplete source map")
            for name, relative in mapping.items():
                if (not isinstance(name, str) or not isinstance(relative, str)
                        or not all(part.isidentifier() for part in name.split("."))
                        or relative not in (name.replace(".", "/") + ".py",
                                            name.replace(".", "/") + "/__init__.py")):
                    raise RuntimeError("admission source artifact: invalid source map identity")
            if any(mapping.get(module) != relative for module, relative in resources.values()):
                raise RuntimeError("admission source artifact: absent canonical resource mapping")
        paths = {}
        for name, (_module, relative) in resources.items():
            candidate = package.parent / relative
            resolved = candidate.resolve(strict=True)
            if resolved != candidate or not resolved.is_relative_to(package) or not resolved.is_file():
                raise RuntimeError("admission source artifact: invalid canonical source resource")
            paths[name] = resolved
        return paths

    @staticmethod
    def _fields(raw, allowed, required, where):
        unknown = sorted(set(raw) - set(allowed))
        missing = sorted(set(required) - set(raw))
        if unknown or missing:
            raise ContractError(f"{where} fields differ: unknown={unknown}, "
                                f"missing={missing}")

    def _model_parameter_schema(self, family):
        schema = copy.deepcopy(family.parameter_schema)
        properties = schema.get("properties", {})
        for name in set(properties) & set(_ENTITY_PARAMETER_GROUPS):
            ids = sorted(self._entity_rows.get(name, {}))
            choices = []
            if ids:
                choices.append(_object({
                    "catalog_id": {
                        "type": "string", "enum": ids,
                        "description": (
                            "Use when exactly one catalog entry expresses the "
                            "referent, including an indirect description that "
                            "shares no words with its label.")}},
                    ("catalog_id",)))
            phrase_description = (
                "Use only when no catalog entry semantically fits; do "
                "not echo an indirect description of a listed entry.")
            if name == "account_phrase" and family.id in _SCENARIO_FAMILY["enum"]:
                phrase_description = (
                    "Preserve the verbatim account reference when no unique "
                    "catalog entry resolves it, including ambiguous matches.")
            choices.append(_object({
                "grounded_phrase": {
                    "type": "boolean", "enum": [True],
                    "description": phrase_description}},
                ("grounded_phrase",)))
            properties[name] = {
                "oneOf": choices,
                "description": (
                    "Resolve the quoted referent by meaning before choosing "
                    "its representation. Prefer catalog_id whenever a direct "
                    "name or indirect description fits one listed entry, even "
                    "without a lexical match.")}
        return schema

    def _catalog_candidates(self, name, phrase):
        wanted = self._normalized(phrase)
        wanted_tokens = self._tokens(phrase)
        candidates = []
        for identity, row in self._entity_rows.get(name, {}).items():
            surfaces = self._row_surfaces(name, row)
            exact = any(self._normalized(surface) == wanted for surface in surfaces)
            contained = any(
                tokens and self._contains_token_sequence(wanted_tokens, tokens)
                for tokens in (self._tokens(surface) for surface in surfaces))
            if wanted and (exact or contained):
                candidates.append({"id": identity,
                                   "label": self._display_label(name, row)})
        return sorted(candidates, key=lambda item: (item["label"], item["id"]))

    @staticmethod
    def _contains_token_sequence(haystack, needle):
        """Require the complete whole-word sequence in its original order."""
        width = len(needle)
        return any(haystack[index:index + width] == needle
                   for index in range(len(haystack) - width + 1))

    @staticmethod
    def _normalized(value):
        return " ".join(str(value).casefold().split())

    @staticmethod
    def _tokens(value):
        return tuple(re.findall(r"[^\W_]+", str(value).casefold()))

    @staticmethod
    def _row_surfaces(name, row):
        if _ENTITY_PARAMETER_GROUPS.get(name) == "accounts":
            return tuple(value for value in (
                row.get("id"), row.get("name"), row.get("institution")) if value)
        return tuple(value for value in (row.get("id"), row.get("label")) if value)

    @staticmethod
    def _display_label(name, row):
        if _ENTITY_PARAMETER_GROUPS.get(name) == "accounts":
            return str(row.get("name") or row.get("institution") or row.get("id") or "")
        return str(row.get("label") or row.get("id") or "")

    @staticmethod
    def _validate_parameters(schema, parameters):
        if not isinstance(parameters, dict):
            raise ContractError("semantic parameters must be an object")
        properties = schema.get("properties", {})
        unknown = sorted(set(parameters) - set(properties))
        missing = sorted(set(schema.get("required", ())) - set(parameters))
        if unknown or missing:
            raise ContractError("semantic parameters differ: unknown="
                                f"{unknown}, missing={missing}")
        for name, value in parameters.items():
            if not isinstance(value, str) or not value.strip():
                raise ContractError(
                    f"semantic parameter {name!r} must be a non-empty string")
            allowed = properties.get(name, {}).get("enum")
            if allowed and value not in allowed:
                raise ContractError(
                    f"semantic parameter {name!r} is not in the supplied entity catalog")
        for calendar_year_name in ('year','from_year','to_year'):
            if calendar_year_name not in parameters:continue
            value=parameters[calendar_year_name]
            if re.fullmatch(r'[0-9]{4}',value) is None or not 1<=int(value)<=9998:
                raise ContractError('retirement year must be a four-digit calendar year')
        if "horizon_days" in parameters:
            value=parameters["horizon_days"]
            if not re.fullmatch(r"[0-9]{1,3}",value) or not 1 <= int(value) <= 366:
                raise ContractError("horizon_days must be an integer decimal string from 1 to 366")
        for prefix in ("", "baseline_"):
            start, end = parameters.get(prefix + "from"), parameters.get(prefix + "to")
            if bool(start) != bool(end):
                raise ContractError("a semantic period needs both from and to")
            if start and start > end:
                raise ContractError("semantic period starts after it ends")
        for name, specification in properties.items():
            if specification.get("format") == "date" and parameters.get(name):
                try:
                    if datetime.date.fromisoformat(parameters[name]).isoformat() != parameters[name]:
                        raise ValueError
                except ValueError as exc:
                    raise ContractError(
                        f"semantic parameter {name!r} must be an ISO date"
                    ) from exc

    @staticmethod
    def _parameter_sources_schema(family):
        evidence = _object({
            "source": {"type": "string", "enum": ["question", "prior_turn"]},
            "turn": {"type": "integer", "minimum": 0},
            "quote": _STRING,
            "derivation": {"type": "string", "enum": [
                "verbatim", "catalog_selection", "calendar_month_start",
                "calendar_month_end"]},
        }, ("source", "quote", "derivation"))
        scenario = family.id in {
            "savings_scenario", "loan_payoff_scenario", "cash_flow_scenario"}
        if scenario:
            evidence["properties"]["source"]["enum"] = ["question"]
            evidence["properties"].pop("turn", None)
        names = family.parameter_schema.get("properties", {})
        required = tuple(family.parameter_schema.get("required", ()))
        proofs = {name: copy.deepcopy(evidence) for name in names}
        for name, proof in proofs.items():
            if scenario:
                derivations = {
                    "start_date": ["verbatim", "calendar_month_start",
                                   "calendar_month_end"],
                    "currency": ["verbatim"],
                    "account_phrase": ["catalog_selection", "verbatim"],
                }.get(name, ["decimal_numeric"])
            elif (family.id in {"known_remainder", "upcoming_obligations"}
                  and name == "horizon_days"):
                derivations = ["verbatim"]
            else:
                continue
            proof["properties"]["derivation"]["enum"] = derivations
        return _object(proofs, required)

    def _validate_parameter_sources(self, parameters, sources, context,
                                    *, require_grounding):
        if not isinstance(sources, dict) or set(sources) != set(parameters):
            raise ContractError(
                "parameter_sources must prove every semantic parameter exactly")
        for name, value in parameters.items():
            proof = sources.get(name)
            if (not isinstance(proof, dict)
                    or set(proof) - {"source", "turn", "quote", "derivation"}
                    or not all(proof.get(field)
                               for field in ("source", "quote", "derivation"))):
                raise ContractError(f"semantic parameter {name!r} has invalid source")
            source = proof["source"]
            if source not in ("question", "prior_turn"):
                raise ContractError(f"semantic parameter {name!r} has unknown source")
            if source == "question" and "turn" in proof:
                raise ContractError("a question source cannot name a prior turn")
            if source == "prior_turn" and not isinstance(proof.get("turn"), int):
                raise ContractError("a prior-turn source needs its zero-based turn")
            if not require_grounding:
                continue
            if context is None:
                raise ContractError("semantic parameter grounding needs question context")
            if source == "question":
                origin = str(context.question)
            else:
                prior = tuple(context.prior_turns)
                turn = proof["turn"]
                if turn < 0 or turn >= len(prior):
                    raise ContractError("semantic parameter source names no prior turn")
                origin = " ".join(map(str, prior[turn]))
            normalize = lambda text: " ".join(str(text).casefold().split())
            quote = str(proof["quote"])
            if normalize(quote) not in normalize(origin):
                raise ContractError(
                    f"semantic parameter {name!r} quotes text not in its source")
            derivation = proof["derivation"]
            if derivation == "catalog_selection":
                if value not in self._entity_values.get(name, set()):
                    raise ContractError(
                        f"semantic parameter {name!r} was not selected from its catalog")
                continue
            if derivation == "verbatim":
                if normalize(value) != normalize(quote):
                    raise ContractError(
                        f"semantic parameter {name!r} differs from its source quote")
                continue
            if name not in ("from", "to", "baseline_from", "baseline_to", "as_of"):
                raise ContractError("only date edges may be derived")
            parsed = None
            for pattern in ("%B %Y", "%b %Y", "%Y-%m"):
                try:
                    parsed = datetime.datetime.strptime(quote.strip(), pattern).date()
                    break
                except ValueError:
                    pass
            if parsed is None:
                raise ContractError("a derived calendar month needs a month and year")
            if derivation == "calendar_month_start":
                expected = parsed.replace(day=1)
            elif derivation == "calendar_month_end":
                expected = parsed.replace(
                    day=calendar.monthrange(parsed.year, parsed.month)[1])
            else:
                raise ContractError("unknown semantic parameter derivation")
            if value != expected.isoformat():
                raise ContractError(
                    f"semantic parameter {name!r} does not match its derived month")

    @staticmethod
    def _scenario_detail(detail):
        from ..tools.scenarios import scenario_request
        held=dict(detail or {})
        family=held.pop("scenario_family",None)
        if family:
            tag="scenario_starting_account_ambiguous" if held.get("tag")=="ambiguous_account" else held.get("tag")
            text=scenario_request(tag,family)
            held["question"]=text
            if "label" in held: held["label"]=text
        return held

    @staticmethod
    def _validate_non_answer(kind, detail, context=None):
        from ..tools.scenarios import SCENARIO_REQUESTS
        family=detail.get("scenario_family")
        tag=detail.get("tag")
        scoped=kind=="needs_assumption" and tag in SCENARIO_REQUESTS
        if scoped:
            if family not in SCENARIO_REQUESTS[tag]:
                raise ContractError("scenario assumption needs a compatible explicitly selected family")
            from ..tools.scenarios import INPUTS, MISSING_TAGS, inspect_starting_basis, ScenarioError
            if tag == MISSING_TAGS[INPUTS[family][0]]:
                try:
                    parsed = inspect_starting_basis(family, context.question if context else "")
                except ScenarioError as exc:
                    raise ContractError("missing starting basis has unsupported current source context") from exc
                if INPUTS[family][0] in parsed or "account_phrase" in parsed:
                    raise ContractError("current starting basis contradicts missing-start assumption")
        elif "scenario_family" in detail:
            raise ContractError("scenario context is not valid for this ordinary outcome")
        if kind == "clarify":
            options = detail.get("options")
            if (detail.get("tag") not in CLARIFICATION_TAGS
                    or not detail.get("question")
                    or not isinstance(options, list)
                    or any(not isinstance(item, dict)
                           or set(item) != {"id", "label"}
                           or not item["id"] or not item["label"]
                           for item in options)):
                raise ContractError("invalid semantic clarification")
        elif kind == "needs_assumption":
            if (not detail.get("tag") or not detail.get("label")
                    or not detail.get("question")
                    or detail.get("type") != "user_stipulation"):
                raise ContractError("invalid semantic assumption")
        elif kind == "unsupported" and not detail.get("requested_family"):
            raise ContractError("unsupported meaning needs a requested_family")

    @staticmethod
    def _non_answer_program(manifest, mode, question_kind, *, clarification=None,
                            assumptions=()):
        return AnswerProgram.from_dict({
            "program_version": ANSWER_PROGRAM_VERSION,
            "capability_manifest_version": CAPABILITY_MANIFEST_VERSION,
            "capability_manifest_digest": manifest.digest,
            "mode": mode, "question_kind": question_kind, "shape": None,
            "nodes": [], "bindings": [], "assumptions": list(assumptions),
            "clarification": clarification, "result_policy": {},
        })


__all__ = ["SEMANTIC_REQUEST_VERSION", "CLARIFICATION_TAGS",
           "SemanticFamily", "SemanticRequest", "SemanticOutcome",
           "SemanticFamilyRegistry"]
