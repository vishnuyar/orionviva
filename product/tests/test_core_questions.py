"""Model-free core questions, BYOM runtime compile, and settings apply.

Every name and financial value is synthetic.
"""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest

from viva.desktop_bridge.conversation_actions import ConversationActions
from viva.desktop_bridge.settings_actions import SettingsActions
from viva.ingest import ReadResult, StatementFacts, TxnFact, capture_and_ingest
from viva.persona import moment
from viva.sample.instances import PASSPHRASE
from viva.sample.starter import ingest, load_pack
from viva.vault import Vault
from viva import configuration, speak
from vivacore.models import ModelSpec


def _uploaded(tmp_path) -> Vault:
    vault = Vault.open(tmp_path / "vault", "pw")
    facts = StatementFacts(
        doc_id="", doc_type="checking_statement", doc_type_confidence=0.98,
        account_ref="Everyday Account", currency="USD",
        opening_amount=Decimal("10000.00"), opening_date="2026-03-01",
        closing_amount=Decimal("9880.00"), closing_date="2026-03-31",
        transactions=[TxnFact("2026-03-05", "QUILLFEATHER BAKERY",
                              Decimal("-120.00"))],
        account_number="000000001122", institution="Northaven Mutual")

    def read(_data, doc_id):
        facts.doc_id = doc_id
        return ReadResult(facts.doc_type, 0.98, facts)

    capture_and_ingest(vault.raw, vault.ledger, b"one-statement", read,
                       captured_at="2026-05-01")
    vault.synchronize_read_store()
    return vault


def _sample(tmp_path) -> Vault:
    vault = Vault.open(tmp_path / "sample", PASSPHRASE)
    ingest(vault, load_pack())
    vault.synchronize_read_store()
    return vault


@pytest.fixture
def no_model(monkeypatch, tmp_path):
    monkeypatch.setattr(configuration, "SETTINGS_FILE", tmp_path / "settings.json")
    monkeypatch.setattr(configuration, "SECRETS_FILE", tmp_path / ".env")
    monkeypatch.setattr(configuration, "CONFIG_HOME", tmp_path)
    monkeypatch.setattr(configuration, "_EXPLICIT_ENVIRONMENT", set())
    for name in (configuration.ADAPTER_VAR, configuration.MODEL_VAR,
                 configuration.BASE_URL_VAR, configuration.KEY_ENV_VAR,
                 configuration.KEY_NAME, "VIVA_SPEAK_MODEL", "VIVA_MODEL",
                 "VIVA_ADMISSION_PROFILE"):
        monkeypatch.delenv(name, raising=False)


def test_core_questions_answer_without_a_model_on_an_uploaded_vault(
        tmp_path, no_model):
    vault = _uploaded(tmp_path)
    asked = ConversationActions(vault).ask(
        {"question": "What does my net worth include?"})

    assert asked["kind"] == "completed"
    assert asked["state"]["answered"] is True
    assert asked["state"]["figures"]
    assert asked["state"]["figures"][0]["record_ids"]
    assert asked["state"]["grade"]

    balances = ConversationActions(vault).ask(
        {"question": "What are my account balances?"})
    assert balances["kind"] == "completed"
    assert any(figure.get("quantity") == "balance"
               for figure in balances["state"]["figures"])

    spent = ConversationActions(vault).ask({"question": "How much have I spent?"})
    assert spent["kind"] == "completed"
    assert spent["state"]["figures"]

    stale = ConversationActions(vault).ask(
        {"question": "What is my stalest balance?"})
    assert stale["kind"] == "completed"
    assert stale["state"]["figures"]


def test_core_questions_answer_without_a_model_on_the_sample_vault(
        tmp_path, no_model):
    vault = _sample(tmp_path)
    try:
        asked = ConversationActions(vault).ask(
            {"question": "What does my net worth include?"})
        assert asked["kind"] == "completed"
        assert asked["state"]["answered"] is True
        assert asked["state"]["figures"]
        named = ConversationActions(vault).ask(
            {"question": "What is my Harborline Checking balance?"})
        assert named["kind"] == "completed"
        assert named["state"]["figures"]
    finally:
        vault.close()


