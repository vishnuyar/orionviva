"""Acceptance checks for signed, target-aware native delivery.

The Rust bundle is exercised in CI, but its release metadata and credential
boundaries are configuration contracts.  These checks keep those contracts
reviewable without requiring a local Apple, Windows, or signing toolchain.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pytest

from scripts.prepare_native_release import release_override


ROOT = Path(__file__).parents[2]
DESKTOP = ROOT / "desktop"
TAURI_CONFIG = DESKTOP / "src-tauri" / "tauri.conf.json"
RELEASE_TARGETS = DESKTOP / "src-tauri" / "release-targets.json"
WORKFLOWS = ROOT / ".github" / "workflows"

REQUIRED_TARGETS = {
    "aarch64-apple-darwin",
    "x86_64-apple-darwin",
    "x86_64-pc-windows-msvc",
}


def _release_workflows() -> list[Path]:
    """Return workflows that opt in to creating a native release."""
    import yaml

    releases = []
    for workflow in WORKFLOWS.glob("*.y*ml"):
        document = yaml.safe_load(workflow.read_text())
        # Manual dispatch also runs unsigned platform quality checks. Publishing
        # is identified by the release action, not by the dispatch trigger alone.
        steps = [step for job in document.get("jobs", {}).values()
                 for step in job.get("steps", [])]
        if any(step.get("uses", "").startswith("tauri-apps/tauri-action@")
               and step.get("with", {}).get("tagName") for step in steps):
            releases.append(workflow)
    return releases


def _declared_release_targets() -> set[str]:
    """Return the target triples the release matrix is actually built from."""
    assert RELEASE_TARGETS.is_file(), (
        f"the release matrix manifest is missing: {RELEASE_TARGETS}"
    )
    manifest = json.loads(RELEASE_TARGETS.read_text())
    assert isinstance(manifest, dict), (
        "the release matrix manifest must be an object with an include list, "
        f"not {type(manifest).__name__}"
    )
    entries = manifest.get("include", [])
    assert entries, (
        "the release matrix manifest declares no entries, so a release would "
        "build nothing at all"
    )
    return {entry["target"] for entry in entries if entry.get("target")}


def _release_workflow_source() -> str:
    workflows = _release_workflows()
    assert workflows, (
        "native delivery needs a release-triggered GitHub workflow that runs "
        "`tauri build`; do not reuse pull-request quality checks for signing"
    )
    return "\n".join(workflow.read_text() for workflow in workflows)


def test_the_release_override_declares_no_update_channel():
    """The sidecar is still bundled; the updater is not.

    This test previously asserted the opposite — that the release generates a
    signed `latest.json` and an updater public key. It was asserting a channel
    no installed copy could read: nothing compiles an updater plugin into this
    application, so the manifest and its signatures described a capability the
    binary did not have. The contract now is that the release ships installers
    and says so."""
    config = json.loads(TAURI_CONFIG.read_text())
    bundle = config.get("bundle", {})
    assert f"binaries/{'viva-desktop-bridge'}" in bundle.get("externalBin", [])

    override = release_override(
        "linux",
        {"ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT": "unused-on-linux"},
    )
    assert "plugins" not in override, (
        "the release override declares a plugin configuration; an updater "
        "plugin is not compiled into the application"
    )
    assert not override["bundle"].get("createUpdaterArtifacts"), (
        "the release would publish updater artifacts for an application with "
        "no updater"
    )


def test_release_workflow_builds_every_supported_target_after_its_sidecar():
    source = _release_workflow_source()

    missing = REQUIRED_TARGETS - _declared_release_targets()
    assert not missing, (
        "the release matrix manifest must include Apple Silicon, Intel macOS "
        f"and Windows x64 targets; missing: {', '.join(sorted(missing))}"
    )
    assert "matrix.target" in source, (
        "sidecar and Tauri build commands must share the release matrix target"
    )
    assert "build_desktop_sidecar.py" in source
    assert "tauri build" in source.lower()
    assert source.index("build_desktop_sidecar.py") < source.lower().index("tauri build"), (
        "each target must stage the sidecar before Tauri bundles it"
    )


def test_release_workflow_signs_bundles_without_exposing_private_material():
    source = _release_workflow_source()

    assert "TAURI_SIGNING_PRIVATE_KEY" in source
    assert "secrets.TAURI_SIGNING_PRIVATE_KEY" in source, (
        "the updater private key must be sourced from GitHub Actions secrets"
    )
    assert "TAURI_SIGNING_PRIVATE_KEY_PASSWORD" in source
    assert "secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD" in source, (
        "the updater key password must be sourced from GitHub Actions secrets"
    )
    assert "--private-key" not in source
    assert "printenv" not in source.lower()
    assert "set -x" not in source.lower()
    assert "-----BEGIN" not in source


def test_release_workflow_keeps_signing_secrets_out_of_pull_request_jobs():
    source = _release_workflow_source()

    # Signing must be confined to a tag/manual release workflow. A pull request
    # from an untrusted fork must never receive the updater private key.
    assert "pull_request:" not in source
    assert not re.search(r"TAURI_SIGNING_PRIVATE_KEY\s*:\s*['\"](?!\$\{\{)", source)


def _required_gate_step(workflow, job, command, *, gated=False):
    """Require one unsuppressed, standalone command using a standard CI shell."""
    if gated:
        assert job.get("if") and not job.get("continue-on-error")
    else:
        assert not job.get("if") and not job.get("continue-on-error")
    steps = [step for step in job["steps"] if step.get("run", "").strip() == command]
    assert len(steps) == 1, f"missing standalone gate command: {command}"
    step = steps[0]
    assert not step.get("if") and not step.get("continue-on-error")
    shell = step.get("shell", job.get("defaults", {}).get("run", {}).get(
        "shell", workflow.get("defaults", {}).get("run", {}).get("shell")))
    assert shell in (None, "bash", "pwsh"), "gate shell must propagate command failure"
    return step


def _assert_native_test_gates(workflows):
    import yaml

    quality = yaml.safe_load((workflows / "quality.yml").read_text())
    desktop = quality["jobs"]["desktop"]
    desktop_if = " ".join(str(desktop.get("if", "")).split())
    assert desktop_if == (
        "github.event_name == 'push' || "
        "github.event_name == 'workflow_dispatch' || "
        "contains(github.event.pull_request.labels.*.name, 'build-desktop')"
    )
    assert set(desktop["strategy"]["matrix"]["runner"]) >= {
        "macos-latest", "windows-latest", "ubuntu-22.04"}
    assert desktop["runs-on"] == "${{ matrix.runner }}"
    _required_gate_step(
        quality, desktop, "cargo test --locked --manifest-path src-tauri/Cargo.toml",
        gated=True)
    _required_gate_step(
        quality, desktop,
        "uv run pytest product/tests/test_store.py product/tests/test_ledger_platform_io.py "
        "product/tests/test_native_release_contract.py -q",
        gated=True)

    release = yaml.safe_load((workflows / "release-desktop.yml").read_text())
    package = release["jobs"]["package"]
    native = _required_gate_step(
        release, package,
        'cargo test --locked --manifest-path desktop/src-tauri/Cargo.toml --target "${{ matrix.target }}"')
    steps = package["steps"]
    frontend = [
        index for index, step in enumerate(steps)
        if step.get("working-directory") == "desktop"
        and step.get("run", "").strip() == "npm run build"
    ]
    assert len(frontend) == 1, (
        "cargo test compiles tauri::generate_context!(), which requires "
        "desktop/dist; npm ci does not create it"
    )
    frontend_step = steps[frontend[0]]
    assert not frontend_step.get("if") and not frontend_step.get("continue-on-error")
    publish = next(index for index, step in enumerate(steps)
                   if step.get("uses", "").startswith("tauri-apps/tauri-action@"))
    assert frontend[0] < steps.index(native) < publish


def test_native_host_and_storage_tests_gate_supported_platforms():
    _assert_native_test_gates(WORKFLOWS)


def test_native_gate_rejects_removed_tests_and_non_executable_mentions(tmp_path):
    import pytest
    import yaml

    for filename in ("quality.yml", "release-desktop.yml"):
        (tmp_path / filename).write_text((WORKFLOWS / filename).read_text())
    original = (tmp_path / "quality.yml").read_text()
    for replacement in ("echo cargo test --locked --manifest-path src-tauri/Cargo.toml",
                        "# cargo test --locked --manifest-path src-tauri/Cargo.toml"):
        quality = yaml.safe_load(original)
        step = next(step for step in quality["jobs"]["desktop"]["steps"]
                    if step.get("run", "").startswith("cargo test"))
        step["run"] = replacement
        (tmp_path / "quality.yml").write_text(yaml.safe_dump(quality))
        with pytest.raises(AssertionError):
            _assert_native_test_gates(tmp_path)
    (tmp_path / "quality.yml").write_text(original)
    release = yaml.safe_load((tmp_path / "release-desktop.yml").read_text())
    release["jobs"]["package"]["steps"] = [
        step for step in release["jobs"]["package"]["steps"]
        if not step.get("run", "").startswith("cargo test")]
    (tmp_path / "release-desktop.yml").write_text(yaml.safe_dump(release))
    with pytest.raises(AssertionError):
        _assert_native_test_gates(tmp_path)


def test_native_gate_rejects_failure_suppression(tmp_path):
    import pytest
    import yaml

    originals = {name: (WORKFLOWS / name).read_text()
                 for name in ("quality.yml", "release-desktop.yml")}
    mutations = (
        "or_true", "semicolon_true", "pipeline", "background", "next_line",
        "set_plus_e", "subshell", "step_continue", "job_continue",
        "step_shell", "job_shell", "workflow_shell",
    )
    for filename, job_name, prefix in (
            ("quality.yml", "desktop", "cargo test"),
            ("quality.yml", "desktop", "uv run pytest"),
            ("release-desktop.yml", "package", "cargo test")):
        for mutation in mutations:
            for name, original in originals.items():
                (tmp_path / name).write_text(original)
            workflow = yaml.safe_load(originals[filename])
            job = workflow["jobs"][job_name]
            step = next(step for step in job["steps"]
                        if step.get("run", "").startswith(prefix))
            command = step["run"].strip()
            replacements = {
                "or_true": command + " || true",
                "semicolon_true": command + "; true",
                "pipeline": command + " | cat",
                "background": command + " &",
                "next_line": command + "\ntrue",
                "set_plus_e": "set +e\n" + command + "\ntrue",
                "subshell": "(" + command + ") || true",
            }
            if mutation in replacements:
                step["run"] = replacements[mutation]
            elif mutation == "step_continue":
                step["continue-on-error"] = True
            elif mutation == "job_continue":
                job["continue-on-error"] = True
            elif mutation == "step_shell":
                step["shell"] = "bash -c '{0}; true'"
            else:
                step.pop("shell", None)
                if mutation == "job_shell":
                    job.setdefault("defaults", {}).setdefault("run", {})["shell"] = "bash -c '{0}; true'"
                else:
                    job.get("defaults", {}).get("run", {}).pop("shell", None)
                    workflow.setdefault("defaults", {}).setdefault("run", {})["shell"] = "bash -c '{0}; true'"
            (tmp_path / filename).write_text(yaml.safe_dump(workflow))
            with pytest.raises(AssertionError):
                _assert_native_test_gates(tmp_path)


def _desktop_version() -> str:
    return json.loads((DESKTOP / "package.json").read_text())["version"]


def _clear_signing_env(monkeypatch):
    import scripts.prepare_native_release as release

    for name in (*release.APPLE_SIGNING, *release.WINDOWS_SIGNING, *release.UPDATER_SIGNING):
        monkeypatch.delenv(name, raising=False)


def test_missing_apple_secrets_stay_unsigned_and_partial_secrets_fail(monkeypatch):
    import scripts.prepare_native_release as release

    _clear_signing_env(monkeypatch)
    mode, values, summary = release.classify_platform("macos")
    assert mode == "unsigned"
    assert "not notarized" in summary
    assert "ad-hoc" in summary
    override = release.release_override("macos", values)
    assert override["bundle"]["macOS"]["signingIdentity"] == release.AD_HOC_SIGNING_IDENTITY

    monkeypatch.setenv("APPLE_ID", "sentinel-apple-id")
    with pytest.raises(SystemExit, match="partly configured") as caught:
        release.classify_platform("macos")
    assert "sentinel-apple-id" not in str(caught.value)
    assert "APPLE_CERTIFICATE" in str(caught.value)

    for name in release.APPLE_SIGNING:
        monkeypatch.setenv(name, f"sentinel-value-{name}")
    mode, values, summary = release.classify_platform("macos")
    assert mode == "signed"
    assert "notarization secrets were set" in summary
    rendered = json.dumps(release.release_override("macos", values))
    assert "signingIdentity" not in rendered
    assert "sentinel-value-APPLE_CERTIFICATE" not in rendered


def test_complete_windows_material_signs_without_writing_the_certificate(monkeypatch):
    import scripts.prepare_native_release as release

    _clear_signing_env(monkeypatch)
    monkeypatch.setenv("WINDOWS_CERTIFICATE", "sentinel-certificate")
    with pytest.raises(SystemExit, match="partly configured") as caught:
        release.classify_platform("windows")
    assert "sentinel-certificate" not in str(caught.value)

    monkeypatch.setenv("WINDOWS_CERTIFICATE_PASSWORD", "sentinel-password")
    monkeypatch.setenv("ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT", "ab" * 20)
    monkeypatch.setenv("ORIONVIVA_WINDOWS_TIMESTAMP_URL", "https://timestamp.example.invalid/stamp")
    mode, values, summary = release.classify_platform("windows")
    assert mode == "signed"
    assert "Authenticode secrets were set" in summary
    rendered = json.dumps(release.release_override("windows", values))
    assert "AB" * 20 in rendered
    assert "sentinel-certificate" not in rendered
    assert "sentinel-password" not in rendered


def test_updater_password_without_a_key_is_refused(monkeypatch):
    import scripts.prepare_native_release as release

    _clear_signing_env(monkeypatch)
    monkeypatch.setenv("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "sentinel-updater-password")
    with pytest.raises(SystemExit, match="TAURI_SIGNING_PRIVATE_KEY is not") as caught:
        release.classify_updater()
    assert "sentinel-updater-password" not in str(caught.value)


def test_release_tag_must_be_v_version_and_publishing_does_not_invent_one(monkeypatch):
    import scripts.prepare_native_release as release

    version = _desktop_version()
    monkeypatch.delenv("ORIONVIVA_RELEASE_TAG", raising=False)
    monkeypatch.delenv("ORIONVIVA_RELEASE_DRY_RUN", raising=False)
    assert release.main(["--metadata-only"]) == 0

    monkeypatch.setenv("ORIONVIVA_RELEASE_TAG", f"desktop-v{version}")
    with pytest.raises(SystemExit, match=f"does not match v{version}"):
        release.resolve_release_request(version)

    monkeypatch.setenv("ORIONVIVA_RELEASE_TAG", f"v{version}")
    monkeypatch.setenv("ORIONVIVA_RELEASE_DRY_RUN", "true")
    tag, dry_run = release.resolve_release_request(version)
    assert tag == f"v{version}" and dry_run is True

    monkeypatch.setenv("ORIONVIVA_RELEASE_DRY_RUN", "false")
    monkeypatch.delenv("ORIONVIVA_RELEASE_TAG", raising=False)
    with pytest.raises(SystemExit, match="does not create or move tags"):
        release.main(["--metadata-only", "--github-output"])


def test_unsigned_prepare_writes_an_ad_hoc_override_and_public_posture(monkeypatch, tmp_path):
    import scripts.prepare_native_release as release

    _clear_signing_env(monkeypatch)
    version = _desktop_version()
    monkeypatch.setenv("ORIONVIVA_RELEASE_TAG", f"v{version}")
    monkeypatch.setenv("ORIONVIVA_RELEASE_DRY_RUN", "true")
    # The Tauri override must stay in the repository. The posture may not.
    output = DESKTOP / "src-tauri" / "tauri.release.generated.json"
    posture = tmp_path / "signing-posture.json"
    try:
        assert release.main([
            "--target", "aarch64-apple-darwin",
            "--output", str(output),
            "--posture-output", str(posture),
        ]) == 0
        config = json.loads(output.read_text())
        assert config["bundle"]["macOS"]["signingIdentity"] == "-"
        recorded = json.loads(posture.read_text())
        assert recorded["mode"] == "unsigned"
        assert "not notarized" in recorded["summary"]
        assert "sentinel" not in posture.read_text()
        assert "APPLE_CERTIFICATE" not in output.read_text()
    finally:
        output.unlink(missing_ok=True)


def test_release_notes_describe_unsigned_builds_and_checksums():
    import scripts.prepare_native_release as release

    def posture(name, platform, target, mode, summary):
        return release.posture_document(
            {"name": name, "runner": "unused", "platform": platform,
             "target": target, "bundles": "app"},
            mode, summary, "absent", "Updater key is not set.",
        )

    postures = [
        posture("macos-aarch64", "macos", "aarch64-apple-darwin", "unsigned",
                "Apple signing secrets are not set. This build is not notarized."),
        posture("macos-x86_64", "macos", "x86_64-apple-darwin", "unsigned",
                "Apple signing secrets are not set. This build is not notarized."),
        posture("windows-x86_64", "windows", "x86_64-pc-windows-msvc", "unsigned",
                "Windows signing secrets are not set."),
        posture("linux-x86_64", "linux", "x86_64-unknown-linux-gnu", "checksum-only",
                "Linux has no configured publisher signature."),
    ]
    notes = release.render_release_notes("0.1.0", postures, dry_run=False)
    assert "no automatic update channel" in notes
    assert "sha256sum -c SHA256SUMS.txt" in notes
    assert "not notarized" in notes
    assert "were not set" in notes
    assert "latest.json" in notes
    assert "BEGIN CERTIFICATE" not in notes
    dry = release.render_release_notes("0.1.0", postures, dry_run=True)
    assert "No GitHub Release was created" in dry
    assert "<rust-target>__<filename>" in dry


def test_release_targets_match_the_host_that_freezes_the_sidecar():
    """The sidecar build freezes the host interpreter and then renames the file.

    An arm64 `macos-latest` job for `x86_64-apple-darwin` would stage an arm64
    binary under the Intel triple. The packaged-sidecar check would run that
    binary on the arm64 host and pass. `rustup target add` does not change
    the Python freeze. Intel macOS therefore has its own runner.
    """
    import yaml

    manifest = json.loads(RELEASE_TARGETS.read_text())
    by_target = {entry["target"]: entry for entry in manifest["include"]}
    assert by_target["x86_64-unknown-linux-gnu"]["runner"] == "ubuntu-22.04"
    assert by_target["x86_64-pc-windows-msvc"]["runner"] == "windows-latest"
    assert by_target["aarch64-apple-darwin"]["runner"] == "macos-latest"
    assert by_target["x86_64-apple-darwin"]["runner"] == "macos-15-intel"
    assert by_target["x86_64-apple-darwin"]["platform"] == "macos"
    assert {"linux", "macos", "windows"} == {entry["platform"] for entry in manifest["include"]}

    workflow = yaml.safe_load((WORKFLOWS / "release-desktop.yml").read_text())
    steps = workflow["jobs"]["package"]["steps"]
    checks = [step for step in steps if "uname -m" in step.get("run", "")]
    assert len(checks) == 1
    assert checks[0].get("if") == "matrix.platform == 'macos'"
    assert not checks[0].get("continue-on-error")
    assert "x86_64-apple-darwin" in checks[0]["run"]
    assert "aarch64-apple-darwin" in checks[0]["run"]
    build = next(index for index, step in enumerate(steps)
                 if "build_desktop_sidecar.py" in step.get("run", ""))
    assert steps.index(checks[0]) < build


def test_release_python_steps_run_the_prepared_venv_without_resync():
    """Bare `python` is the setup-python interpreter, which has no PyInstaller.

    The release sync is `--no-dev`. PyInstaller is installed into `.venv`
    afterwards, and the dev group is a default group, so a later `uv run`
    without `--no-sync` would change that environment before the sidecar build.
    """
    import yaml

    workflow = yaml.safe_load((WORKFLOWS / "release-desktop.yml").read_text())
    for job_name, job in workflow["jobs"].items():
        runs = [step.get("run", "") for step in job.get("steps", [])
                if isinstance(step.get("run"), str)]
        script_runs = [run for run in runs if "scripts/" in run]
        assert script_runs, job_name
        for run in script_runs:
            assert "uv run --no-sync python " in run, (
                f"{job_name} runs a repository script outside .venv:\n{run}"
            )
            assert not run.lstrip().startswith("python "), job_name
        assert any("uv sync --frozen --no-dev --python python" == run.strip()
                   for run in runs), job_name


def test_release_workflow_publishes_a_draft_with_checksums_and_honest_signing():
    import yaml

    workflow = yaml.safe_load((WORKFLOWS / "release-desktop.yml").read_text())
    triggers = workflow.get("on", workflow.get(True))
    assert triggers["push"]["tags"] == ["v*"]
    inputs = triggers["workflow_dispatch"]["inputs"]
    assert inputs["dry_run"]["default"] is True
    assert "tag" in inputs
    assert "pull_request" not in triggers

    package = workflow["jobs"]["package"]
    assert not package.get("if")
    steps = package["steps"]
    packaged = next(index for index, step in enumerate(steps)
                    if "validate_packaged_artifact.py" in step.get("run", ""))
    lifecycle = next(index for index, step in enumerate(steps)
                     if "validate_sidecar_lifecycle.py" in step.get("run", ""))
    actions = [step for step in steps
               if str(step.get("uses", "")).startswith("tauri-apps/tauri-action@")]
    assert len(actions) == 2
    assert packaged < lifecycle < steps.index(actions[0])
    publishing = next(step for step in actions if step.get("with", {}).get("tagName"))
    dry = next(step for step in actions if not step.get("with", {}).get("tagName"))
    assert publishing["with"]["releaseDraft"] is True
    assert publishing["with"]["uploadUpdaterJson"] is False
    assert publishing["with"]["uploadUpdaterSignatures"] is False
    assert publishing["with"]["generateReleaseNotes"] is False
    assert dry["with"]["uploadUpdaterJson"] is False
    assert "tagName" not in dry["with"]
    for step in actions:
        assert "APPLE_SIGNING_IDENTITY" not in step.get("env", {})
    source = (WORKFLOWS / "release-desktop.yml").read_text()
    assert "SHA256SUMS.txt" in source
    assert "gh release edit" in source and "--draft" in source
    assert "latest.json" in source
    assert not package.get("continue-on-error")


def _notarization_step(workflow):
    steps = workflow["jobs"]["package"]["steps"]
    return next(step for step in steps
                if step.get("name") == "Pass Apple notarization credentials only when they are set")


def _run_notarization_step(tmp_path, values):
    import os
    import subprocess
    import yaml

    workflow = yaml.safe_load((WORKFLOWS / "release-desktop.yml").read_text())
    step = _notarization_step(workflow)
    env_file = tmp_path / "github-env"
    environment = os.environ.copy()
    environment["GITHUB_ENV"] = str(env_file)
    environment.update(values)
    result = subprocess.run(
        ["bash", "-e", "-c", step["run"]],
        env=environment, capture_output=True, text=True, check=False)
    recorded = env_file.read_text() if env_file.is_file() else ""
    return result, recorded


def test_bundle_steps_do_not_receive_blank_apple_notarization_variables():
    import yaml

    workflow = yaml.safe_load((WORKFLOWS / "release-desktop.yml").read_text())
    steps = workflow["jobs"]["package"]["steps"]
    actions = [step for step in steps
               if str(step.get("uses", "")).startswith("tauri-apps/tauri-action@")]
    assert len(actions) == 2
    export = _notarization_step(workflow)
    assert export.get("if") == "matrix.platform == 'macos'"
    assert steps.index(export) < min(steps.index(action) for action in actions)
    for action in actions:
        env = action.get("env") or {}
        for name in ("APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"):
            assert name not in env
        assert "TAURI_SIGNING_PRIVATE_KEY" in env


@pytest.mark.skipif(sys.platform == "win32", reason="macOS notarization step uses POSIX bash")
def test_blank_apple_credentials_are_not_exported_for_notarization(tmp_path):
    result, recorded = _run_notarization_step(tmp_path, {
        "APPLE_ID": "",
        "APPLE_PASSWORD": "",
        "APPLE_TEAM_ID": "",
    })
    assert result.returncode == 0, result.stderr
    assert recorded == ""
    assert "will not notarize" in result.stdout

    whitespace, recorded = _run_notarization_step(tmp_path, {
        "APPLE_ID": "  ",
        "APPLE_PASSWORD": "\n",
        "APPLE_TEAM_ID": " \t ",
    })
    assert whitespace.returncode == 0, whitespace.stderr
    assert recorded == ""


@pytest.mark.skipif(sys.platform == "win32", reason="macOS notarization step uses POSIX bash")
def test_configured_apple_credentials_are_exported_for_notarization(tmp_path):
    result, recorded = _run_notarization_step(tmp_path, {
        "APPLE_ID": "person@example.com",
        "APPLE_PASSWORD": "abcd-efgh-ijkl-mnop",
        "APPLE_TEAM_ID": "ABCDE12345",
    })
    assert result.returncode == 0, result.stderr
    assert "will notarize" in result.stdout
    for value in ("person@example.com", "abcd-efgh-ijkl-mnop", "ABCDE12345"):
        assert value in recorded
    for name in ("APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"):
        assert f"{name}<<" in recorded


@pytest.mark.skipif(sys.platform == "win32", reason="macOS notarization step uses POSIX bash")
def test_partial_apple_credentials_are_refused(tmp_path):
    result, recorded = _run_notarization_step(tmp_path, {
        "APPLE_ID": "person@example.com",
        "APPLE_PASSWORD": "abcd-efgh-ijkl-mnop",
        "APPLE_TEAM_ID": "   ",
    })
    assert result.returncode != 0
    assert recorded == ""
    assert "partly set" in result.stdout


def test_manual_quality_workflow_is_not_a_signing_release():
    import yaml

    assert {workflow.name for workflow in _release_workflows()} == {"release-desktop.yml"}
    quality = yaml.safe_load((WORKFLOWS / "quality.yml").read_text())
    assert quality["permissions"] == {"contents": "read"}
    assert not quality["jobs"]["desktop"].get("environment")
    for job in quality["jobs"].values():
        for step in job.get("steps", []):
            assert not step.get("uses", "").startswith("tauri-apps/tauri-action@")
    source = (WORKFLOWS / "quality.yml").read_text()
    assert "SIGNING_PRIVATE_KEY" not in source
    assert "APPLE_CERTIFICATE" not in source
    assert "WINDOWS_CERTIFICATE" not in source
