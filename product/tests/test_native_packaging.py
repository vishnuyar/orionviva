"""Acceptance checks for repeatable native sidecar packaging."""

from __future__ import annotations

import ast
import json
import os
import runpy
import shutil
import subprocess
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest


ROOT = Path(__file__).parents[2]
DESKTOP = ROOT / "desktop"
TAURI_CONFIG = DESKTOP / "src-tauri" / "tauri.conf.json"
PACKAGE_JSON = DESKTOP / "package.json"
QUALITY_WORKFLOW = ROOT / ".github" / "workflows" / "quality.yml"
SIDECAR_SCRIPT = ROOT / "scripts" / "build_desktop_sidecar.py"
SIDECAR_SPEC = ROOT / "product" / "viva" / "desktop_bridge" / "viva-desktop-bridge.spec"
SIDECAR_MAIN = ROOT / "product" / "viva" / "desktop_bridge" / "__main__.py"
SIDECAR_REQUIREMENTS = ROOT / "product" / "requirements-sidecar-build.txt"
SQLCIPHER_WHEEL_LOCK = ROOT / "product" / "requirements-sqlcipher-wheels.txt"
RELEASE_WORKFLOW = ROOT / ".github" / "workflows" / "release-desktop.yml"
SIDECAR_NAME = "viva-desktop-bridge"
SIDECAR_LAUNCHER = DESKTOP / "scripts" / "build-sidecar.mjs"


def _sidecar_analysis_data(monkeypatch, tmp_path, spec_path=SIDECAR_SPEC):
    from PyInstaller.config import CONF

    monkeypatch.setitem(CONF, "workpath", str(tmp_path / "work"))
    captured = {}

    def analyze(*args, **kwargs):
        captured.update(kwargs)
        import PyInstaller
        builtin = Path(PyInstaller.__file__).parent / "hooks/rthooks/pyi_rth_inspect.py"
        scripts = [
            ("pyi_rth_admission_sources", kwargs["runtime_hooks"][0], "PYSOURCE"),
            ("pyi_rth_inspect", str(builtin), "PYSOURCE"),
            ("__main__", args[0][0], "PYSOURCE"),
        ]
        return SimpleNamespace(pure=[], scripts=scripts, binaries=[], datas=kwargs["datas"])

    build_main = ModuleType("PyInstaller.building.build_main")
    build_main.Analysis = analyze
    build_main.PYZ = lambda *args, **kwargs: None
    def executable(*args, **kwargs):
        scripts = args[1]
        builtin_index = next(i for i, entry in enumerate(scripts) if entry[0] == "pyi_rth_inspect")
        assert scripts[builtin_index + 1][0] == "pyi_rth_admission_sources"
        assert scripts[-1][0] == "__main__"
        manifest_source = next(source for source, destination in args[3]
                               if Path(source).name == "admission-source-map.json")
        mapping = json.loads(Path(manifest_source).read_bytes())
        assert set(mapping.values()) == {f"{destination}/{Path(source).name}"
                                       for source, destination in args[3]
                                       if Path(source).suffix == ".py"}
        assert mapping["viva.tools"] == "viva/tools/__init__.py"
        assert mapping["viva.ledger.projection"] == "viva/ledger/projection/__init__.py"
    build_main.EXE = executable
    hooks = ModuleType("PyInstaller.utils.hooks")

    def collect(package, *, include_py_files):
        assert include_py_files is True
        return [(str(tmp_path / f"{package}.asset"), package)]

    hooks.collect_data_files = collect
    monkeypatch.setitem(sys.modules, build_main.__name__, build_main)
    monkeypatch.setitem(sys.modules, hooks.__name__, hooks)
    revision = tmp_path / "revision.txt"
    revision.write_text("synthetic-build")
    monkeypatch.setenv("VIVA_BUILD_REVISION_FILE", str(revision))
    runpy.run_path(str(spec_path), init_globals={"SPECPATH": str(spec_path.parent), "workpath": CONF["workpath"]})
    return captured["datas"], revision


