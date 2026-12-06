#!/usr/bin/env python3
"""Statements in, a real model, net worth out.

Uploads three synthetic statements through the desktop document action, asks
the product's question path what the net worth and account balances are, and
grades the spoken figures against scripts/core_job_truth.json. The truth file
is hand arithmetic. No model judges the result.

The model is whatever ``VIVA_MODEL_*`` (and ``VIVA_SPEAK_*``, which falls back
to it) already names, loaded by the product's own ``load_dotenv``. When none
is named, the check uses OpenRouter ``google/gemini-2.5-flash-lite``, the
cheapest vision model on the openai-compatible adapter the product defaults
to. The key is read from the variable ``VIVA_MODEL_KEY_ENV`` names, which is
``OPENROUTER_API_KEY`` in that default. A missing key prints ``skipped: no key``
and exits 2. That is not a pass.

This build ships no admission profile, so a desktop ask refuses until
``VIVA_ADMISSION_PROFILE`` points at one. Without that file the check answers
through the same session, renderer, and tools, with the witness compiler
purpose — the product's opt-in for a configured model that has not been
through the 123-case qualification. Set the profile and the check calls
``ConversationActions.ask`` instead.

The upload path can classify, extract, enrich, and interpret each statement,
then ask two questions. The hard cap is 16 HTTP calls. The 17th is refused
before it is sent.

Exit 0 when every figure and source filename matches. Exit 1 on any other
failure. Exit 2 when the key is absent.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = Path(__file__).resolve().parent
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from core_job_grade import format_report, grade, load_truth


def _prepare_path() -> None:
    for entry in (ROOT, ROOT / "product", ROOT / "core", ROOT / "merchant", ROOT / "bench"):
        text = str(entry)
        if text not in sys.path:
            sys.path.insert(0, text)

TRUTH_PATH = SCRIPTS / "core_job_truth.json"
# Three statements can each classify, extract, enrich, and interpret (12),
# and two questions follow. One retry still fits. The next call does not leave.
MAX_MODEL_CALLS = 16
DEFAULTS = {
    "VIVA_MODEL_ADAPTER": "openai-compatible",
    "VIVA_MODEL": "google/gemini-2.5-flash-lite",
    "VIVA_MODEL_BASE_URL": "https://openrouter.ai/api/v1",
    "VIVA_MODEL_KEY_ENV": "OPENROUTER_API_KEY",
}


class CallBudgetExceeded(BaseException):
    """Raised before another provider request. Not an Exception, so ingest
    cannot record it as a parked read and continue spending."""

    def __init__(self, used: int, limit: int):
        super().__init__(
            f"model call budget exceeded ({used} > {limit}); "
            "stopped before another request")
        self.used = used
        self.limit = limit


def main(argv=None) -> int:
    del argv
    sys.stdout.reconfigure(line_buffering=True)
    _prepare_path()
    _load_configuration()
    if not os.environ.get("VIVA_MODEL_ADAPTER") and not os.environ.get("VIVA_MODEL"):
        os.environ.update(DEFAULTS)
    os.environ.setdefault("VIVA_LOCALE", "en-US")
    os.environ.setdefault("VIVA_CURRENCY", "USD")
    key_var = os.environ.get("VIVA_MODEL_KEY_ENV", "OPENROUTER_API_KEY")
    if not os.environ.get(key_var, "").strip():
        print("skipped: no key")
        print(f"{key_var} is not set. This check does not pass without it.")
        return 2
    try:
        return _run(key_var)
    except CallBudgetExceeded as error:
        print(error)
        return 1
    except Exception as error:
        print(f"failed: {type(error).__name__}: {_clip(error)}")
        return 1


def _load_configuration() -> None:
    from viva.env import load_dotenv

    load_dotenv()


def _run(key_var: str) -> int:
    calls = _install_call_budget(MAX_MODEL_CALLS)
    truth = load_truth(TRUTH_PATH)
    print(f"model    {os.environ.get('VIVA_MODEL')} via {os.environ.get('VIVA_MODEL_ADAPTER')}")
    print(f"key var  {key_var}")
    print(f"cap      {MAX_MODEL_CALLS} model calls")
    mode, factory = _prepare_answering()
    from core_job_statements import write_statements

    with tempfile.TemporaryDirectory(prefix="viva-core-job-") as tmp:
        work = Path(tmp)
        pdfs = write_statements(truth, work / "pdfs")
        figures, notes = _ask(work / "vault", pdfs, truth["questions"], mode, factory)
    print(f"calls    {calls['n']}")
    for note in notes:
        print(note)
    result = grade(truth, figures)
    print()
    print(format_report(result))
    return 0 if result["passed"] else 1


def _install_call_budget(limit: int) -> dict:
    import httpx

    state = {"n": 0}
    original = httpx.Client.request

    def request(self, *args, **kwargs):
        state["n"] += 1
        if state["n"] > limit:
            raise CallBudgetExceeded(state["n"], limit)
        return original(self, *args, **kwargs)

    httpx.Client.request = request
    return state


def _prepare_answering():
    """Build the question compiler before any document is read.

    A profile or witness setup that cannot be constructed must fail before
    the first paid ingest call."""
    from viva.env import locale_from_env
    from viva.speak import compiler_factory, speak_spec

    spec = speak_spec()
    if spec is None:
        raise RuntimeError("no speak model after configuration")
    # The default witness compiler speaks with native tool calling. This
    # model's OpenAI-compatible route rejects that request, so the check uses
    # the product's text protocol: the same compiler, answering in JSON.
    os.environ.setdefault("VIVA_SPEAK_PROTOCOL", "text")
    if os.environ.get("VIVA_ADMISSION_PROFILE", "").strip():
        compiler_factory(spec, locale=locale_from_env())
        return "profile", None
    os.environ["VIVA_WITNESS"] = "1"
    factory = compiler_factory(spec, purpose="witness", locale=locale_from_env())
    return "witness", factory


def _ask(vault_dir: Path, pdfs: list[Path], questions: list[str], mode: str, factory):
    import secrets

    from viva.desktop_bridge.conversation_actions import (
        ConversationActions, _session_for)
    from viva.desktop_bridge.document_actions import DocumentActions
    from viva.speak import _shown, resource_policy_from_env, speak_spec
    from viva.surface.conversation import conversation
    from viva.vault import Vault

    os.environ["VIVA_VAULT_DIR"] = str(vault_dir)
    os.environ["VIVA_PASSPHRASE"] = secrets.token_urlsafe(24)
    vault = Vault.open(vault_dir, os.environ["VIVA_PASSPHRASE"])
    documents = DocumentActions(vault)
    notes = []
    posted = True
    for path in pdfs:
        outcome = documents.upload({"path": str(path)})
        state = outcome.get("state") or {}
        action = state.get("ingest_action") or outcome.get("kind")
        notes.append(f"ingest   {path.name}  {action}")
        if action != "posted":
            posted = False
            reason = _latest_parse_error(vault)
            if reason:
                notes.append(f"reason   {_clip(reason)}")
            break
    if not posted:
        notes.append("figures not graded from a question: a statement was not posted")
        return [], notes

    spec = speak_spec()
    if mode == "profile":
        notes.append("answer   desktop ask (admission profile)")
        actions = ConversationActions(vault)
        figures = []
        for question in questions:
            outcome = actions.ask({
                "question": question, "context_mode": "new_question"})
            state = outcome.get("state") or {}
            notes.append(f"asked    {question}")
            notes.append(f"said     {_clip(state.get('text') or state.get('refusal') or outcome.get('message'))}")
            figures.extend(state.get("figures") or [])
        return figures, notes

    notes.append("answer   witness compiler (no admission profile is published)")
    import hashlib

    from viva.instrument_conversation import InstrumentConversationContext
    from viva.instrument_runtime import vault_revision_supplier

    figures = []
    identity = hashlib.sha256(str(vault_dir).encode()).hexdigest()
    for question in questions:
        session = _session_for(
            vault, spec, factory, resource_policy_from_env())
        session.instrument_context = InstrumentConversationContext(
            identity, vault_revision_supplier(vault))
        turn = session.ask(question)
        said = conversation(
            turn, _shown(turn.result), True,
            projection=vault.ledger.projection(),
            turn_id=secrets.token_urlsafe(9))
        notes.append(f"asked    {question}")
        notes.append(f"said     {_clip(said.get('text') or said.get('refusal'))}")
        for exchange in getattr(turn, "exchanges", ()) or ():
            detail = getattr(exchange, "parse_error", "") or ""
            if detail:
                notes.append(f"detail   {_clip(detail)}")
        figures.extend(said.get("figures") or [])
    return figures, notes


def _latest_parse_error(vault) -> str:
    """The last read error recorded for this upload, when the ledger has one."""
    error = ""
    for event in vault.ledger.events():
        if event.event_type != "ReadRecorded":
            continue
        parse_error = event.body.get("parse_error")
        if parse_error:
            phase = event.body.get("phase") or "read"
            error = f"{phase}: {parse_error}"
    return error


def _clip(text) -> str:
    words = " ".join(str(text or "").split())
    return words[:400]


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except CallBudgetExceeded as error:
        print(error)
        raise SystemExit(1)
