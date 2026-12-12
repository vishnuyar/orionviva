"""The release tag check must read the tag actions/checkout already stored.

On a tag push, checkout fetches the commit into ``refs/tags/<tag>`` with
``fetch-depth: 1``. An annotated tag on origin is a tag object, not that
commit, and fetching it onto the same ref is rejected as clobbering the tag.
The check fetches the remote tag into a separate ref, peels it to a commit,
and compares that commit with ``HEAD``.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml


ROOT = Path(__file__).parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
TAG = "v0.1.0"

BASH_ONLY = pytest.mark.skipif(
    sys.platform == "win32",
    reason="release tag check uses POSIX bash",
)


def _git(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        ["git", "-C", os.fspath(repo), *args],
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise AssertionError(
            f"git {' '.join(args)} failed:\n{result.stdout}\n{result.stderr}"
        )
    return result


def _init(repo: Path, *args: str) -> None:
    result = subprocess.run(
        ["git", "init", "-q", *args, os.fspath(repo)],
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise AssertionError(result.stderr)


def _rev(repo: Path, revision: str) -> str:
    return _git(repo, "rev-parse", revision).stdout.strip()


def _object_type(repo: Path, revision: str) -> str:
    return _git(repo, "cat-file", "-t", revision).stdout.strip()


def _ref_exists(repo: Path, revision: str) -> bool:
    result = subprocess.run(
        ["git", "-C", os.fspath(repo), "rev-parse", "--verify", "--quiet", revision],
        check=False,
        capture_output=True,
        text=True,
    )
    return result.returncode == 0


def _origin(tmp_path: Path) -> tuple[Path, Path, str, str]:
    """Bare origin with two commits. The first is the release commit."""
    work = tmp_path / "work"
    origin = tmp_path / "origin"
    _init(work, "-b", "main")
    _git(work, "config", "user.email", "release-check@example.com")
    _git(work, "config", "user.name", "Release Check")
    note = work / "note.txt"
    note.write_text("one\n", encoding="utf-8")
    _git(work, "add", "note.txt")
    _git(work, "commit", "-q", "-m", "first snapshot")
    release_commit = _rev(work, "HEAD")
    note.write_text("two\n", encoding="utf-8")
    _git(work, "commit", "-q", "-am", "second snapshot")
    later_commit = _rev(work, "HEAD")
    _init(origin, "--bare")
    _git(work, "remote", "add", "origin", os.fspath(origin))
    _git(work, "push", "-q", "origin", "main")
    return origin, work, release_commit, later_commit


def _push_tag(work: Path, name: str, commit: str, *, annotated: bool) -> None:
    if annotated:
        _git(work, "tag", "-a", name, "-m", name, commit)
    else:
        _git(work, "tag", name, commit)
    _git(work, "push", "-q", "origin", f"refs/tags/{name}")


def _checkout_like_actions(origin: Path, dest: Path, tag: str, commit: str) -> None:
    """Store ``commit`` at ``refs/tags/<tag>``, as actions/checkout does."""
    _init(dest)
    _git(dest, "remote", "add", "origin", os.fspath(origin))
    _git(
        dest,
        "fetch",
        "--no-tags",
        "--depth=1",
        "origin",
        f"+{commit}:refs/tags/{tag}",
    )
    _git(dest, "checkout", "-q", "--detach", f"refs/tags/{tag}")


def _tag_step() -> dict:
    document = yaml.safe_load(
        (WORKFLOWS / "release-desktop.yml").read_text(encoding="utf-8")
    )
    steps = document["jobs"]["prepare"]["steps"]
    return next(
        step for step in steps
        if step.get("name") == "Require the release tag to already point at this commit"
    )


def _run_tag_check(local: Path, tag: str) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"):
        env.pop(key, None)
    # Pin git to the fixture so a failed setup cannot discover the worktree
    # this test file lives in.
    env["GIT_DIR"] = os.fspath(local / ".git")
    env["GIT_WORK_TREE"] = os.fspath(local)
    env["RELEASE_TAG"] = tag
    env["GIT_TERMINAL_PROMPT"] = "0"
    return subprocess.run(
        ["bash", "-e", "-c", _tag_step()["run"]],
        cwd=local,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def test_release_tag_check_fetches_into_a_separate_ref():
    step = _tag_step()
    script = step["run"]
    assert step.get("if") == "steps.meta.outputs.dry_run != 'true'"
    assert "--no-tags" in script
    assert '"+refs/tags/${RELEASE_TAG}:refs/release-check/${RELEASE_TAG}"' in script
    assert 'git rev-parse "refs/release-check/${RELEASE_TAG}^{commit}"' in script
    assert 'git rev-parse HEAD' in script
    assert "refs/tags/${RELEASE_TAG}:refs/tags/${RELEASE_TAG}" not in script
    assert "exit 1" in script


@BASH_ONLY
@pytest.mark.parametrize("annotated", [True, False], ids=["annotated", "lightweight"])
def test_remote_tag_on_this_commit_is_accepted(tmp_path, annotated):
    """Checkout's local tag already names the commit. The remote tag may not.

    An annotated tag is a tag object. A lightweight tag is the commit. Both
    must pass when they peel to HEAD, and neither may replace the local tag.
    """
    origin, work, release_commit, _later = _origin(tmp_path)
    _push_tag(work, TAG, release_commit, annotated=annotated)
    local = tmp_path / "local"
    _checkout_like_actions(origin, local, TAG, release_commit)
    assert _git(local, "rev-parse", "--is-shallow-repository").stdout.strip() == "true"
    assert _object_type(local, f"refs/tags/{TAG}") == "commit"
    assert _rev(local, f"refs/tags/{TAG}") == release_commit
    if annotated:
        assert _object_type(origin, f"refs/tags/{TAG}") == "tag"
        assert _rev(origin, f"refs/tags/{TAG}") != release_commit
    else:
        assert _rev(origin, f"refs/tags/{TAG}") == release_commit

    result = _run_tag_check(local, TAG)

    assert result.returncode == 0, result.stderr
    assert "would clobber existing tag" not in result.stderr
    assert _rev(local, f"refs/tags/{TAG}") == release_commit
    assert _object_type(local, f"refs/tags/{TAG}") == "commit"
    assert _rev(local, f"refs/release-check/{TAG}") == _rev(origin, f"refs/tags/{TAG}")
    assert _rev(local, f"refs/release-check/{TAG}^{{commit}}") == release_commit


@BASH_ONLY
def test_missing_remote_tag_fails(tmp_path):
    origin, _work, release_commit, _later = _origin(tmp_path)
    local = tmp_path / "local"
    _checkout_like_actions(origin, local, TAG, release_commit)

    result = _run_tag_check(local, TAG)

    assert result.returncode != 0
    assert "fatal" in result.stderr.lower()
    assert TAG in result.stderr
    assert _rev(local, f"refs/tags/{TAG}") == release_commit
    assert _object_type(local, f"refs/tags/{TAG}") == "commit"
    assert not _ref_exists(local, f"refs/release-check/{TAG}")


@BASH_ONLY
def test_remote_tag_on_a_different_commit_fails(tmp_path):
    origin, work, release_commit, later_commit = _origin(tmp_path)
    _push_tag(work, TAG, later_commit, annotated=True)
    local = tmp_path / "local"
    _checkout_like_actions(origin, local, TAG, release_commit)

    result = _run_tag_check(local, TAG)

    assert result.returncode != 0
    assert (
        f"Tag {TAG} points at {later_commit}, "
        f"but this workflow checked out {release_commit}."
    ) in result.stdout
    assert "This workflow does not create or move tags." in result.stdout
    assert "would clobber existing tag" not in result.stderr
    assert _rev(local, f"refs/tags/{TAG}") == release_commit
    assert _object_type(local, f"refs/tags/{TAG}") == "commit"
    assert _rev(local, f"refs/release-check/{TAG}^{{commit}}") == later_commit