def test_sidecar_delivers_exact_sources_authenticated_by_runtime_admission(monkeypatch, tmp_path):
    data, revision = _sidecar_analysis_data(monkeypatch, tmp_path)
    bundled = {
        f"{destination}/{Path(source).name}": Path(source).read_bytes()
        for source, destination in data if Path(source).suffix == ".py"
    }
    expected = {
        "viva/speak.py": ROOT / "product/viva/speak.py",
        "vivacore/models/spec.py": ROOT / "core/vivacore/models/spec.py",
        **{f"viva/{name}.py": ROOT / f"product/viva/{name}.py"
           for name in ("ledger/scenarios", "tools/scenarios", "answer_program/capability_fixture",
                        "answer_program/admission_fixture", "answer_program/admission", "answer_program/eval",
                        "ledger/movement_identity", "ledger/events", "ledger/postings")},
        "viva/answer_program/intents.py": ROOT / "product/viva/answer_program/intents.py",
        "viva/answer_program/compiler.py": ROOT / "product/viva/answer_program/compiler.py",
        "viva/answer_program/runtime.py": ROOT / "product/viva/answer_program/runtime.py",
        "viva/answer_program/replay.py": ROOT / "product/viva/answer_program/replay.py",
        "vivacore/models/openai_compat.py": ROOT / "core/vivacore/models/openai_compat.py",
        "viva/answer_program/capabilities.py": ROOT / "product/viva/answer_program/capabilities.py",
        **{f"viva/tools/{name}.py": ROOT / f"product/viva/tools/{name}.py"
           for name in ("ledger_aggregates", "ledger_common", "ledger_movements", "ledger_vocabulary")},
        **{f"viva/ledger/projection/{name}.py": ROOT / f"product/viva/ledger/projection/{name}.py"
           for name in ("movements", "categories", "merchants")},
        "viva/ledger/statements.py": ROOT / "product/viva/ledger/statements.py",
        **{f"viva/tools/{name}.py": ROOT / f"product/viva/tools/{name}.py"
           for name in ("__init__", "registry", "ledger_tools")},
        **{f"viva/ledger/projection/{name}.py": ROOT / f"product/viva/ledger/projection/{name}.py"
           for name in ("core", "accounts", "balances", "rhythm")},
        "viva/ledger/streams.py": ROOT / "product/viva/ledger/streams.py",
        "viva/answer_program/bind.py": ROOT / "product/viva/answer_program/bind.py",
        "viva/answer_program/execute.py": ROOT / "product/viva/answer_program/execute.py",
        "viva/answer_program/evidence.py": ROOT / "product/viva/answer_program/evidence.py",
        "viva/answer_program/validate.py": ROOT / "product/viva/answer_program/validate.py",
        "viva/answer_program/schema.py": ROOT / "product/viva/answer_program/schema.py",
        "viva/tools/envelope.py": ROOT / "product/viva/tools/envelope.py",
        "viva/tools/boundary.py": ROOT / "product/viva/tools/boundary.py",
        "viva/tools/shape.py": ROOT / "product/viva/tools/shape.py",
        "viva/tools/runner_binding.py": ROOT / "product/viva/tools/runner_binding.py",
        "viva/tools/runner_delivery.py": ROOT / "product/viva/tools/runner_delivery.py",
        "viva/tools/runner.py": ROOT / "product/viva/tools/runner.py",
        "viva/tools/compute.py": ROOT / "product/viva/tools/compute.py",
        "viva/quantity.py": ROOT / "product/viva/quantity.py",
        "viva/render.py": ROOT / "product/viva/render.py",
        "viva/ledger/projection/__init__.py": ROOT / "product/viva/ledger/projection/__init__.py",
        "viva/tools/measurements.py": ROOT / "product/viva/tools/measurements.py",
        "viva/tools/projections.py": ROOT / "product/viva/tools/projections.py",
        "viva/ledger/projection/measurements.py": ROOT / "product/viva/ledger/projection/measurements.py",
        "viva/ledger/projection/positions.py": ROOT / "product/viva/ledger/projection/positions.py",
        "viva/ledger/projection/current_period.py": ROOT / "product/viva/ledger/projection/current_period.py",
        "viva/ledger/projection/obligations.py": ROOT / "product/viva/ledger/projection/obligations.py",
        "viva/ledger/projection/goals.py": ROOT / "product/viva/ledger/projection/goals.py",
        "viva/ingest/brokerage.py": ROOT / "product/viva/ingest/brokerage.py",
        "vivacore/verify/arithmetic.py": ROOT / "core/vivacore/verify/arithmetic.py",
        "vivacore/verify/normalize.py": ROOT / "core/vivacore/verify/normalize.py",
    }
    expected.update({f"viva/{relative}.py": ROOT / f"product/viva/{relative}.py"
                     for relative in ("ledger/networth", "ledger/accounting", "read_store/overview", "surface/overview")})
    expected.update({f"viva/{relative}.py": ROOT / f"product/viva/{relative}.py"
                     for relative in ('instrument_claims', 'instrument_evidence', 'instrument_runtime', 'instrument_conversation', 'allocation_target', 'allocation_continuation', 'answer_program/instrument_families', 'read_store/instrument_authority', 'read_store/instrument_authority_contracts', 'read_store/instrument_authority_sql', 'read_store/instrument_math', 'read_store/apr_context_sql', 'ledger/apr_context', 'ledger/instruments', 'ingest/instrument_contracts', 'ingest/instrument_parser', 'ingest/instrument_observations', 'ingest/instrument_effects', 'ingest/instrument_projector', 'ingest/instrument_read', 'ingest/apr_context_contracts', 'ingest/apr_context_parser', 'ingest/apr_context_grounding', 'ingest/apr_context_local', 'ingest/pipeline', 'ingest/reader', 'ingest/registry', 'ingest/pipeline_models', 'rebuild', 'tools/instruments', 'session', 'surface/conversation', 'surface/numerical_receipts', 'desktop_bridge/conversation_actions', 'desktop_bridge/vault_surface', 'read_store/store', 'read_store/instrument_sql', 'read_store/allocation_continuation', 'read_store/document_index', 'read_store/document_sections', 'read_store/documents_page', 'read_store/instrument_review', 'desktop_bridge/documents_page', 'desktop_bridge/surface_read', 'desktop_bridge/rpc', 'surface/capabilities', 'surface/operations')})
    expected['viva/surface/documents_page.py']=ROOT/'product/viva/surface/documents_page.py'
    expected.update({relative: ROOT / ("product/"+relative)
                     for relative in ('viva/investment/__init__.py', 'viva/investment/authenticated.py', 'viva/investment/authority.py', 'viva/investment/composition.py', 'viva/investment/contracts.py', 'viva/investment/events.py', 'viva/investment/extraction.py', 'viva/investment/funding.py', 'viva/investment/healing.py', 'viva/investment/identity.py', 'viva/investment/lifecycle.py', 'viva/investment/lineage.py', 'viva/investment/payroll.py', 'viva/investment/payroll_extraction.py', 'viva/investment/projector.py', 'viva/investment/semantic.py', 'viva/investment/sql.py', 'viva/investment/tool.py', 'viva/investment/units.py', 'viva/retirement_funding/__init__.py', 'viva/retirement_funding/authority.py', 'viva/retirement_funding/catalog.py', 'viva/retirement_funding/contracts.py', 'viva/retirement_funding/lineage.py', 'viva/retirement_funding/payroll_v2.py', 'viva/retirement_funding/population.py', 'viva/retirement_funding/posting_closure.py', 'viva/retirement_funding/semantic.py', 'viva/retirement_funding/sql.py', 'viva/retirement_funding/tool.py', 'viva/normalization_context.py', 'viva/ingest/mortgage_known_allocation.py', 'viva/ingest/paystub.py', 'viva/ingest/paystub_projector.py', 'viva/acquisition.py', 'viva/sample/__init__.py', 'viva/sample/curation.py', 'viva/sample/resources.py', 'viva/sample/instances.py', 'viva/sample/activation.py', 'viva/demo.py')})
    expected['viva/sample/worker.py']=ROOT/'product/viva/sample/worker.py'
    expected['viva/desktop_bridge/bulk_documents.py']=ROOT/'product/viva/desktop_bridge/bulk_documents.py'
    expected['viva/extraction_responses.py']=ROOT/'product/viva/extraction_responses.py'
    expected.update({relative: ROOT / ('product/' + relative) for relative in (
        'viva/ledger/projection/coverage.py', 'viva/read_store/documents.py', 'viva/vault.py')})
    expected.update({relative: ROOT / ('product/' + relative) for relative in (
        'viva/answer_program/selected_balances.py', 'viva/tools/account_balances.py', 'viva/ledger/ledger.py')})
    expected.update({relative: ROOT / ("product/" + relative) for relative in ('viva/ingest/cash_source_pages.py', 'viva/ledger/projection/investment_snapshots.py', 'viva/read_store/investment_bindings.py')})
    expected.update({relative: ROOT / ("product/" + relative) for relative in (
        'viva/domain/__init__.py', 'viva/domain/apr_context_contracts.py',
        'viva/domain/brokerage_kinds.py', 'viva/domain/curated_reading.py',
        'viva/domain/instrument_codec.py', 'viva/domain/instrument_contracts.py',
        'viva/domain/instrument_observations.py', 'viva/domain/instrument_parser.py',
        'viva/domain/registry.py', 'viva/domain/statement_period.py',
        'viva/ledger/brokerage.py', 'viva/ledger/instrument_effects.py',
        'viva/ledger/mortgage_known_allocation.py')})
    assert len(expected) == len(set(expected.values())) == 176
    assert len([source for source, _destination in data if Path(source).suffix == '.py']) == len(bundled) == 176
    assert bundled.keys() == expected.keys()
    for name, path in expected.items():
        assert bundled[name] == path.read_bytes(), name
    assert (str(revision), "viva") in data
    for package in ("viva", "vivacore", "merchantcore"):
        assert (str(tmp_path / f"{package}.asset"), package) in data


