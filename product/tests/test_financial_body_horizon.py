"""Horizon Financial Body viewpoints: graph reads, provenance, no fabrication."""
from __future__ import annotations

from viva.desktop_bridge.conversation_actions import ConversationActions
from viva.financial_body_questions import (answer_financial_body_question,
                                           match_financial_body_question)
from viva.ledger.financial_body import build_graph
from viva.sample.body_vault import (PASSPHRASE as BODY_PASSPHRASE, READ_ON,
                                    declaration, fill_body_vault)
from viva.sample.instances import PASSPHRASE
from viva.sample.starter import ingest, load_pack
from viva.vault import Vault


QUESTIONS = {
    "absence": "What is missing or stale?",
    "equity": "What is my real equity in the home?",
    "nested": "What liabilities are nested inside assets?",
    "membrane": "What sits in joint or trust accounts?",
    "individual": "What is exposed individually?",
    "paycheck": "What breaks if my paycheck stops?",
    "checking": "What depends on Checking?",
    "strain": "Where is there strain or high utilization?",
}


def _body(tmp_path):
    vault = Vault.open(tmp_path / "body", BODY_PASSPHRASE)
    fill_body_vault(vault.ledger)
    vault._financial_body_declaration = declaration()
    vault._sample_reference_day = READ_ON
    return vault


def _starter(tmp_path):
    vault = Vault.open(tmp_path / "starter", PASSPHRASE)
    ingest(vault, load_pack())
    vault._sample_reference_day = READ_ON
    return vault


def _ask(vault, question):
    return ConversationActions(vault).ask({"question": question})


def test_absence_cites_stale_savings_and_inferred_cover_without_a_figure(tmp_path):
    vault = _body(tmp_path)
    try:
        asked = _ask(vault, QUESTIONS["absence"])
        text = asked["state"]["text"]
        assert asked["kind"] == "completed"
        assert "Fieldstone Savings" in text
        assert "2021-05-31" in text
        assert "USD 132,750.00" in text
        assert "savings-2021-05.pdf" in text
        assert "Hearth Cover" in text
        assert "checking-2021-06.pdf" in text
        assert "no figure is stated" in text
        assert "USD 0" not in text
        figures = asked["state"]["figures"]
        assert all(figure.get("value") not in ("0", "0.00") for figure in figures)
        assert any(figure.get("what") == "Fieldstone Savings" for figure in figures)
        assert not any("Cover" in str(figure.get("what")) for figure in figures)
    finally:
        vault.close()


def test_home_equity_reports_gross_nested_mortgage_and_net_once(tmp_path):
    vault = _body(tmp_path)
    try:
        asked = _ask(vault, QUESTIONS["equity"])
        text = asked["state"]["text"]
        assert asked["kind"] == "completed"
        assert "USD 720,000.00" in text
        assert "USD 618,000.00" in text
        assert "USD 102,000.00" in text
        assert "appraisal-2021-06.pdf" in text
        assert "mortgage-2021-06.pdf" in text
        assert asked["state"]["outcome_tag"] == "financial_body_equity"
        assert asked["state"]["figures"][0]["what"] == "Primary residence equity"
        assert "counted once" in text
        nested = _ask(vault, QUESTIONS["nested"])
        assert "USD 102,000.00" in nested["state"]["text"]
        graph = build_graph(vault.ledger.projection(), READ_ON, declaration())
        home = next(node for node in graph["nodes"]
                    if node["name"] == "Primary residence")
        assert home["rollup"]["net_equity"] == "102000.00"
    finally:
        vault.close()


def test_membrane_answers_keep_joint_trust_and_individual_apart(tmp_path):
    vault = _body(tmp_path)
    try:
        joint = _ask(vault, QUESTIONS["membrane"])["state"]["text"]
        assert "Morgan household" in joint
        assert "Riley Morgan" in joint
        assert "USD 12,400.00" in joint
        assert "joint-2021-06.pdf" in joint
        assert "Morgan family trust" in joint
        assert "USD 50,000.00" in joint
        assert "trust-2021-06.pdf" in joint
        assert "Harborline Checking" not in joint
        individual = _ask(vault, QUESTIONS["individual"])["state"]["text"]
        assert "Alex Morgan" in individual
        assert "Harborline Checking" in individual
        assert "USD 118,875.88" in individual
        assert "Household joint checking" not in individual
        assert "Trust reserve" not in individual
        assert "no statement figure" in individual
    finally:
        vault.close()


