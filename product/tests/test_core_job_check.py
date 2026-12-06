"""The core-job check's arithmetic, grader, skip, and call cap.

The live model run is not part of this suite. These tests use the hand-written
truth file and a recorded answer shape.
"""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"


def _load(name: str, filename: str):
    path = SCRIPTS / filename
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


grade = _load("core_job_grade", "core_job_grade.py")
statements = _load("core_job_statements", "core_job_statements.py")
check = _load("core_job_check", "core_job_check.py")


def _truth():
    return grade.load_truth(SCRIPTS / "core_job_truth.json")


def _figure(value, quantity, dated, filename, last4, currency="USD"):
    return {
        "value": value, "quantity": quantity, "currency": currency,
        "dated": dated, "what": f"account {last4}",
        "evidence_links": [{"label": filename, "relation": "attests"}] if filename else [],
    }


def test_truth_file_reconciles_by_hand_arithmetic():
    truth = _truth()
    assert grade.arithmetic_problems(truth) == []
    checking, savings, card = (Decimal(item["closing"]) for item in truth["accounts"])
    assert checking + savings - card == Decimal(truth["net_worth"]["amount"])
    assert truth["net_worth"]["amount"] == "3830.00"


def test_grader_accepts_a_recorded_answer_and_rejects_a_transfer_added_back():
    truth = _truth()
    figures = [
        _figure("3830.00", "net_worth", "2026-12-01", "", ""),
        _figure("2850.00", "balance", "2026-02-28",
                "northbank-checking-2026-02.pdf", "4417"),
        _figure("1405.00", "balance", "2026-02-28",
                "northbank-savings-2026-02.pdf", "8802"),
        _figure("425.00", "owed", "2026-02-28",
                "meridian-card-2026-02.pdf", "2291"),
    ]
    # The net figure cites every statement, the way the ledger's proves field does.
    figures[0]["evidence_links"] = [
        {"label": name} for name in truth["net_worth"]["sources"]]
    passed = grade.grade(truth, figures)
    assert passed["passed"], grade.format_report(passed)

    doubled = [dict(figures[0], value="4230.00")] + figures[1:]
    failed = grade.grade(truth, doubled)
    assert not failed["passed"]
    net = failed["rows"][0]
    assert net["expected"] == "3830.00"
    assert net["actual"] == "4230.00"
    report = grade.format_report(failed)
    assert "expected 3830.00, actual 4230.00" in report


def test_statements_render_the_truth_file_closings(tmp_path):
    truth = _truth()
    paths = statements.write_statements(truth, tmp_path)
    assert [path.name for path in paths] == [item["filename"] for item in truth["accounts"]]
    from pypdf import PdfReader

    for account, path in zip(truth["accounts"], paths):
        text = "\n".join(page.extract_text() or "" for page in PdfReader(path).pages)
        assert f"{Decimal(account['closing']):,.2f}" in text
        assert "02/01/2026" in text and "02/28/2026" in text
        assert account["last4"] in text
        assert "synthetic test document" in text
        assert len(PdfReader(path).pages) == 1
    checking = "\n".join(page.extract_text() or "" for page in PdfReader(paths[0]).pages)
    savings = "\n".join(page.extract_text() or "" for page in PdfReader(paths[1]).pages)
    card = "\n".join(page.extract_text() or "" for page in PdfReader(paths[2]).pages)
    assert "XFER-8802" in checking and "XFER-8802" in savings
    assert "PMT-2291" in checking and "PMT-2291" in card


def test_missing_key_is_a_skip_and_not_a_pass(tmp_path):
    env = {key: value for key, value in os.environ.items()
           if key not in {"OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY",
                          "VIVA_MODEL", "VIVA_MODEL_ADAPTER", "VIVA_MODEL_KEY_ENV",
                          "VIVA_MODEL_BASE_URL", "VIVA_SPEAK_MODEL", "VIVA_SPEAK_KEY_ENV"}}
    empty = tmp_path / "empty.env"
    empty.write_text("\n")
    env["VIVA_ENV_FILE"] = str(empty)
    env["HOME"] = str(tmp_path)
    completed = subprocess.run(
        [sys.executable, str(SCRIPTS / "core_job_check.py")],
        cwd=ROOT, env=env, text=True, capture_output=True, check=False)
    assert completed.returncode == 2
    assert "skipped: no key" in completed.stdout
    assert "PASSED" not in completed.stdout


def test_the_check_answers_through_the_text_protocol(monkeypatch):
    monkeypatch.delenv("VIVA_SPEAK_PROTOCOL", raising=False)
    monkeypatch.setenv("VIVA_MODEL_ADAPTER", "openai-compatible")
    monkeypatch.setenv("VIVA_MODEL", "google/gemini-2.5-flash-lite")
    monkeypatch.setenv("VIVA_MODEL_BASE_URL", "https://openrouter.ai/api/v1")
    monkeypatch.setenv("VIVA_MODEL_KEY_ENV", "OPENROUTER_API_KEY")
    monkeypatch.setenv("OPENROUTER_API_KEY", "not-a-real-key")
    monkeypatch.setenv("VIVA_WITNESS", "1")
    mode, factory = check._prepare_answering()
    assert mode == "witness" and factory is not None
    assert os.environ["VIVA_SPEAK_PROTOCOL"] == "text"


def test_call_budget_refuses_before_the_request_is_sent():
    import httpx

    original = httpx.Client.request
    sent = {"n": 0}

    def fake(self, *args, **kwargs):
        sent["n"] += 1
        return "ok"

    httpx.Client.request = fake
    try:
        check._install_call_budget(1)
        client = httpx.Client()
        assert client.request("POST", "https://example.invalid") == "ok"
        with pytest.raises(check.CallBudgetExceeded) as raised:
            client.request("POST", "https://example.invalid")
        assert raised.value.used == 2 and raised.value.limit == 1
        assert sent["n"] == 1
    finally:
        httpx.Client.request = original