def test_sidecar_build_refuses_a_missing_admission_source(monkeypatch, tmp_path):
    clone = tmp_path / "clone/product/viva/desktop_bridge"
    clone.mkdir(parents=True)
    spec = clone / SIDECAR_SPEC.name
    shutil.copyfile(SIDECAR_SPEC, spec)
    with pytest.raises(SystemExit, match="missing admission source speak.py"):
        _sidecar_analysis_data(monkeypatch, tmp_path, spec)


def test_sidecar_build_checks_a_present_sample_closure_and_names_the_unbuilt_pin():
    source = SIDECAR_SCRIPT.read_text()
    assert "_metadata(closure)" in source
    assert "SNAPSHOT_MANIFEST_SHA256 == 'unbuilt'" in source
    assert "prepared sample resource closure is missing" in source


def test_sidecar_build_script_has_reproducible_target_and_output_contract():
    assert SIDECAR_SCRIPT.is_file(), (
        "native packaging is missing scripts/build_desktop_sidecar.py"
    )
    source = SIDECAR_SCRIPT.read_text()

    for argument in ("--output-dir", "--target"):
        assert argument in source
    assert SIDECAR_NAME in source
    assert "sys.executable" in source or "python -m build" in source
    assert "VIVA_BUILD_REVISION_FILE" in source
    assert "build_revision()" in source