def test_an_open_ended_question_without_a_model_points_to_trust(
        tmp_path, no_model):
    vault = _uploaded(tmp_path)
    asked = ConversationActions(vault).ask({"question": "what do I have?"})

    assert asked["kind"] == "refused"
    assert asked["reason"] == "no_model_named"
    assert asked["message"] == moment("conversation_unconfigured")
    assert "Trust" in asked["message"]


def test_settings_apply_enables_ask_in_the_same_process(
        tmp_path, no_model, monkeypatch):
    vault = _uploaded(tmp_path)
    before = ConversationActions(vault).ask({"question": "what do I have?"})
    assert before["reason"] == "no_model_named"

    settings = SettingsActions()
    proposed = settings.propose({
        "kind": "model", "adapter": "openai-compatible",
        "model": "a-pinned-local", "base_url": "http://127.0.0.1:11434/v1",
        "key_action": "none"})
    confirmed = settings.confirm({
        "kind": "model", "adapter": "openai-compatible",
        "model": "a-pinned-local", "base_url": "http://127.0.0.1:11434/v1",
        "key_action": "none", "digest": proposed["state"]["digest"]})
    assert confirmed["kind"] == "completed"
    spec = speak.speak_spec()
    assert spec is not None
    assert spec.model == "a-pinned-local"
    factory = speak.compiler_factory(spec)
    assert factory.admission_identity["requested_model"] == "a-pinned-local"

    class _Session:
        def ask(self, question: str):
            from viva.session import Turn
            from viva.tools.runner import RunResult
            return Turn(question, RunResult(
                answered=True, text="A configured model answered."))

    monkeypatch.setattr(
        "viva.desktop_bridge.conversation_actions._session_for",
        lambda *args, **kwargs: _Session())
    asked = ConversationActions(vault).ask({"question": "what do I have?"})
    assert asked["kind"] == "completed"
    assert asked["state"]["text"] == "A configured model answered."


def test_runtime_compiler_enforces_program_validation_without_a_profile(
        monkeypatch):
    from viva.answer_program import (AnswerResourcePolicy, CapabilityManifest,
                                     ProgramValidator, admission_registry)

    class Adapter:
        def converse(self, messages, tools):
            raise AssertionError("this test does not call the provider")

    monkeypatch.setattr("vivacore.models.adapter_for", lambda spec: Adapter())
    monkeypatch.delenv("VIVA_ADMISSION_PROFILE", raising=False)
    spec = ModelSpec(name="test", adapter="openai-compatible",
                     model="provider/model", base_url="https://model.invalid")
    from viva.answer_program import DeterministicBinder, ProgramExecutor
    from viva.answer_program.intents import (SemanticFamilyRegistry,
                                             SemanticOutcome, SemanticRequest)

    registry = admission_registry()
    manifest = CapabilityManifest.from_registry(registry)
    policy = AnswerResourcePolicy()
    validator = ProgramValidator(manifest, policy)
    compiler = speak.compiler_factory(spec)(validator, manifest, policy)
    families = SemanticFamilyRegistry(registry.semantic_entities())
    request = SemanticRequest(
        "net_worth", {}, ("net_worth",), families.catalog_digest,
        entity_catalog_digest=families.entity_catalog_digest)
    program = families.lower(SemanticOutcome("request", request=request), manifest)
    checked = validator.validate(program)
    assert checked.ok
    broken = program.to_dict()
    broken["capability_manifest_digest"] = "0" * len(program.capability_manifest_digest)
    from viva.answer_program.schema import AnswerProgram
    refused = validator.validate(AnswerProgram.from_dict(broken))
    assert not refused.ok
    execution = ProgramExecutor(registry, policy).execute(checked.program, "net worth")
    bound = DeterministicBinder(registry).bind(checked.program, execution)
    assert bound.result.answered
    assert compiler._validator is validator