def test_dependency_traces_paycheck_and_checking_without_inventing_cover(tmp_path):
    vault = _body(tmp_path)
    try:
        paycheck = _ask(vault, QUESTIONS["paycheck"])["state"]["text"]
        assert "Harborline Checking" in paycheck
        assert "USD 12,450.00" in paycheck
        assert "pay-stub-stub-2021-06.pdf" in paycheck
        assert "Lumenfield 401(k)" in paycheck
        assert "Northline HSA" in paycheck
        assert "Stonepath mortgage" in paycheck
        assert "Hearth Cover" in paycheck
        assert "no figure is stated" in paycheck
        checking = _ask(vault, QUESTIONS["checking"])["state"]["text"]
        assert "Stonepath mortgage" in checking
        assert "USD 3,488.12" in checking
        assert "checking-2021-06.pdf" in checking
        assert "Primary residence" in checking
        assert "USD 0" not in checking
    finally:
        vault.close()


def test_strain_explains_card_loan_hsa_and_thin_home_equity(tmp_path):
    vault = _body(tmp_path)
    try:
        text = _ask(vault, QUESTIONS["strain"])["state"]["text"]
        assert "Harborline Card" in text
        assert "18.99" in text
        assert "card-2021-06.pdf" in text
        assert "Ridgeline personal loan" in text
        assert "11.90" in text
        assert "personal-loan-2021-06.pdf" in text
        assert "Northline HSA" in text
        assert "0.43" in text
        assert "hsa-2021-06.pdf" in text
        assert "Primary residence" in text
        assert "USD 102,000.00" in text
        assert "USD 720,000.00" in text
        assert "appraisal-2021-06.pdf" in text
    finally:
        vault.close()


def test_starter_sample_core_questions_stay_intact_and_body_reads_still_work(tmp_path):
    vault = _starter(tmp_path)
    try:
        net = _ask(vault, "What does my net worth include?")
        assert net["kind"] == "completed"
        assert net["state"]["figures"]
        named = _ask(vault, "What is my Harborline Checking balance?")
        assert named["kind"] == "completed"
        assert "USD 115,501.70" in named["state"]["text"]
        missing = _ask(vault, QUESTIONS["absence"])
        text = missing["state"]["text"]
        assert missing["kind"] == "completed"
        assert "Fieldstone Savings" in text
        assert "2021-05-31" in text
        assert "USD 132,750.00" in text
        assert "no figure is stated" in text
        assert "USD 0.00" not in text
        refused = _ask(vault, "what do I have?")
        assert refused["kind"] == "refused"
        assert refused["reason"] == "no_model_named"
    finally:
        vault.close()


def test_body_questions_do_not_match_unrelated_core_forms(tmp_path):
    vault = _body(tmp_path)
    try:
        graph = build_graph(vault.ledger.projection(), READ_ON, declaration())
        assert match_financial_body_question(
            "What does my net worth include?", graph) is None
        assert match_financial_body_question(
            QUESTIONS["absence"], graph)["viewpoint"] == "absence"
        turn = answer_financial_body_question(vault, QUESTIONS["equity"])
        assert turn.result.answered
        assert "USD 102,000.00" in turn.result.text
    finally:
        vault.close()


def test_missing_cover_never_receives_a_fabricated_balance(tmp_path):
    vault = _body(tmp_path)
    try:
        graph = build_graph(vault.ledger.projection(), READ_ON, declaration())
        cover = next(node for node in graph["nodes"]
                     if node["id"] == "protection:hearth-cover")
        assert cover["figure"] is None
        text = _ask(vault, QUESTIONS["absence"])["state"]["text"]
        assert "Hearth Cover" in text
        assert "USD 86.00" not in text
        figures = _ask(vault, QUESTIONS["absence"])["state"]["figures"]
        assert all("hearth" not in str(figure.get("id", "")).lower()
                   for figure in figures)
    finally:
        vault.close()