def test_sidecar_launcher_uses_configured_external_python_without_a_target_venv(tmp_path):
    """A clean evaluator/release clone may borrow its prepared interpreter."""
    target = tmp_path / "clean-target"
    launcher = target / "desktop" / "scripts" / SIDECAR_LAUNCHER.name
    builder = target / "scripts" / SIDECAR_SCRIPT.name
    launcher.parent.mkdir(parents=True)
    builder.parent.mkdir(parents=True)
    shutil.copy2(SIDECAR_LAUNCHER, launcher)
    shutil.copy2(SIDECAR_SCRIPT, builder)
    assert not (target / ".venv").exists()

    environment = dict(os.environ)
    environment["ORIONVIVA_PYTHON"] = sys.executable
    result = subprocess.run(
        ["node", str(launcher)], cwd=target / "desktop", env=environment,
        capture_output=True, text=True, check=False)

    # The external interpreter reached the copied builder. It then refused the
    # intentionally incomplete target at its first product-file boundary.
    assert result.returncode != 0
    assert "missing PyInstaller spec" in result.stderr


def test_sidecar_launcher_uses_path_python_when_clean_target_has_no_venv(tmp_path):
    target = tmp_path / "clean-target"
    launcher = target / "desktop" / "scripts" / SIDECAR_LAUNCHER.name
    builder = target / "scripts" / SIDECAR_SCRIPT.name
    launcher.parent.mkdir(parents=True)
    builder.parent.mkdir(parents=True)
    shutil.copy2(SIDECAR_LAUNCHER, launcher)
    shutil.copy2(SIDECAR_SCRIPT, builder)

    environment = dict(os.environ)
    environment.pop("ORIONVIVA_PYTHON", None)
    environment["PATH"] = os.pathsep.join(
        [str(Path(sys.executable).parent), environment.get("PATH", "")])
    result = subprocess.run(
        ["node", str(launcher)], cwd=target / "desktop", env=environment,
        capture_output=True, text=True, check=False)

    assert result.returncode != 0
    assert "missing PyInstaller spec" in result.stderr


