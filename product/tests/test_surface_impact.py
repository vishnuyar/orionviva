"""The surface-impact gate reads the commit a pull request actually pushed.

A pull_request checkout is GitHub's merge commit. Its message does not carry
the note that is on the branch. The gate has to read that head commit, or the
pull request body, and a branch push keeps reading the tip.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]


def _load():
    path = ROOT / "scripts" / "check_surface_impact.py"
    spec = importlib.util.spec_from_file_location("check_surface_impact", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gate = _load()


def _git(repo: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", *args], cwd=repo, check=True, text=True, capture_output=True)
    return result.stdout.strip()


def _repo(tmp_path: Path) -> Path:
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-b", "main")
    _git(repo, "config", "user.email", "gate@example.com")
    _git(repo, "config", "user.name", "Gate Test")
    ledger = repo / "product" / "viva" / "ledger"
    ledger.mkdir(parents=True)
    (ledger / "note.py").write_text("x = 1\n")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "base")
    return repo


def _feature(repo: Path, message: str) -> str:
    _git(repo, "checkout", "-b", "feature")
    note = repo / "product" / "viva" / "ledger" / "note.py"
    note.write_text("x = 2\n")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", message)
    head = _git(repo, "rev-parse", "HEAD")
    _git(repo, "checkout", "main")
    _git(repo, "merge", "--no-ff", "-m", "Merge feature into main", "feature")
    return head


def test_a_merge_commit_alone_does_not_see_the_branch_note(tmp_path, monkeypatch):
    repo = _repo(tmp_path)
    _feature(repo, "change the ledger\n\nsurface impact: unchanged\n")
    monkeypatch.delenv("GITHUB_EVENT_PATH", raising=False)

    with pytest.raises(SystemExit):
        gate.check_impact(repo)


def test_a_pull_request_uses_its_head_commit(tmp_path, monkeypatch):
    repo = _repo(tmp_path)
    head = _feature(repo, "change the ledger\n\nsurface impact: unchanged\n")
    event = tmp_path / "event.json"
    event.write_text(json.dumps({
        "pull_request": {"commits": 1, "head": {"sha": head}, "body": ""}}))
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))

    gate.check_impact(repo)


def test_a_pull_request_body_can_carry_the_note(tmp_path, monkeypatch):
    repo = _repo(tmp_path)
    head = _feature(repo, "change the ledger")
    event = tmp_path / "event.json"
    event.write_text(json.dumps({
        "pull_request": {
            "commits": 1, "head": {"sha": head},
            "body": "surface impact: unchanged\n"}}))
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))

    gate.check_impact(repo)


def test_a_branch_push_still_reads_the_tip(tmp_path, monkeypatch):
    repo = _repo(tmp_path)
    monkeypatch.delenv("GITHUB_EVENT_PATH", raising=False)
    _git(repo, "checkout", "-b", "feature")
    note = repo / "product" / "viva" / "ledger" / "note.py"
    note.write_text("x = 2\n")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "change the ledger\n\nsurface impact: unchanged\n")

    gate.check_impact(repo)
