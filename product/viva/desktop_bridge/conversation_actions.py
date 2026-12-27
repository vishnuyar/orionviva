"""Adapt an opened vault to durable conversation and correction handlers.

Turns are blocking requests, and no model is called until one is configured.
"""

from __future__ import annotations

from collections.abc import Mapping
import hashlib
import json
import secrets
from typing import Any

from viva.surface import ActionOutcome

from .._util import calendar_today
from .handlers import BridgeRequestError
from .jobs import JobCancelled, JobRegistry

# Machine reasons for unconfigured and cancelled requests.
UNCONFIGURED = "no_model_named"
CANCELLED = "job_cancelled"

# Progress states exposed for one blocking ask turn.
ASKED = "asked"
SAID = "said"
TURN_STEPS = (ASKED, SAID)


class UnreadableOutcome(RuntimeError):
    """Raised when the engine answered in a shape no outcome word describes."""


class ConversationActions:
    """Adapt one already-open vault into the allowlisted conversation handler."""

    def __init__(self, vault: Any, jobs: JobRegistry | None = None) -> None:
        self._vault = vault
        self._jobs = jobs if jobs is not None else JobRegistry()
        from viva.instrument_conversation import InstrumentConversationContext
        from viva.instrument_runtime import vault_revision_supplier
        vault_identity=hashlib.sha256(str(getattr(vault,"directory",getattr(vault,"path",id(vault)))).encode()).hexdigest()
        self._instrument_context=InstrumentConversationContext(vault_identity,vault_revision_supplier(vault))

    def ask(self, payload: dict[str, Any]) -> dict[str, Any]:
        """One question, and the turn it produced.

        The turn is answered as `completed` when it states an answer and
        `refused` when Viva cannot stand behind one. A refusal is an ordinary
        product reply rather than a transport failure."""
        from viva.persona import moment
        from viva.speak import _shown
        from viva.surface.conversation import (conversation, plan_draft_turn,
                                               unconfigured)

        from viva.ledger.events import (conversation_turn_opened,
                                        conversation_turn_settled)

        question, mirrored, plan_request, context_mode = _ask_request(payload)
        movement_ids, undo_id = _accounting_request(payload)
        if context_mode=="new_question":self._instrument_context.reset()
        recovery=payload.get("continuation_recovery")
        if recovery is not None:
            from viva.allocation_continuation import RecoveryAnchor
            try:self._instrument_context.recover(RecoveryAnchor.from_dict(recovery))
            except (ValueError,RuntimeError):
                return ActionOutcome("refused","The saved allocation selection is unavailable. Select an account and date again.",reason="allocation_recovery_unavailable").as_dict()
        context_epoch=self._instrument_context.epoch
        turn_id = secrets.token_urlsafe(18)
        self._vault.ledger.append(conversation_turn_opened(
            turn_id, "ask", question, _today(), mirrored=mirrored,
            context_mode=context_mode))
        if movement_ids or undo_id:
            from viva.accounting_intelligence import correct_accounting, undo_accounting
            from viva.surface.conversation import _spoken

            result = (undo_accounting(self._vault, undo_id) if undo_id
                      else correct_accounting(self._vault, question, movement_ids))
            completed = result.get("ok") is True and result.get("confirm") is not True
            message = str(result.get("message") or "The transaction could not be changed.")
            said = {
                "state": "ready", "question": question,
                "text": message if completed else "", "answered": completed,
                "refusal": "" if completed else message,
                "status": "answered" if completed else "needs_clarification",
                "outcome_tag": "accounting_correction" if completed else "accounting_target",
                "grade": "", "grade_sentence": "", "figures": [], "gaps": [],
                "spoken": _spoken(message if completed else "", "", [], mirrored),
            }
            if completed and result.get("correction_id") and not undo_id:
                said["accounting_correction"] = {
                    "id": result["correction_id"], "movement_ids": movement_ids,
                    "rule_id": result.get("rule_id", ""),
                }
            outcome = ActionOutcome("completed" if completed else "refused", message,
                                    reason=None if completed else str(result.get("why") or "accounting_target"),
                                    state=said)
            self._vault.ledger.append(conversation_turn_settled(
                turn_id, outcome.kind, outcome.message, _today(),
                reason=outcome.reason or "", answer=said))
            return outcome.as_dict()
        if plan_request:
            from viva import speak
            spec = speak.speak_spec()
            if spec is None:
                draft_reply = {
                    "kind": "waiting", "message": moment("plans_empty_body"),
                    "reason": "model_free_form",
                    "state": {"draft_state": "needs_input", "verb": "create",
                              "draft": {}},
                }
            else:
                from viva.goal_binding import bind_goal_request
                binding = bind_goal_request(self._vault, spec, question)
                if binding.intent == "other":
                    draft_reply = None
                elif binding.intent == "refused":
                    draft_reply = {
                        "kind": "refused",
                        "message": moment(
                            "refusal_model_unreachable"
                            if binding.reason == "model_unreachable"
                            else "plans_action_refused"),
                        "reason": binding.reason,
                        "state": {"draft_state": "refused", "verb": "create",
                                  "draft": {}},
                    }
                else:
                    from .plan_actions import PlanActions
                    draft_reply = PlanActions(self._vault).draft(binding.payload)
            if draft_reply is not None:
                state = dict(draft_reply.get("state") or {})
                draft_state = str(state.get("draft_state") or "refused")
                said = plan_draft_turn(
                    question, str(draft_reply.get("message") or ""),
                    draft_state, str(state.get("verb") or "create"),
                    state.get("draft") if isinstance(state.get("draft"), dict)
                    else None,
                    str(draft_reply.get("reason") or ""), mirrored)
                kind = str(draft_reply.get("kind") or "refused")
                outcome = ActionOutcome(
                    kind, str(draft_reply.get("message") or ""),
                    reason=str(draft_reply.get("reason") or "") or None,
                    state=said)
                self._vault.ledger.append(conversation_turn_settled(
                    turn_id,outcome.kind,outcome.message,_today(),
                    reason=outcome.reason or "",answer=said))
                return outcome.as_dict()
        try:
            session = self._opened(context_mode, turn_id)
        except ValueError:
            return self._settle_ask(
                turn_id, ActionOutcome(
                    "refused", moment("conversation_runtime_unavailable"),
                    reason="runtime_unavailable",
                    state={"state": "ready", "question": question, "text": "",
                           "answered": False,
                           "refusal": moment("conversation_runtime_unavailable"),
                           "status": "failed",
                           "outcome_tag": "runtime_unavailable",
                           "grade": "", "grade_sentence": "", "figures": [],
                           "gaps": [], "spoken": {}}))
        if session is None:
            return self._settle_ask(
                turn_id, self._model_free_ask(
                    question, mirrored, turn_id, conversation, unconfigured,
                    moment, _shown))
        job = self._jobs.open("viva.conversation.ask", TURN_STEPS)
        try:
            with job:
                job.checkpoint()
                session.instrument_context=self._instrument_context
                turn = self._viewpoint_or_session(session, question)
                job.reached(ASKED)
                said = conversation(
                    turn, _shown(turn.result), mirrored,
                    projection=self._vault.ledger.projection(),
                    turn_id=turn_id)
                answer_id=secrets.token_urlsafe(18)
                said["answer_id"]=answer_id
                manifests=self._instrument_context.manifests(turn,turn_id,answer_id)
                if manifests:said["allocation_selection_manifest"]=[m.to_dict() for m in manifests]
                job.reached(SAID)
                outcome = ActionOutcome(
                    "completed" if said["answered"] else "refused",
                    said["text"] or said["refusal"],
                    reason=None if said["answered"] else "not_answered",
                    state={"job_id": job.job_id, **said})
                with self._instrument_context.delivery_lock:
                    def settle(_projection):
                        nonlocal outcome,said,manifests
                        current=self._vault.ledger.store._cached_identity()[:2]
                        if getattr(turn,"instrument_read",False) and (turn.delivery_identity is None or current!=turn.delivery_identity or context_epoch!=self._instrument_context.epoch):
                            said={"state":"ready","question":question,"answer_id":answer_id,"text":"","answered":False,
                                "refusal":moment("refusal_bad_delivery"),"status":"missing_data","outcome_tag":"current_data_unavailable",
                                "grade":"","grade_sentence":"","figures":[],"numerical_receipts":[],"source_assertions":[],"target_premises":[],"gaps":[],"options":[],"missing":[],"spoken":{}}
                            manifests=()
                            outcome=ActionOutcome("refused",said["refusal"],reason="current_data_unavailable",state={"job_id":job.job_id,**said})
                        return (conversation_turn_settled(turn_id,outcome.kind,outcome.message,_today(),reason=outcome.reason or "",answer=said),)
                    self._vault.ledger.append_atomically(settle)
                    is_allocation=any(n.get("tool")=="read_instrument_details" and n.get("args",{}).get("view")=="allocation" for n in getattr(turn,"program",{}).get("nodes",()))
                    if said["answered"] and is_allocation:self._instrument_context.current_selection_ids=()
                    if manifests:
                        try:
                            receipt_ids=self._instrument_context.delivered(manifests,turn_id,answer_id)
                            outcome.state.update(allocation_selection_ids=list(receipt_ids),continuation_eligible=bool(receipt_ids))
                        except (ValueError,RuntimeError):
                            outcome.state.update(allocation_selection_ids=[],continuation_eligible=False)
                return outcome.as_dict()
        except JobCancelled:
            outcome = ActionOutcome("refused", moment("jobs_stopped"),
                                    reason=CANCELLED,
                                    state={"job_id": job.job_id})
            self._vault.ledger.append(conversation_turn_settled(
                turn_id, outcome.kind, outcome.message, _today(),
                reason=outcome.reason or "", answer=outcome.state))
            return outcome.as_dict()

    def answer(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Answer one live question and persist the complete outcome."""
        from viva.engine import answer_question
        from viva.ledger.events import (
            conversation_proposal_recorded, conversation_turn_opened,
            conversation_turn_settled)
        from viva.questions import find_question

        question_id, said = _answer_request(payload)
        question = find_question(self._vault.ledger, question_id)
        if question is None:
            from viva.persona import moment
            return ActionOutcome("refused", moment("reply_question_closed"),
                                 reason="not_open").as_dict()
        turn_id = secrets.token_urlsafe(18)
        self._vault.ledger.append(conversation_turn_opened(
            turn_id, "answer", question.text, _today(), said=said,
            question_id=question.id))
        result = answer_question(self._vault, question.id, said)
        proposal = result.get("proposal")
        proposal_id = ""
        if (result.get("ok") is True and result.get("confirm") is True
                and isinstance(proposal, dict)):
            proposal_id = secrets.token_urlsafe(18)
            result = {**result, "proposal": {
                **proposal, "proposal_id": proposal_id}}
            self._vault.ledger.append(conversation_proposal_recorded(
                proposal_id, turn_id, question.id,
                str(proposal.get("summary") or ""), proposal,
                _question_stake(question), _today()))
        outcome = _outcome_of(result)
        self._vault.ledger.append(conversation_turn_settled(
            turn_id, outcome.kind, outcome.message, _today(),
            reason=outcome.reason or "", answer=outcome.state,
            proposal_id=proposal_id))
        return outcome.as_dict()

    def decline(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Set one live question aside inside the durable timeline."""
        from viva.engine import decline_question
        from viva.ledger.events import (conversation_turn_opened,
                                        conversation_turn_settled)
        from viva.questions import find_question

        question_id, reason = _decline_request(payload)
        question = find_question(self._vault.ledger, question_id)
        if question is None:
            from viva.persona import moment
            return ActionOutcome("refused", moment("reply_question_closed"),
                                 reason="not_open").as_dict()
        turn_id = secrets.token_urlsafe(18)
        self._vault.ledger.append(conversation_turn_opened(
            turn_id, "decline", question.text, _today(),
            question_id=question.id))
        outcome = _outcome_of(decline_question(
            self._vault, question.id, reason))
        self._vault.ledger.append(conversation_turn_settled(
            turn_id, outcome.kind, outcome.message, _today(),
            reason=outcome.reason or ""))
        return outcome.as_dict()

    def confirm(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Confirm the exact persisted proposal only while its basis is live."""
        from viva.engine import confirm_proposal
        from viva.ledger.events import (
            conversation_proposal_resolved, conversation_turn_opened,
            conversation_turn_settled)
        from viva.persona import moment
        from viva.questions import find_question

        proposal_id, said, asked = _confirm_request(payload)
        proposal = self._vault.ledger.projection().conversation_proposal(
            proposal_id)
        if proposal is None or proposal.get("status") != "open":
            return ActionOutcome("refused", moment("reply_question_closed"),
                                 reason="proposal_not_open").as_dict()
            # The proposal basis excludes the audit turn appended by this action.
        question = find_question(
            self._vault.ledger, str(proposal.get("question_id") or ""))
        basis_is_live = (question is not None
                         and _question_stake(question) == proposal.get("stake"))
        turn_id = secrets.token_urlsafe(18)
        summary = str(proposal.get("summary") or asked or "Confirm correction")
        self._vault.ledger.append(conversation_turn_opened(
            turn_id, "confirm", summary, _today(), said=said))
        if not basis_is_live:
            outcome = ActionOutcome(
                "stale", moment("reply_question_closed"),
                reason="proposal_basis_changed")
        else:
            result = confirm_proposal(
                self._vault, dict(proposal.get("proposal") or {}), said,
                asked=asked or summary)
            if result.get("ok") and result.get("confirmed") is False:
                outcome = ActionOutcome(
                    "set_aside", str(result.get("message") or ""))
            else:
                outcome = _outcome_of(result)
        # Refused interpretations leave the proposal open; terminal or stale
        # outcomes resolve it.
        if outcome.kind != "refused":
            self._vault.ledger.append(conversation_proposal_resolved(
                proposal_id, turn_id, outcome.kind, outcome.message, _today(),
                reason=outcome.reason or ""))
        self._vault.ledger.append(conversation_turn_settled(
            turn_id, outcome.kind, outcome.message, _today(),
            reason=outcome.reason or ""))
        return outcome.as_dict()

    def _settle_ask(self, turn_id: str, outcome: ActionOutcome) -> dict[str, Any]:
        """Persist one settled ask outcome and return its bridge payload."""
        from viva.ledger.events import conversation_turn_settled

        self._vault.ledger.append(conversation_turn_settled(
            turn_id, outcome.kind, outcome.message, _today(),
            reason=outcome.reason or "", answer=outcome.state))
        return outcome.as_dict()

    def _viewpoint_or_session(self, session, question):
        """Prefer a Financial Body graph read, else the model session."""
        from viva.financial_body_questions import answer_financial_body_question

        body = answer_financial_body_question(self._vault, question)
        return body if body is not None else session.ask(question)

    def _model_free_ask(self, question, mirrored, turn_id, conversation,
                        unconfigured, moment, shown):
        """Answer a reviewed core question, or refuse until a model is named."""
        from viva.core_questions import answer_core_question
        from viva.financial_body_questions import answer_financial_body_question

        core = (answer_financial_body_question(self._vault, question)
                or answer_core_question(self._vault, question))
        if core is None:
            return ActionOutcome(
                "refused", moment("conversation_unconfigured"),
                reason=UNCONFIGURED, state=unconfigured())
        said = conversation(
            core, shown(core.result), mirrored,
            projection=self._vault.ledger.projection(),
            turn_id=turn_id)
        return ActionOutcome(
            "completed" if said["answered"] else "refused",
            said["text"] or said["refusal"],
            reason=None if said["answered"] else "not_answered",
            state=said)

    def _opened(self, context_mode: str | None = None,
                current_turn_id: str = ""):
        """Build an Ask session with only the selected prior text."""
        from viva import speak

        # Module lookup lets tests replace the same configuration used here.
        spec = speak.speak_spec()
        if spec is None:
            return None
        return _session_for(self._vault, spec,
                            speak.compiler_factory(spec),
                            speak.resource_policy_from_env(),
                            _prior_context(self._vault.ledger.projection(),
                                           context_mode, current_turn_id))


def _session_for(vault, spec, factory, resource_policy, prior_turns=()):
    """Build a session over the opened vault's current projection registry."""
    from viva.env import locale_from_env
    from viva.speak import Session
    from viva.tools import default_registry

    locale = locale_from_env()
    from viva.instrument_runtime import vault_revision_supplier
    from viva.sample.activation import reference_day
    return Session(default_registry(vault.ledger.projection(), locale,
                   today=reference_day(vault),
                   instrument_scope=vault_revision_supplier(vault)), factory,
                   ledger=vault.ledger, model=getattr(spec, "model", ""),
                   resource_policy=resource_policy, locale=locale,
                   reference_today=lambda:reference_day(vault),
                   prior_turns=prior_turns,
                   registry_factory=lambda:default_registry(vault.ledger.projection(),locale,
                       today=reference_day(vault),
                       instrument_scope=vault_revision_supplier(vault)))


def _prior_context(projection, context_mode: str | None = None,
                   current_turn_id: str = "") -> list[tuple[str, str]]:
    """Past visible ask turns as text context, never as current evidence."""
    if context_mode == "new_question":
        return []
    rows = projection.conversation_turns()
    boundary = 0
    if context_mode == "follow_up":
        for index, row in enumerate(rows):
            if row.get("kind") == "ask" and row.get("context_mode") == "new_question":
                boundary = index
    out = []
    for row in rows[boundary:]:
        if row.get("kind") != "ask":
            continue
        if row.get("turn_id") == current_turn_id:
            continue
        if context_mode is not None and row.get("context_mode") not in (
                "new_question", "follow_up"):
            continue
        if row.get("outcome") not in ("completed", "refused"):
            continue
        answer = row.get("answer") or {}
        if "draft_state" in answer:
            continue
        said = str(answer.get("text") or answer.get("refusal")
                   or row.get("message") or "")
        if said:
            out.append((str(row.get("prompt") or ""), said))
    return out


def _question_stake(question) -> dict[str, Any]:
    """The deterministic question state a persisted proposal depends on."""
    stake = {
        "id": question.id, "kind": question.kind,
        "amount": str(question.amount), "currency": question.currency,
        "count": question.count, "scope": question.scope,
        "slots": [slot.to_dict() for slot in question.slots],
        "refs": dict(question.refs),
    }
        # Compare the JSON-normalized form preserved by the event log.
    return json.loads(json.dumps(stake, sort_keys=True))


def _outcome_of(result: Mapping[str, Any]) -> ActionOutcome:
    from viva.persona import moment

    if "ok" not in result:
        raise UnreadableOutcome(moment("outcome_unstated"))
    message = str(result.get("message") or "")
    if not result["ok"]:
        why = str(result.get("why") or "")
        if not why:
            raise UnreadableOutcome(moment("outcome_unexplained"))
        return ActionOutcome("refused", message or moment("reply_ask_again"),
                             reason=why)
    if "proposal" in result:
        proposal = result.get("proposal")
        state = proposal if isinstance(proposal, dict) else None
        return ActionOutcome("proposal", message or moment("outcome_held"),
                             state=state)
    if result.get("disposition") == "set_aside":
        return ActionOutcome("set_aside", message or moment(
            "not_now_ack", name_part=""))
    if result.get("recorded") is False:
        return ActionOutcome("waiting", message or moment(
            "reply_document_awaited"))
    return ActionOutcome("completed", message or moment("reply_recorded"))


outcome_of = _outcome_of


def _ask_request(payload: Mapping[str, Any]) -> tuple[str, bool, bool, str | None]:
    """Validate a question and whether its answer will be mirrored in text."""
    from viva.reply import MAX_REPLY_TOKENS

    from viva.ledger.events import CONVERSATION_CONTEXT_MODES
    allowed = {"question", "mirrored", "plan_request", "context_mode",
               "movement_ids", "undo_correction_id", "continuation_recovery"}
    unexpected = set(payload) - allowed
    if unexpected:
        raise BridgeRequestError(
            "viva.conversation.ask does not accept fields: "
            + ", ".join(sorted(unexpected)))
    question = payload.get("question")
    if not isinstance(question, str) or not question.strip():
        raise BridgeRequestError("question must be a non-empty string")
    if len(question) > MAX_REPLY_TOKENS * 8:
        raise BridgeRequestError("question is longer than a question may be")
    mirrored = payload.get("mirrored", True)
    if not isinstance(mirrored, bool):
        raise BridgeRequestError("mirrored must be true or false")
    plan_request = payload.get("plan_request", False)
    if not isinstance(plan_request, bool):
        raise BridgeRequestError("plan_request must be true or false")
    context_mode = payload.get("context_mode")
    if "context_mode" in payload and context_mode not in CONVERSATION_CONTEXT_MODES:
        raise BridgeRequestError("unknown conversation context mode")
    if "continuation_recovery" in payload:
        from viva.allocation_continuation import RecoveryAnchor
        try:
            if context_mode != "follow_up":
                raise ValueError("recovery is only supported for an explicit follow-up")
            RecoveryAnchor.from_dict(payload["continuation_recovery"])
        except (ValueError, TypeError) as error:
            raise BridgeRequestError(str(error)) from None
    return question, mirrored, plan_request, context_mode


def _accounting_request(payload: Mapping[str, Any]) -> tuple[list[str], str]:
    """Explicit local selection and undo references are separate from model text."""
    selection = payload.get("movement_ids", [])
    undo_id = payload.get("undo_correction_id", "")
    if not isinstance(selection, list) or len(selection) > 100 or any(
            not isinstance(key, str) or not key.strip() or len(key) > 1024
            for key in selection):
        raise BridgeRequestError("movement_ids must be a bounded list of transaction identities")
    if not isinstance(undo_id, str) or len(undo_id) > 128:
        raise BridgeRequestError("undo_correction_id must be a correction identity")
    if (selection or undo_id) and payload.get("plan_request"):
        raise BridgeRequestError("an accounting correction cannot draft a plan")
    if selection and undo_id:
        raise BridgeRequestError("select transactions or undo a correction, not both")
    return list(dict.fromkeys(selection)), undo_id


def _answer_request(payload: Mapping[str, Any]) -> tuple[str, str]:
    from viva.reply import MAX_REPLY_TOKENS
    allowed = {"question_id", "said"}
    _fenced(payload, allowed, "viva.conversation.answer")
    question_id = _nonempty(payload, "question_id")
    said = _nonempty(payload, "said")
    if len(said) > MAX_REPLY_TOKENS * 8:
        raise BridgeRequestError("said is longer than a reply may be")
    return question_id, said


def _decline_request(payload: Mapping[str, Any]) -> tuple[str, str]:
    from viva.ledger.events import DECLINE_REASONS
    allowed = {"question_id", "reason"}
    _fenced(payload, allowed, "viva.conversation.decline")
    question_id = _nonempty(payload, "question_id")
    reason = payload.get("reason", DECLINE_REASONS[0])
    if reason not in DECLINE_REASONS:
        raise BridgeRequestError(
            "reason must be one of: " + ", ".join(sorted(DECLINE_REASONS)))
    return question_id, str(reason)


def _confirm_request(payload: Mapping[str, Any]) -> tuple[str, str, str]:
    from viva.reply import MAX_REPLY_TOKENS
    allowed = {"proposal_id", "said", "asked"}
    _fenced(payload, allowed,
            "viva.conversation.confirm")
    proposal_id = _nonempty(payload, "proposal_id")
    said = _nonempty(payload, "said")
    asked = payload.get("asked", "")
    if not isinstance(asked, str):
        raise BridgeRequestError("asked must be a string")
    if len(said) > MAX_REPLY_TOKENS * 8 or len(asked) > MAX_REPLY_TOKENS * 8:
        raise BridgeRequestError("confirmation text is too long")
    return proposal_id, said, asked


def _fenced(payload: Mapping[str, Any], allowed: set[str], operation: str) -> None:
    unexpected = set(payload) - allowed
    if unexpected:
        raise BridgeRequestError(
            f"{operation} does not accept fields: {', '.join(sorted(unexpected))}")


def _nonempty(payload: Mapping[str, Any], name: str) -> str:
    value = payload.get(name)
    if not isinstance(value, str) or not value.strip():
        raise BridgeRequestError(f"{name} must be a non-empty string")
    return value.strip()


def _today() -> str:
    return calendar_today()