def test_macos_sidecar_build_refuses_a_dynamic_openssl(monkeypatch, tmp_path):
    import scripts.build_desktop_sidecar as build

    extension = tmp_path / "_rust.abi3.so"
    extension.write_bytes(b"synthetic")
    monkeypatch.setattr(build.sys, "platform", "darwin")
    monkeypatch.setattr(build, "cryptography_extension", lambda: extension)

    def fake_run(command, **kwargs):
        assert command[:2] == ["otool", "-L"]
        return subprocess.CompletedProcess(
            command, 0,
            stdout=(
                f"{extension}:\n"
                "\t/usr/local/opt/openssl@3/lib/libssl.3.dylib "
                "(compatibility version 3.0.0)\n"
                "\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0)\n"
            ),
            stderr="")

    monkeypatch.setattr(build.subprocess, "run", fake_run)
    with pytest.raises(SystemExit, match="libssl"):
        build.assert_macos_cryptography_is_static()


def test_macos_sidecar_build_accepts_static_openssl(monkeypatch, tmp_path):
    import scripts.build_desktop_sidecar as build

    extension = tmp_path / "_rust.abi3.so"
    extension.write_bytes(b"synthetic")
    monkeypatch.setattr(build.sys, "platform", "darwin")
    monkeypatch.setattr(build, "cryptography_extension", lambda: extension)

    def fake_run(command, **kwargs):
        return subprocess.CompletedProcess(
            command, 0,
            stdout=f"{extension}:\n\t/usr/lib/libSystem.B.dylib\n",
            stderr="")

    monkeypatch.setattr(build.subprocess, "run", fake_run)
    build.assert_macos_cryptography_is_static()


def test_non_macos_sidecar_build_does_not_inspect_openssl(monkeypatch):
    import scripts.build_desktop_sidecar as build

    monkeypatch.setattr(build.sys, "platform", "linux")

    def explode(*args, **kwargs):
        raise AssertionError("otool should not run off macOS")

    monkeypatch.setattr(build.subprocess, "run", explode)
    build.assert_macos_cryptography_is_static()


def test_intel_macos_release_links_cryptography_statically_before_sync():
    import yaml

    workflow = yaml.safe_load(RELEASE_WORKFLOW.read_text())
    steps = workflow["jobs"]["package"]["steps"]
    syncs = [index for index, step in enumerate(steps)
             if step.get("run", "").strip() == "uv sync --frozen --no-dev --python python"]
    assert len(syncs) == 1
    link = next(step for step in steps
                if step.get("name") == "Link cryptography statically on macOS Intel")
    assert link.get("if") == "matrix.target == 'x86_64-apple-darwin'"
    assert steps.index(link) < syncs[0]
    run = link["run"]
    assert "brew --prefix openssl@3" in run
    assert "OPENSSL_STATIC=1" in run
    assert 'echo "OPENSSL_DIR=${openssl_prefix}"' in run
    assert "uv cache clean cryptography" in run
    assert "GITHUB_ENV" in run
    body = SIDECAR_SCRIPT.read_text().split("def main", 1)[1]
    assert "assert_macos_cryptography_is_static()" in body


def test_sidecar_build_uses_a_run_owned_pyinstaller_cache():
    source = SIDECAR_SCRIPT.read_text()

    assert 'if not build_environment.get("PYINSTALLER_CONFIG_DIR", "").strip()' in source
    assert '"PYINSTALLER_CONFIG_DIR"' in source
    assert 'temporary_root / "pyinstaller-config"' in source


def test_sidecar_build_script_emits_tauri_external_bin_name():
    assert SIDECAR_SCRIPT.is_file()
    source = SIDECAR_SCRIPT.read_text()

    # Tauri appends the target triple to this base name when resolving
    # externalBin resources; the build script must not invent another name.
    assert f'"{SIDECAR_NAME}"' in source or f"'{SIDECAR_NAME}'" in source
    assert "output_dir" in source


