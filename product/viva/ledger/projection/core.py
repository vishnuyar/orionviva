"""The event fold: replay events into per-account state and the overlays.

`ProjectionCore` owns every piece of projection state — account states, the
ingest read-model, the transfer/category/tag/ruling overlays, the merchant
catalog, and the memoized caches the read modules share. It decides nothing
about what the state *means*; the view modules in this package do, each over
the same core so a cache filled by one read serves the next.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Iterable

from merchantcore.taxonomy import subcategory_identity

from ..events import (SCOPE_ACCOUNT, SCOPE_ATTRIBUTE, SCOPE_CATEGORY,
                      SCOPE_MERCHANT, SCOPE_MOVEMENT, SCOPE_TAG, CORROBORATED, ISSUED,
                      UNVERIFIED, VERIFIED, Event, Provenance, postings_of)
from ..identity import usable_full_number
from ..postings import EQUITY_OPENING


class UnknownAccountError(KeyError):
    """Asked for a balance on an account the ledger has never seen. Raised
    rather than answered with zero; the answer path turns it into a refusal."""


@dataclass
class TxnLine:
    date: str
    description: str
    amount: Decimal
    grade: str
    provenance: Provenance
    # Currency belongs to the real account leg that gave this posting meaning.
    # Counter accounts (Income:*, Expenses:*) do not have independent account
    # metadata, so the transaction fold carries the sole real-leg currency onto
    # every line. Empty means the transaction could not be attributed to one
    # currency and must never be relabelled by a read.
    currency: str = ""
    transaction_id: str = ""
    matched_movement_key: str = ""
    matched_currency: str = ""

    def to_dict(self) -> dict:
        return {"date": self.date, "description": self.description,
                "amount": str(self.amount), "grade": self.grade,
                "currency": self.currency,
                "provenance": self.provenance.to_dict()}


_GRADE_RANK = {VERIFIED: 3, CORROBORATED: 2, UNVERIFIED: 1}


def _grade_rank(grade: str | None) -> int:
    return _GRADE_RANK.get(grade or "", 0)


@dataclass
class _AccountState:
    balance: Decimal = Decimal("0")            # running sum of all postings
    opening: Decimal | None = None
    opening_date: str = ""
    opening_prov: Provenance = field(default_factory=Provenance)
    closing: Decimal | None = None
    closing_date: str = ""
    closing_prov: Provenance = field(default_factory=Provenance)
    period_deltas: list[Decimal] = field(default_factory=list)  # non-opening postings
    seen: bool = False
    kind: str = ""
    currency: str = ""
    name: str = ""
    institution: str = ""
    number: str = ""
    names: list = field(default_factory=list)
    origin: str = ISSUED          # who says this account exists
    jurisdiction: str = ""        # where the instrument lives
    opened_at: str = ""           # when it entered the ledger
    # Every document that has said anything about this account. What KIND of
    # thing an account is is best answered by the documents an issuer produced
    # for it, so this is the evidence a schema is chosen on.
    doc_ids: set = field(default_factory=set)
    closing_confirmed: bool = False            # a human attested the closing
    # Every dated closing, not just the latest: net worth is a curve, so "the
    # balance at D" must be answerable for any D. The latest-wins fields above
    # answer for today.
    closings: list = field(default_factory=list)   # (date, Decimal, grade, doc_id)
    lines: list = field(default_factory=list)  # TxnLine per posting on this account
    # Holdings: instrument -> latest PositionObserved measurement (by as_of).
    # Measurements, not postings — they never touch `balance`.
    positions: dict = field(default_factory=dict)
    # Every position measurement ever seen, per instrument, in arrival order, so
    # an earlier point on the curve does not move when a later statement
    # arrives. {instrument: [observation, ...]}
    position_history: dict = field(default_factory=dict)
    investment_snapshots: list = field(default_factory=list)
    investment_horizon: str = ""
    # Cash/sweep lines recorded as "positions" by a read that did not recognize
    # them. Kept apart: they compose into the account's cash, never its holdings.
    position_cash: dict = field(default_factory=dict)


class ProjectionCore:
    """Fold events into state the read modules share.

    Built once and updated incrementally via ``apply``; the `Ledger` facade
    keeps one live instance so reads never re-replay the whole encrypted log.

    Opening Balance Equity is the *earliest known* opening. The injection is
    computed from ``st.opening`` at query time rather than accumulated per
    opening event, so a backfilled older statement re-seats the earliest opening
    with no double-count and no event to reverse.
    """

    def __init__(self, events: Iterable[Event], as_of: str | None = None,
                 resolve_keys=None, measurement_sources=None) -> None:
        if measurement_sources is None:
            from .measurements import MeasurementSources
            measurement_sources = MeasurementSources()
        self._measurement_sources = measurement_sources
        self._source_event_count = 0
        self._event_source_sequence = -1
        self.as_of = as_of
        self._instrument_families = {}
        self._instrument_observations = {}
        self._instrument_bank_references = {}
        self._instrument_cash_dependencies = {}
        self._instrument_source_reads = {}
        self._instrument_account_refs = {}
        self._instrument_effect_keys = set()
        self._instrument_effect_records = {}
        self._instrument_allocations = {}
        self._instrument_cash_roles = {}
        self._instrument_component_states = {}
        # How a descriptor becomes the key its merchant knowledge is filed
        # under. None means "normalize the descriptor", which is right wherever
        # no grammar has named a brand. See `merchant_keys`.
        self._resolve_keys = resolve_keys
        self._mkeys: dict | None = None
        self._mkeys_of: dict = {}
        self._acct: dict[str, _AccountState] = {}
        # Ingest read-model, maintained incrementally alongside balances.
        self._captured: dict[str, str] = {}     # raw capture identity only
        self._classified_types: dict[str, dict] = {}
        self._classification_responses: dict[tuple, list] = {}
        self._capture_event_ids: dict[str, str] = {}
        self._classification_revision = (0, '')
        # What the file was called where it came from, kept beside the type so a
        # document can be listed under a name its owner recognises rather than
        # under the address its own bytes decide.
        self._captured_names: dict[str, str] = {}   # doc_id -> filename
        self._replies: dict[str, str] = {}      # doc_id -> latest extract reply
        # Every document some model was asked about at all, whether or not the
        # reply parsed. A document in this set was read; one outside it was
        # never read, and the two are different things to tell a person.
        self._acquisitions: dict[str, dict] = {}
        self._read_attempted: set[str] = set()  # doc_ids with any ReadRecorded
        # And those whose reading declared itself usable. The reading says so
        # about itself; whether anything was later done with it is a different
        # fact, recorded elsewhere and never read as this one.
        self._read_parsed: set[str] = set()     # doc_ids whose extract parsed
        # What the ledger posted for a document's closing, which is the
        # corrected figure when a person ruled on one. The reply is what the
        # model read; this is what was accepted.
        self._doc_closing: dict[str, tuple] = {}
        # The per-account statement register, derived from those replies on
        # first ask and dropped whenever a new reading arrives.
        self._statements: dict | None = None
        self._posted: set[str] = set()           # doc_ids with posting events
        # (account, period end) -> (doc_id, closing amount). A statement is
        # identified by whose account it is and the day its period ends; this is
        # what a second copy of one is recognised against.
        self._periods: dict[tuple[str, str], tuple[str, str]] = {}
        # Pay decompositions already on the ledger, as (description, pay date,
        # gross). A stub has no balance and no closing figure, so it is
        # recognised by the decomposition it would write.
        self._account_open_counts: dict[str, int] = {}
        self._accounting_rules: dict[str, dict] = {}
        self._accounting_corrections: dict[str, dict] = {}
        self._accounting_rule_applications: list[dict] = []
        self._decomposed: set[tuple[str, str, str]] = set()
        self._held: dict[str, dict] = {}         # doc_id -> latest StatementHeld body
        # Brokerage holdings and activity have independent reconciliation
        # gates. A valid snapshot can post while these movements stay held.
        self._activity_held: dict[str, dict] = {}
        self._aliases: dict[str, str] = {}       # learned: signal-key -> account_id
        self._alias_evidence: dict[str, dict] = {}  # safe scope of new aliases
        # A person's ruling for one exact document. Unlike a lossy signal alias,
        # this can safely choose among several accounts sharing the same last four.
        self._document_account_aliases: dict[str, str] = {}
        # Transfer overlay: links between two movement keys, and unresolved
        # suggestions awaiting a ruling. Links are ledger-wide rather than
        # per-account, because a transfer spans two accounts.
        self._links: dict[frozenset, dict] = {}         # {a,b} -> {status,grade,by}
        self._transfer_suggestions: dict[str, dict] = {}  # movement key -> body
        # Category overlay: movement key -> {category, grade, by, descriptor}.
        # A human confirmation (verified) supersedes a model suggestion
        # (unverified); the highest-trust ruling is kept.
        self._categories: dict[str, dict] = {}
        # The tag overlay, in its own state and its own event type, so "tags
        # never leave this device" stays an event-level rule.
        self._movement_tags: dict[str, list] = {}
        self._merchant_tags: dict[str, list] = {}
        self._category_alias_map: dict[str, str] = {}
        # The same category folds, keyed and valued by subcategory identity, so
        # a ruling recorded against one spelling reaches every spelling the
        # separator fold declares the same. Built here rather than folded per
        # lookup: `derived_category` reads it once per movement.
        self._subcategory_alias_map: dict[str, str] = {}
        self._tag_alias_map: dict[str, str] = {}
        # Merchant catalog: normalized merchant -> {category, grade, by}. The
        # prior a transaction's category derives from when it has no
        # per-movement override. Highest-trust ruling wins.
        self._merchant_categories: dict[str, dict] = {}
        # Rulings: (scope, subject) -> body. One dict for every scope, so a
        # movement ruling and a merchant ruling are looked up the same way.
        self._rulings: dict[tuple[str, str], dict] = {}
        # Every attribute ruling ever recorded, in arrival order, not just the
        # latest. A correction must not reach backwards: an earlier point on
        # the net-worth curve has to keep reading the answer that was true when
        # it was drawn, the same reason closings and holdings keep histories.
        self._attribute_history: list[dict] = []
        # Declined questions: question id -> the decline body, which snapshots
        # the stake (amount, count) the question showed when it was set aside.
        # The queue compares against the live stake; this only remembers.
        self._declined: dict[str, dict] = {}
        # Durable turns in arrival order and proposals with immutable input data.
        self._conversation_turns: list[dict] = []
        self._delivered_allocation_answers = {}
        self._conversation_turn_index: dict[str, int] = {}
        self._conversation_proposals: dict[str, dict] = {}
        # Save-up goals preserve complete term snapshots and every reservation
        # movement. Desired targets never become money merely by existing.
        self._goals: dict[str, dict] = {}
        self._goal_proposals: dict[str, dict] = {}
        # Findings set aside at the exact evidence stake a person saw. The
        # finding projection compares it to the live stake and uses no clock.
        self._finding_set_asides: dict[str, dict] = {}
        self._agent_log: list[dict] = []
        # Own-account token index, built lazily and invalidated when a new
        # account is opened. Recognizes an internal movement when no transfer
        # link was formed.
        self._own_tokens_cache: dict[str, set[str]] | None = None
        from ..instruments import fold_change, observations_as_of, visible_events
        events = tuple(events)
        complete_history = {}
        for event in events:
            if event.event_type == "InstrumentObservationRecorded":
                fold_change(complete_history, event)
        self._instrument_observations = observations_as_of(complete_history, as_of)
        sequences = {event.event_id: index for index, event in enumerate(events)}
        for event in visible_events(events, as_of):
            self.apply(event, source_sequence=sequences[event.event_id])
        self._source_event_count = len(events)
        self._measurement_sources.finish(self, events)

    def apply(self, event: Event, *, source_sequence=None) -> None:
        """Fold one event into the projection (respecting an as_of horizon)."""
        self._event_source_sequence = (self._source_event_count if source_sequence is None else source_sequence)
        self._source_event_count = max(self._source_event_count, self._event_source_sequence + 1)
        self._measurement_sources.observe_source(event)
        # The statement register is derived from this fold, so any event may
        # change it and every event drops it.
        self._statements = None
        if self.as_of is not None and event.occurred_at > self.as_of:
            return          # ISO dates sort lexically; skip the future
        self._apply(event)
        self._measurement_sources.after_event(self, event, self._event_source_sequence)
        self._classification_revision = (self._classification_revision[0] + 1, event.event_id)

    def _state(self, account: str) -> _AccountState:
        state = self._acct.setdefault(account, _AccountState())
        state.investment_horizon = self.as_of or "9999-12-31"
        return state

    def _apply(self, event: Event) -> None:
        """Fold one event into projection state, by its type."""
        self._record_instrument_effect(event)
        handler = self._APPLY_BY_EVENT.get(event.event_type)
        if handler is not None:
            handler(self, event)

    def _record_instrument_effect(self, event: Event) -> None:
        """Remember an instrument-effect identity before the type fold.

        Every event is checked, including a type this projection does not
        fold. A repeated identity is refused.
        """
        effect_key = event.body.get("instrument_effect_key", event.body.get("instrument_declaration_key"))
        if effect_key is not None:
            if type(effect_key) is not str or not effect_key:
                raise ValueError("instrument effect key must be nonempty text")
            if effect_key in self._instrument_effect_keys:
                raise ValueError("duplicate instrument effect identity")
            self._instrument_effect_keys.add(effect_key)
            self._instrument_effect_records[effect_key] = event

    def _apply_financial_account_reference_observed(self, event: Event) -> None:
        did = event.provenance.doc_id
        from ..instruments import reference_event
        from ...domain.instrument_contracts import Source
        reference_event(event.body.get("account_id"), event.body.get("reference"), event.occurred_at,
                        Source(did, event.provenance.page), scope=event.body.get("scope"),
                        identity_page_count=event.body.get("identity_page_count"))
        if set(event.body) - {"account_id", "reference", "scope", "instrument_declaration_key", "identity_page_count"}:
            raise ValueError("unknown source-reference fields")
        self._instrument_account_refs.setdefault(event.body["account_id"], []).append({
            "reference": event.body["reference"], "scope": event.body["scope"], "doc_id": did,
            "page": event.provenance.page, "identity_page_count": event.body.get("identity_page_count")})

    def _apply_instrument_family_declared(self, event: Event) -> None:
        did = event.provenance.doc_id
        from ..instruments import family_event
        from ...domain.instrument_contracts import Source
        family_event(event.body.get("account_id"), event.body.get("family"), event.occurred_at, Source(did, event.provenance.page))
        if set(event.body) - {"account_id", "family", "instrument_declaration_key"}:
            raise ValueError("instrument family declaration has unknown fields")
        self._instrument_families.setdefault(event.body["account_id"], []).append({
            "family": event.body["family"], "event_id": event.event_id, "doc_id": did, "effective": event.occurred_at})

    def _apply_instrument_observation_recorded(self, event: Event) -> None:
        from ..instruments import fold_change
        from ..instruments import decode_change
        change = decode_change(event.body.get("record"))
        if change.observation_id not in self._instrument_observations:
            fold_change(self._instrument_observations, event)
        from ..mortgage_known_allocation import KnownPaymentAllocation,validate_core_binding
        for key,allocation in tuple(self._instrument_allocations.items()):
            if type(allocation) is KnownPaymentAllocation:
                try:
                    validate_core_binding(allocation,self)
                except ValueError:
                    del self._instrument_allocations[key]

    def _apply_instrument_payment_allocated(self, event: Event) -> None:
        et = event.event_type
        from ..instrument_effects import allocation_from_event
        from ..mortgage_known_allocation import known_allocation_from_event
        allocation = known_allocation_from_event(event) if et == "InstrumentKnownPaymentAllocated" else allocation_from_event(event)
        if et == "InstrumentKnownPaymentAllocated":
            from ..mortgage_known_allocation import validate_source_binding, validate_core_binding
            validate_source_binding(allocation, self._instrument_observations,
                self._instrument_cash_dependencies.get(allocation.receipt.cash_event_id),
                self._instrument_source_reads.get(allocation.payment.reference.source.doc_id))
            validate_core_binding(allocation,self)
        prior = self._instrument_allocations.get(allocation.movement_key)
        if prior is not None and prior != allocation:
            raise ValueError("conflicting live payment allocations")
        self._instrument_allocations[allocation.movement_key] = allocation

    def _apply_instrument_component_state_recorded(self, event: Event) -> None:
        from ..instrument_effects import component_state_from_event
        state = component_state_from_event(event)
        self._instrument_component_states[state.observation_id] = state

    def _apply_account_opened(self, event: Event) -> None:
        did = event.provenance.doc_id
        account = event.body["account_id"]
        self._account_open_counts[account] = self._account_open_counts.get(account, 0) + 1
        st = self._state(account)
        st.seen = True
        st.kind = event.body.get("kind", "")
        st.currency = event.body.get("currency", "")
        st.name = event.body.get("name", "")
        st.institution = event.body.get("institution", "")
        st.number = event.body.get("account_number", "")
        st.names = list(event.body.get("account_names", []))
        # An absent `origin` reads as `issued`: an event written before the
        # field existed came from a document.
        st.origin = event.body.get("origin", ISSUED)
        st.jurisdiction = event.body.get("jurisdiction", "")
        st.opened_at = st.opened_at or event.occurred_at
        if did:
            st.doc_ids.add(did)
        self._own_tokens_cache = None      # a new account changes the index
        # Which grammar reads an account's descriptors follows from its
        # institution and kind, so learning either re-keys its merchants.
        self._mkeys, self._mkeys_of = None, {}

    def _apply_account_identity_observed(self, event: Event) -> None:
        did = event.provenance.doc_id
        account = event.body["account_id"]
        st = self._state(account)
        observed_number = event.body.get("account_number", "")
        # Only genuine full-number evidence can strengthen the stored
        # identity. A mask exposing many digits is still partial evidence.
        if (usable_full_number(observed_number)
                and not usable_full_number(st.number)):
            st.number = observed_number
        st.institution = st.institution or event.body.get("institution", "")
        for name in event.body.get("account_names", []):
            if name and name not in st.names:
                st.names.append(name)
        if did:
            st.doc_ids.add(did)
        self._own_tokens_cache = None
        self._mkeys, self._mkeys_of = None, {}

    def _apply_opening_balance_observed(self, event: Event) -> None:
        did = event.provenance.doc_id
        acct = event.body["account_id"]
        amount = Decimal(event.body["amount"])
        st = self._state(acct)
        st.seen = True
        if did:
            st.doc_ids.add(did)
        if did:
            self._posted.add(did)
        # Keep the EARLIEST opening; it is injected once at query time, so a
        # backfilled older statement re-seats it rather than adding a seed.
        if st.opening is None or event.occurred_at < st.opening_date:
            st.opening = amount
            st.opening_date = event.occurred_at
            st.opening_prov = event.provenance

    def _apply_model_extraction_response_recorded(self, event: Event) -> None:
        body = event.body
        key = tuple(body.get(field) for field in ('doc_id', 'extraction_id', 'phase', 'phase_attempt'))
        self._classification_responses.setdefault(key, []).append(event)

    def _apply_document_captured(self, event: Event) -> None:
        self._captured[event.body["doc_id"]] = event.body.get("doc_type", "")
        self._capture_event_ids[event.body['doc_id']] = event.event_id
        self._captured_names[event.body["doc_id"]] = event.body.get(
            "filename", "")

    def _apply_read_recorded(self, event: Event) -> None:
        from .coverage import classified_claim
        key = tuple(event.body.get(field) for field in ('doc_id', 'extraction_id', 'phase', 'phase_attempt'))
        claim = classified_claim(event, self._classification_responses.get(key, ()))
        if claim is not None:
            self._classified_types.setdefault(event.body['doc_id'], {})[event.event_id] = claim
        if event.body.get('phase','extract')=='extract' and event.body.get('doc_id'):
            self._instrument_source_reads[event.body['doc_id']]=event
        from ...acquisition import local_read
        if local_read(event.body):
            self._acquisitions[event.body["doc_id"]] = dict(event.body["acquisition"])

        # The reply a model gave for a document, kept verbatim so a reader
        # above this layer can recover what the document declared about
        # itself. Later replies win, so a document re-read after a prompt
        # change is described by the newer reading. Text only: this layer
        # parses nothing and knows no document format.
        doc = event.body.get("doc_id", "")
        if doc:
            # That a model was asked is recorded for every phase and
            # whatever came back; what it said is kept only where the
            # extract pass parsed. A read that yielded nothing happened.
            self._read_attempted.add(doc)
            if (event.body.get("phase", "extract") == "extract"
                    and event.body.get("parse_ok")):
                self._read_parsed.add(doc)
                if "acquisition" in event.body:
                    from ...domain.curated_reading import decode_retained_input
                    self._replies[doc] = decode_retained_input(event.body)
                else:
                    self._replies[doc] = event.body.get("response_text", "")

    def _apply_statement_held(self, event: Event) -> None:
        if event.body.get("reason") == "activity":
            self._activity_held[event.body["doc_id"]] = event.body
        else:
            self._held[event.body["doc_id"]] = event.body

    def _apply_brokerage_activity_held(self, event: Event) -> None:
        self._activity_held[event.body["doc_id"]] = event.body

    def _apply_brokerage_activity_resolved(self, event: Event) -> None:
        self._activity_held.pop(event.body["doc_id"], None)

    def _apply_account_alias_confirmed(self, event: Event) -> None:
        if event.body.get("learn_signal", True):
            alias = event.body["alias_key"]
            self._aliases[alias] = event.body["account_id"]
            # Absence means a legacy event whose historical broad replay
            # must remain readable. New events carry all three keys.
            if any(key in event.body for key in
                   ("match_names", "match_label", "kind")):
                self._alias_evidence[alias] = {
                    "names": list(event.body.get("match_names") or []),
                    "label": event.body.get("match_label", ""),
                    "kind": event.body.get("kind", ""),
                }
            else:
                self._alias_evidence.pop(alias, None)
        doc = event.body.get("doc_id", "")
        if doc:
            self._document_account_aliases[doc] = event.body["account_id"]

    def _apply_transfer_linked(self, event: Event) -> None:
        pair = frozenset({event.body["a"], event.body["b"]})
        # `decided_by` only, not the whole evidence dict: the evidence
        # carries both descriptions verbatim, while the rule's NAME is what
        # makes a link reviewable and carries nothing personal.
        self._links[pair] = {"status": "linked", "grade": event.body.get("grade", ""),
                             "by": event.body.get("by", ""),
                             "decided_by": (event.body.get("evidence")
                                            or {}).get("decided_by", "")}
        # A confirmed/auto link resolves any pending suggestion on either leg.
        self._transfer_suggestions.pop(event.body["a"], None)
        self._transfer_suggestions.pop(event.body["b"], None)

    def _apply_transfer_unlinked(self, event: Event) -> None:
        pair = frozenset({event.body["a"], event.body["b"]})
        self._links[pair] = {"status": "unlinked"}
        # A rejection also dismisses any pending suggestion on either leg.
        self._transfer_suggestions.pop(event.body["a"], None)
        self._transfer_suggestions.pop(event.body["b"], None)

    def _apply_transfer_suggested(self, event: Event) -> None:
        self._transfer_suggestions[event.body["a"]] = event.body

    def _apply_category_assigned(self, event: Event) -> None:
        key = event.body["movement_key"]
        prior = self._categories.get(key)
        if prior is None:
            self._categories[key] = event.body
        else:
            incoming = dict(event.body)
            category_prior = prior.get("category_grade", prior.get("grade", ""))
            category_new = incoming.get(
                "category_grade", incoming.get("grade", ""))
            subcategory_prior = (prior.get(
                "subcategory_grade", prior.get("grade", ""))
                if prior.get("subcategory") else "")
            subcategory_new = (incoming.get(
                "subcategory_grade", incoming.get("grade", ""))
                if incoming.get("subcategory") else "")
            category_source = (incoming if _grade_rank(category_new)
                               >= _grade_rank(category_prior) else prior)
            subcategory_source = (incoming if _grade_rank(subcategory_new)
                                  >= _grade_rank(subcategory_prior) else prior)
            applied = dict(category_source)
            applied.update({
                "subcategory": subcategory_source.get("subcategory", ""),
                "subcategory_grade": subcategory_source.get(
                    "subcategory_grade", subcategory_source.get("grade", "")),
                "subcategory_by": subcategory_source.get(
                    "subcategory_by", subcategory_source.get("by", "")),
                "category_grade": category_source.get(
                    "category_grade", category_source.get("grade", "")),
                "category_by": category_source.get(
                    "category_by", category_source.get("by", "")),
            })
            component_grades = [applied["category_grade"],
                                applied["subcategory_grade"]]
            applied["grade"] = min(
                component_grades, key=_grade_rank)
            component_by = {applied["category_by"], applied["subcategory_by"]}
            applied["by"] = (component_by.pop()
                             if len(component_by) == 1 else "mixed")
            self._categories[key] = applied

    def _apply_accounting_rule_recorded(self, event: Event) -> None:
        self._accounting_rules[event.body["rule_id"]] = dict(event.body)

    def _apply_accounting_rule_applied(self, event: Event) -> None:
        self._accounting_rule_applications.append(dict(event.body))

    def _apply_accounting_correction_recorded(self, event: Event) -> None:
        self._accounting_corrections[event.body["correction_id"]] = dict(event.body,
            _created_open_counts={account: self._account_open_counts.get(account, 0)
                                  for account in event.body.get("created_accounts", [])})

    def _apply_accounting_correction_undone(self, event: Event) -> None:
        self._accounting_rules.pop(event.body.get("rule_id", ""), None)
        correction = self._accounting_corrections.get(event.body["correction_id"])
        if correction is not None:
            correction["undone"] = True

    def _apply_accounting_treatment_restored(self, event: Event) -> None:
        movement = event.body["movement"]
        key = (SCOPE_MOVEMENT, movement)
        if event.body["previous"]:
            self._rulings[key] = event.body["previous"]
        else:
            self._rulings.pop(key, None)
        if event.body.get("previous_category"):
            self._categories[movement] = event.body["previous_category"]
        else:
            self._categories.pop(movement, None)

    def _apply_ruling_recorded(self, event: Event) -> None:
        ruling = dict(event.body)
        key = (ruling["scope"], ruling["subject"])
        # The date travels with the ruling: an attribute stated in
        # September must not change what an earlier point on the net-worth
        # curve says about itself. Defaults belong to this projection
        # view; canonical event input must retain its committed bytes.
        ruling.setdefault("occurred_at", event.occurred_at)
        prior = self._rulings.get(key)
        # Same precedence as every other overlay: a verified ruling wins and
        # is never overwritten by a model's later guess.
        if prior is None or ruling.get("grade") == VERIFIED or prior.get("grade") != VERIFIED:
            self._rulings[key] = ruling
        if ruling["scope"] == SCOPE_ACCOUNT:
            self._own_tokens_cache = None
        if ruling["scope"] == SCOPE_ATTRIBUTE:
            self._attribute_history.append(dict(ruling))
        # Label aliases are maintained here rather than derived per lookup:
        # `derived_category` is the funnel every aggregate reads through, so
        # a per-lookup derivation would rebuild the map on every call.
        scope = ruling["scope"]
        if scope in (SCOPE_CATEGORY, SCOPE_TAG) and ruling.get("same_as"):
            target = (self._category_alias_map if scope == SCOPE_CATEGORY
                      else self._tag_alias_map)
            target[ruling["subject"]] = ruling["same_as"]
            if scope == SCOPE_CATEGORY:
                raw_subject = ruling["subject"]
                raw_same_as = ruling["same_as"]
                subject = subcategory_identity(raw_subject)
                same_as = subcategory_identity(raw_same_as)
                # A fold whose two sides share one identity is already
                # folded, and would be a step from a label to itself.
                if subject and same_as and subject != same_as:
                    # Preserve the raw historical spellings here.  Alias
                    # resolution normalizes the complete graph at once so
                    # two raw keys with one identity and different targets
                    # remain a detectable collision rather than silently
                    # overwriting each other during projection replay.
                    self._subcategory_alias_map[raw_subject] = raw_same_as

    def _apply_question_declined(self, event: Event) -> None:
        self._declined[event.body["question_id"]] = {
            **event.body, "event_id": event.event_id}

    def _apply_conversation_turn_opened(self, event: Event) -> None:
        turn_id = event.body.get("turn_id", "")
        if turn_id and turn_id not in self._conversation_turn_index:
            self._conversation_turn_index[turn_id] = len(
                self._conversation_turns)
            self._conversation_turns.append({
                **event.body, "occurred_at": event.occurred_at,
                "event_id": event.event_id, "outcome": "stale",
                "message": "", "reason": "interrupted",
                "answer": {}, "proposal_id": ""})

    def _apply_conversation_turn_settled(self, event: Event) -> None:
        turn_id = event.body.get("turn_id", "")
        index = self._conversation_turn_index.get(turn_id)
        if index is not None:
            self._conversation_turns[index].update({
                "outcome": event.body.get("outcome", ""),
                "message": event.body.get("message", ""),
                "reason": event.body.get("reason", ""),
                "answer": dict(event.body.get("answer") or {}),
                "proposal_id": event.body.get("proposal_id", ""),
                "settled_event_id": event.event_id})

        answer=event.to_dict()["body"].get("answer")
        if event.body.get("outcome")=="completed" and isinstance(answer,dict) and answer.get("answered") is True and "allocation_selection_manifest" in answer:
            from ...allocation_continuation import SelectionManifest
            try:
                records=answer["allocation_selection_manifest"]
                if type(records) is not list or not 1<=len(records)<=4:raise ValueError("invalid selection count")
                manifests=tuple(SelectionManifest.from_dict(m) for m in records)
                key=(turn_id,answer["answer_id"])
                if any((m.turn_id,m.answer_id)!=key for m in manifests) or key in self._delivered_allocation_answers:raise ValueError("invalid selection anchor")
                self._delivered_allocation_answers[key]=manifests
                while len(self._delivered_allocation_answers)>8:self._delivered_allocation_answers.pop(next(iter(self._delivered_allocation_answers)))
            except (ValueError,TypeError,KeyError):pass

    def _apply_conversation_proposal_recorded(self, event: Event) -> None:
        proposal_id = event.body.get("proposal_id", "")
        if proposal_id and proposal_id not in self._conversation_proposals:
            self._conversation_proposals[proposal_id] = {
                **event.body, "occurred_at": event.occurred_at,
                "event_id": event.event_id, "status": "open",
                "outcome": "proposal", "message": "", "reason": ""}

    def _apply_conversation_proposal_resolved(self, event: Event) -> None:
        proposal_id = event.body.get("proposal_id", "")
        proposal = self._conversation_proposals.get(proposal_id)
        if proposal is not None and proposal.get("status") == "open":
            proposal.update({
                "status": "resolved",
                "resolution_turn_id": event.body.get("turn_id", ""),
                "outcome": event.body.get("outcome", ""),
                "message": event.body.get("message", ""),
                "reason": event.body.get("reason", ""),
                "resolved_event_id": event.event_id})

    def _apply_goal_created(self, event: Event) -> None:
        goal_id = event.body.get("goal_id", "")
        if goal_id and goal_id not in self._goals:
            self._goals[goal_id] = {
                **event.body, "state": "active",
                "created_at": event.occurred_at,
                "updated_at": event.occurred_at,
                "event_ids": [event.event_id],
                "reservations": {}, "reservation_history": [],
                "issues": []}

    def _apply_goal_terms_changed(self, event: Event) -> None:
        goal_id = event.body.get("goal_id", "")
        goal = self._goals.get(goal_id)
        if goal is not None:
            for key in ("kind", "title", "currency", "target_amount",
                        "target_date", "monthly_contribution",
                        "contribution_day", "proposal_id"):
                goal[key] = event.body.get(key, "")
            goal["updated_at"] = event.occurred_at
            goal["event_ids"].append(event.event_id)

    def _apply_goal_funds(self, event: Event) -> None:
        et = event.event_type
        goal_id = event.body.get("goal_id", "")
        goal = self._goals.get(goal_id)
        if goal is not None:
            account_id = event.body.get("account_id", "")
            amount = Decimal(event.body.get("amount", "0"))
            direction = Decimal("1") if et == "GoalFundsReserved" else Decimal("-1")
            before = goal["reservations"].get(account_id, Decimal("0"))
            applied = amount
            if direction < 0 and amount > before:
                applied = max(before, Decimal("0"))
                goal["issues"].append(
                    f"release_exceeds_reserved:{account_id}:{event.event_id}")
            goal["reservations"][account_id] = max(
                before + direction * applied, Decimal("0"))
            goal["reservation_history"].append({
                **event.body, "kind": "reserved" if direction > 0 else "released",
                "applied_amount": str(applied),
                "valid": applied == amount,
                "occurred_at": event.occurred_at,
                "event_id": event.event_id})
            goal["updated_at"] = event.occurred_at
            goal["event_ids"].append(event.event_id)

    def _apply_goal_state_changed(self, event: Event) -> None:
        goal_id = event.body.get("goal_id", "")
        goal = self._goals.get(goal_id)
        if goal is not None:
            goal["state"] = event.body.get("state", goal["state"])
            goal["proposal_id"] = event.body.get("proposal_id", "")
            goal["updated_at"] = event.occurred_at
            goal["event_ids"].append(event.event_id)

    def _apply_goal_proposal_recorded(self, event: Event) -> None:
        proposal_id = event.body.get("proposal_id", "")
        if proposal_id and proposal_id not in self._goal_proposals:
            self._goal_proposals[proposal_id] = {
                **event.body, "occurred_at": event.occurred_at,
                "event_id": event.event_id, "status": "open",
                "outcome": "proposal", "reason": ""}

    def _apply_goal_proposal_resolved(self, event: Event) -> None:
        proposal_id = event.body.get("proposal_id", "")
        proposal = self._goal_proposals.get(proposal_id)
        if proposal is not None and proposal.get("status") == "open":
            proposal.update({
                "status": "resolved",
                "outcome": event.body.get("outcome", ""),
                "reason": event.body.get("reason", ""),
                "resolved_event_id": event.event_id})

    def _apply_finding_set_aside(self, event: Event) -> None:
        self._finding_set_asides[event.body["finding_id"]] = {
            **event.body, "occurred_at": event.occurred_at,
            "event_id": event.event_id}

    def _apply_agent_acted(self, event: Event) -> None:
        self._agent_log.append({**event.body,
                                "occurred_at": event.occurred_at,
                                "event_id": event.event_id})

    def _apply_merchant_recorded(self, event: Event) -> None:
        merchant = event.body["merchant"]
        prior = self._merchant_categories.get(merchant)
        # Keep the highest-trust record; a later equal-or-higher grade wins.
        # MerchantCategorized (category only) and MerchantEnriched (the
        # richer package-synced record) share this catalog.
        if prior is None or _grade_rank(event.body.get("grade")) >= _grade_rank(prior.get("grade")):
            applied = dict(event.body)
            aliases = set(applied.get("aliases") or ())
            if prior is not None:
                aliases.update(prior.get("aliases") or ())
            if aliases:
                applied["aliases"] = sorted(aliases)
            self._merchant_categories[merchant] = applied
            self._mkeys_of = {}
        elif event.body.get("aliases"):
            aliases = set(prior.get("aliases") or ())
            aliases.update(event.body["aliases"])
            if aliases != set(prior.get("aliases") or ()):
                self._merchant_categories[merchant] = {
                    **prior, "aliases": sorted(aliases)}
                self._mkeys_of = {}

    def _apply_closing_balance_observed(self, event: Event) -> None:
        did = event.provenance.doc_id
        acct = event.body["account_id"]
        st = self._state(acct)
        st.seen = True
        if did:
            st.doc_ids.add(did)
            self._posted.add(did)
            # What was accepted for this document, which is the corrected
            # figure when a person ruled on one.
            self._doc_closing[did] = (event.body["amount"],
                                      event.occurred_at)
            self._periods.setdefault((acct, event.occurred_at),
                                     (did, event.body["amount"]))
        # Across stitched months the latest-dated closing is the current
        # balance to answer with; earlier closings were true when written.
        if st.closing is None or event.occurred_at >= st.closing_date:
            st.closing = Decimal(event.body["amount"])
            st.closing_date = event.occurred_at
            st.closing_prov = event.provenance
            st.closing_confirmed = event.body.get("confirmed_by") == "human"
        # A closing reaches the ledger only from a statement that
        # reconciled, so it grades corroborated; a person who attested it
        # raises that to verified. The grade is derived here, not read off
        # the body, which carries no `grade` key.
        st.closings.append((event.occurred_at, Decimal(event.body["amount"]),
                            VERIFIED if event.body.get("confirmed_by") == "human"
                            else CORROBORATED, did or ""))

    def _apply_movement_tagged(self, event: Event) -> None:
        b = event.body or {}
        bucket = (self._merchant_tags if b.get("scope") == SCOPE_MERCHANT
                  else self._movement_tags)
        bucket[b.get("subject", "")] = list(b.get("tags") or [])

    def _apply_position_observed(self, event: Event) -> None:
        did = event.provenance.doc_id
        acct = event.body["account_id"]
        st = self._state(acct)
        st.seen = True
        if did:
            self._posted.add(did)
        instrument = event.body["instrument"]
        # A cash/sweep line misfiled as a holding by an older read is cash,
        # not a position. Reinterpreting it here rather than only at ingest
        # makes an existing vault correct on the next query, with nothing
        # rewritten; the ingest-side fold stops new ones arriving.
        from ..brokerage import is_cash_row
        bucket = st.position_cash if is_cash_row(instrument) else st.positions
        cb = event.body.get("cost_basis", "")
        record = {
            "units": Decimal(event.body["units"]),
            "market_value": Decimal(event.body["market_value"]),
            "currency": event.body.get("currency", ""),
            "as_of": event.occurred_at,
            "cost_basis": Decimal(cb) if cb not in (None, "") else None,
            "valuation_class": event.body.get("valuation_class", "measured"),
            "grade": event.body.get("grade", ""),
            "provenance": event.provenance,
            "is_cash": is_cash_row(instrument),
            "source_sequence": self._event_source_sequence}
        # History carries the WHOLE measurement, so a reader can rebuild any
        # statement's snapshot, not only the latest one per instrument.
        st.position_history.setdefault(instrument, []).append(record)
        prior = bucket.get(instrument)
        # Keep the latest measurement by value-time (as_of); an earlier one
        # was true when written, and a revaluation is a new observation.
        if prior is None or event.occurred_at >= prior.get("as_of", ""):
            bucket[instrument] = record

    def _apply_transaction_recorded(self, event: Event) -> None:
        did = event.provenance.doc_id
        reference = event.body.get("source_reference", "")
        counterparty = event.body.get("counterparty_reference", "")
        if type(reference) is not str or type(counterparty) is not str:
            raise ValueError("financial references must be text")
        self._instrument_bank_references[event.event_id] = (reference, counterparty)
        if reference and counterparty and event.provenance.doc_id and type(event.provenance.page) is int and event.provenance.page >= 1:
            from ..mortgage_known_allocation import body_digest
            from ...domain.instrument_contracts import Source
            self._instrument_cash_dependencies[event.event_id] = (body_digest(event.body), Source(did,event.provenance.page))
        role = event.body.get("instrument_role")
        if role is not None:
            from ..instruments import INSTRUMENT_ROLES
            if role not in INSTRUMENT_ROLES:
                raise ValueError("unknown instrument cash role")
            self._instrument_cash_roles[event.event_id] = role
        postings = list(postings_of(event))
        # A normal transaction has one currency even though one of its
        # legs is a synthetic income/expense account. Infer it only from
        # already-declared account metadata; ambiguity remains empty.
        currencies = {
            self._acct[p.account].currency
            for p in postings
            if p.account in self._acct and self._acct[p.account].currency
        }
        transaction_currency = next(iter(currencies)) \
            if len(currencies) == 1 else ""
        if did:
            self._posted.add(did)
        for _p in postings:
            if _p.account == "Income:Salary":
                self._decomposed.add((event.body.get("description", ""),
                                      event.occurred_at, str(-_p.amount)))
        # A new descriptor may resolve differently once the ACH corpus
        # grows, so the key map is dropped rather than extended.
        self._mkeys, self._mkeys_of = None, {}
        for p in postings:
            st = self._state(p.account)
            st.seen = True
            st.balance += p.amount           # transaction postings only (no OBE)
            st.lines.append(TxnLine(
                date=event.occurred_at,
                description=event.body.get("description", ""),
                amount=p.amount, grade=p.grade,
                provenance=event.provenance,
                currency=st.currency or transaction_currency,
                transaction_id=event.event_id,
                matched_movement_key=event.body.get("matched_movement_key", ""),
                matched_currency=event.body.get("matched_currency", "")))
            # Period deltas exclude the opening seed (that's tracked apart),
            # so reconciliation is opening + period == closing.
            if p.account != EQUITY_OPENING:
                st.period_deltas.append(p.amount)

        from ..mortgage_known_allocation import KnownPaymentAllocation,validate_core_binding
        for key,allocation in tuple(self._instrument_allocations.items()):
            if type(allocation) is KnownPaymentAllocation:
                try:
                    validate_core_binding(allocation,self)
                except ValueError:
                    del self._instrument_allocations[key]

    _APPLY_BY_EVENT = {
        "FinancialAccountReferenceObserved": _apply_financial_account_reference_observed,
        "InstrumentFamilyDeclared": _apply_instrument_family_declared,
        "InstrumentObservationRecorded": _apply_instrument_observation_recorded,
        "InstrumentPaymentAllocated": _apply_instrument_payment_allocated,
        "InstrumentKnownPaymentAllocated": _apply_instrument_payment_allocated,
        "InstrumentComponentStateRecorded": _apply_instrument_component_state_recorded,
        "AccountOpened": _apply_account_opened,
        "AccountIdentityObserved": _apply_account_identity_observed,
        "OpeningBalanceObserved": _apply_opening_balance_observed,
        "ModelExtractionResponseRecorded": _apply_model_extraction_response_recorded,
        "DocumentCaptured": _apply_document_captured,
        "ReadRecorded": _apply_read_recorded,
        "StatementHeld": _apply_statement_held,
        "BrokerageActivityHeld": _apply_brokerage_activity_held,
        "BrokerageActivityResolved": _apply_brokerage_activity_resolved,
        "AccountAliasConfirmed": _apply_account_alias_confirmed,
        "TransferLinked": _apply_transfer_linked,
        "TransferUnlinked": _apply_transfer_unlinked,
        "TransferSuggested": _apply_transfer_suggested,
        "CategoryAssigned": _apply_category_assigned,
        "AccountingRuleRecorded": _apply_accounting_rule_recorded,
        "AccountingRuleApplied": _apply_accounting_rule_applied,
        "AccountingCorrectionRecorded": _apply_accounting_correction_recorded,
        "AccountingCorrectionUndone": _apply_accounting_correction_undone,
        "AccountingTreatmentRestored": _apply_accounting_treatment_restored,
        "RulingRecorded": _apply_ruling_recorded,
        "QuestionDeclined": _apply_question_declined,
        "ConversationTurnOpened": _apply_conversation_turn_opened,
        "ConversationTurnSettled": _apply_conversation_turn_settled,
        "ConversationProposalRecorded": _apply_conversation_proposal_recorded,
        "ConversationProposalResolved": _apply_conversation_proposal_resolved,
        "GoalCreated": _apply_goal_created,
        "GoalTermsChanged": _apply_goal_terms_changed,
        "GoalFundsReserved": _apply_goal_funds,
        "GoalFundsReleased": _apply_goal_funds,
        "GoalStateChanged": _apply_goal_state_changed,
        "GoalProposalRecorded": _apply_goal_proposal_recorded,
        "GoalProposalResolved": _apply_goal_proposal_resolved,
        "FindingSetAside": _apply_finding_set_aside,
        "AgentActed": _apply_agent_acted,
        "MerchantCategorized": _apply_merchant_recorded,
        "MerchantEnriched": _apply_merchant_recorded,
        "ClosingBalanceObserved": _apply_closing_balance_observed,
        "MovementTagged": _apply_movement_tagged,
        "PositionObserved": _apply_position_observed,
        "TransactionRecorded": _apply_transaction_recorded,
    }