def test_packaged_sidecar_requires_the_sqlcipher_runtime_at_startup():
    spec = SIDECAR_SPEC.read_text()
    entrypoint = SIDECAR_MAIN.read_text()

    assert '"sqlcipher3"' in spec
    assert '"sqlcipher3.dbapi2"' in spec
    assertion = "assert_sqlcipher_runtime()"
    assert assertion in entrypoint
    assert entrypoint.index(assertion) < entrypoint.index(
        "sidecar = Sidecar(sys.stdout, sys.stdin)"
    )


def test_release_sqlcipher_wheels_are_version_and_hash_pinned():
    requirements = SQLCIPHER_WHEEL_LOCK.read_text()

    assert "sqlcipher3==0.6.2" in requirements
    assert requirements.count("--hash=sha256:") == 4
    expected = {
        "sqlcipher3-0.6.2-cp312-cp312-macosx_10_13_universal2.whl":
            "a51b18bd782652a2282f9cb1b03b840ba5a6c0c675de6cefb76262c9789c8f06",
        "sqlcipher3-0.6.2-cp312-cp312-macosx_10_13_x86_64.whl":
            "fea0f1264f09d219dd6ce699ffca8cc9022a914661c6efa4390e85a2bf78acf9",
        "sqlcipher3-0.6.2-cp312-cp312-win_amd64.whl":
            "8bd60ffb7bfa65bd0e51da3d5c308553d7149f0091d4ea9f754c33d5ebbf0a66",
        "sqlcipher3-0.6.2-cp312-cp312-manylinux_2_28_x86_64.whl":
            "6b26d28ca844dc2a69b8f74b390e940db47760f0be4c96d93337c57ae8250a48",
    }
    for filename, digest in expected.items():
        assert filename in requirements
        assert f"--hash=sha256:{digest}" in requirements


def test_desktop_workflows_install_sqlcipher_through_the_lock_only():
    """SQLCipher comes from the hash file, after the workspace sync.

    The workspace lock records wheel hashes, and the workflow then reinstalls
    the four release-target wheels from ``requirements-sqlcipher-wheels.txt``
    with ``--require-hashes`` and ``--no-deps``. A sync without that second
    step, or a product extra that lets pip resolve SQLCipher, is refused.
    """
    required = (
        "uv pip install --python .venv --reinstall --only-binary=:all: "
        "--require-hashes --no-deps -r product/requirements-sqlcipher-wheels.txt"
    )
    for workflow in (RELEASE_WORKFLOW, QUALITY_WORKFLOW):
        source = workflow.read_text()
        assert required in source
        assert "-e product[dev]" not in source
        assert "-e ../product[dev]" not in source
        assert source.count("uv sync --frozen") == source.count(
            "requirements-sqlcipher-wheels.txt"
        )

    # The ordinary build-tool file must not offer an unhashed second route.
    assert "sqlcipher3" not in SIDECAR_REQUIREMENTS.read_text()


def test_tauri_bundle_declares_product_identity_and_sidecar_resource():
    config = json.loads(TAURI_CONFIG.read_text())

    assert config["productName"] == "OrionViva"
    assert config["version"]
    assert config["identifier"] == "com.orionviva.desktop"
    assert config["bundle"]["active"] is True
    assert f"binaries/{SIDECAR_NAME}" in config["bundle"]["externalBin"]
    assert config["bundle"].get("targets")


def test_desktop_package_exposes_a_native_build_command():
    package = json.loads(PACKAGE_JSON.read_text())
    scripts = package.get("scripts", {})

    assert "tauri" in package.get("devDependencies", {}) or "@tauri-apps/cli" in package.get(
        "devDependencies", {}
    )
    assert any(
        command in scripts.get("desktop:build", "")
        or command in scripts.get("tauri:build", "")
        for command in ("tauri build", "tauri-cli build")
    ), "desktop package is missing a Tauri production build command"


def test_ci_wires_sidecar_build_before_tauri_bundle():
    source = QUALITY_WORKFLOW.read_text()

    assert "build_desktop_sidecar.py" in source
    assert "tauri build" in source
    assert source.index("build_desktop_sidecar.py") < source.index("tauri build")


def test_the_bundle_names_icons_that_exist():
    """An empty `bundle.icon` does not fail the build — Tauri accepts it and
    ships an application with no icon, so CI stays green over a defect a person
    sees the moment they open the folder. The macOS and Windows bundlers need
    the `.icns` and `.ico` specifically; a directory of PNGs is not enough."""
    bundle = json.loads(TAURI_CONFIG.read_text())["bundle"]
    icons = bundle.get("icon", [])
    assert icons, (
        "bundle.icon is empty, so the bundlers ship an iconless application "
        "and nothing reports it"
    )

    missing = [name for name in icons
               if not (TAURI_CONFIG.parent / name).is_file()]
    assert not missing, f"bundle.icon names files that do not exist: {missing}"

    suffixes = {Path(name).suffix for name in icons}
    for required in (".icns", ".ico"):
        assert required in suffixes, (
            f"bundle.icon names no {required}; the "
            f"{'macOS' if required == '.icns' else 'Windows'} bundler needs one"
        )


def test_the_release_ships_no_updater_it_cannot_honour():
    """The release metadata and packaged updater capability remain consistent."""
    import sys

    sys.path.insert(0, str(ROOT / "scripts"))
    import prepare_native_release as release

    readable, published = release._updater_declarations()

    assert readable == [], (
        "an updater plugin is compiled in but nothing publishes a channel: "
        f"{readable}")
    assert published == [], (
        "an update channel would be published that no installed copy can read: "
        f"{published}")
    # And the step itself agrees, so a build that acquired half a channel fails
    # the release rather than only failing here.
    release.validate_update_channel()


def test_sidecar_build_refuses_a_missing_replay_source(monkeypatch, tmp_path):
    clone = tmp_path / 'clone'
    destination = clone / 'product/viva/desktop_bridge'
    destination.mkdir(parents=True)
    spec = destination / SIDECAR_SPEC.name
    shutil.copyfile(SIDECAR_SPEC, spec)
    # Supply every other declared byte; the missing replay authority must be
    # identified regardless of its position in the exact declaration list.
    data,_=_sidecar_analysis_data(monkeypatch,tmp_path)
    for source,_destination in data:
        source=Path(source)
        if source.suffix!='.py' or source.name=='replay.py': continue
        relative=source.relative_to(ROOT)
        target=clone/relative;target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,target)
    with pytest.raises(SystemExit, match='missing admission source replay.py'):
        _sidecar_analysis_data(monkeypatch, tmp_path, spec)


@pytest.mark.parametrize('relative',[
    'product/viva/ledger/scenarios.py','product/viva/tools/scenarios.py',
    'product/viva/answer_program/capability_fixture.py','product/viva/answer_program/admission_fixture.py',
    'product/viva/answer_program/admission.py','product/viva/answer_program/eval.py',
    'product/viva/ledger/movement_identity.py','product/viva/ledger/events.py','product/viva/ledger/postings.py',
    'product/viva/answer_program/execute.py','product/viva/tools/registry.py',
    'product/viva/ledger/projection/coverage.py','product/viva/read_store/documents.py',
    'product/viva/vault.py',
])
def test_each_added_or_changed_authority_is_mandatory_in_native_source_bundle(monkeypatch,tmp_path,relative):
    data,_=_sidecar_analysis_data(monkeypatch,tmp_path)
    clone=tmp_path/'candidate'
    for source,_destination in data:
        source=Path(source)
        if source.suffix!='.py':continue
        path=source.relative_to(ROOT)
        if str(path)==relative:continue
        target=clone/path;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
    target=clone/'product/viva/desktop_bridge'/SIDECAR_SPEC.name
    target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(SIDECAR_SPEC,target)
    with pytest.raises(SystemExit,match=f'missing admission source {Path(relative).name}'):
        _sidecar_analysis_data(monkeypatch,tmp_path,target)


def test_sidecar_work_directory_matches_installed_spec_namespace():
    import PyInstaller

    build_main = Path(PyInstaller.__file__).parent / "building/build_main.py"
    tree = ast.parse(build_main.read_text())
    namespace = next(node.value for node in ast.walk(tree)
                     if isinstance(node, ast.Assign) and
                     any(isinstance(target, ast.Name) and target.id == "spec_namespace"
                         for target in node.targets))
    keys = {key.value for key in namespace.keys if isinstance(key, ast.Constant)}
    assert "workpath" in keys and "WORKPATH" not in keys
    spec = ast.parse(SIDECAR_SPEC.read_text())
    names = {node.id for node in ast.walk(spec) if isinstance(node, ast.Name)}
    assert "workpath" in names and "WORKPATH" not in names
