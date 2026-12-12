#!/usr/bin/env python3
"""Build and stage the PyInstaller executable consumed by Tauri."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import NoReturn


ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ROOT / "product"
SPEC = PRODUCT / "viva" / "desktop_bridge" / "viva-desktop-bridge.spec"
SIDECAR_NAME = "viva-desktop-bridge"


def fail(message: str) -> "NoReturn":
    raise SystemExit(f"sidecar build: {message}")


def cryptography_extension() -> Path:
    import cryptography.hazmat.bindings._rust as rust_binding
    return Path(rust_binding.__file__)


def linked_openssl_libraries(extension: Path) -> list[str]:
    """Return dynamic OpenSSL entries reported by ``otool -L``."""
    try:
        listed = subprocess.run(
            ["otool", "-L", str(extension)],
            capture_output=True, text=True, check=False)
    except OSError as error:
        fail(f"otool could not read {extension.name}: {error}")
    if listed.returncode != 0:
        detail = (listed.stderr or listed.stdout or "").strip()
        fail(f"otool could not read {extension.name}: {detail or 'no output'}")
    return [
        line.strip() for line in listed.stdout.splitlines()
        if "libssl" in line or "libcrypto" in line
    ]


def assert_macos_cryptography_is_static() -> None:
    """Refuse a freeze that loads OpenSSL from outside the sidecar.

    Official macOS wheels statically link OpenSSL. There is no x86_64 wheel,
    so a source build that finds Homebrew links ``libssl`` dynamically.
    PyInstaller then resolves a different ``libssl``, and the sidecar dies
    on import.
    """
    if sys.platform != "darwin":
        return
    linked = linked_openssl_libraries(cryptography_extension())
    if not linked:
        return
    fail(
        "cryptography is dynamically linked to OpenSSL ("
        + "; ".join(linked)
        + "). Rebuild it with OPENSSL_STATIC=1 and OPENSSL_DIR set to the "
        "openssl prefix before freezing the sidecar."
    )


def require_sample_closure() -> None:
    """Stop when a present sample closure does not match its pin.

    The closure is produced by scripts/build_sample_snapshot.py and is not in
    git. Its pin stays "unbuilt" until that tool has run. Absence of that
    unbuilt closure is not an incompatible artifact: there is nothing to ship
    stale. A present closure that fails the pin, the member receipts, or the
    source digest still stops the build.
    """
    sys.path[:0] = [str(PRODUCT), str(ROOT/'core'), str(ROOT/'merchant')]
    from importlib.resources import files
    from viva.sample.instances import SampleBuildError
    from viva.sample.resources import SNAPSHOT_MANIFEST_SHA256, VERSION
    from viva.sample.snapshot import _metadata
    closure = files('viva').joinpath('sample_snapshots', VERSION)
    try:
        _metadata(closure)
    except SampleBuildError as error:
        absent = (not closure.joinpath('snapshot.json').is_file()
                  and not closure.joinpath('vault.zip').is_file())
        if (str(error) == 'prepared sample resource closure is missing'
                and absent and SNAPSHOT_MANIFEST_SHA256 == 'unbuilt'):
            print('sidecar build: prepared sample is unbuilt; packaging without '
                  f'sample_snapshots/{VERSION}', flush=True)
        else:
            raise


def build_revision() -> str:
    """Name the exact source state embedded in this packaged executable."""
    found = subprocess.run(
        ["git", "-C", str(ROOT), "rev-parse", "--short=12", "HEAD"],
        capture_output=True, text=True, check=False)
    revision = found.stdout.strip()
    if found.returncode or not revision.isalnum() or len(revision) < 7:
        fail("git could not establish the source revision for this build")
    dirty = subprocess.run(
        ["git", "-C", str(ROOT), "status", "--porcelain"],
        capture_output=True, text=True, check=False)
    if dirty.returncode:
        fail("git could not establish whether the source tree has changes")
    return f"{revision}+changes" if dirty.stdout.strip() else revision


def main() -> int:
    # Validate the interpreter that is running this build.
    if sys.version_info < (3, 11):
        fail("Python 3.11 or newer is required by the product runtime; "
             f"found {sys.version.split()[0]} ({sys.executable})")

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--target", help="Rust target triple used by Tauri")
    args = parser.parse_args()

    if not SPEC.is_file():
        fail(f"missing PyInstaller spec: {SPEC}")

    target = args.target or os.environ.get("TAURI_ENV_TARGET_TRIPLE")
    if not target:
        rustc = shutil.which("rustc")
        if not rustc:
            fail("a target triple is required via --target or TAURI_ENV_TARGET_TRIPLE; rustc is unavailable")
        result = subprocess.run([rustc, "-vV"], capture_output=True, text=True, check=False)
        if result.returncode:
            fail("rustc could not report its host target triple")
        target = next((line.split(":", 1)[1].strip() for line in result.stdout.splitlines() if line.startswith("host:")), None)
        if not target:
            fail("rustc did not report a host target triple")

    # A source change cannot silently ship an artifact built by different code.
    require_sample_closure()

    pyinstaller = [sys.executable, "-m", "PyInstaller"]
    check = subprocess.run(
        [*pyinstaller, "--version"], cwd=PRODUCT, capture_output=True, text=True, check=False
    )
    if check.returncode:
        fail(
            f"PyInstaller is unavailable for {sys.executable}; "
            "install product/requirements-sidecar-build.txt"
        )
    assert_macos_cryptography_is_static()

    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    for existing in output_dir.glob(f"{SIDECAR_NAME}-*"):
        if existing.is_file():
            existing.unlink()

    with tempfile.TemporaryDirectory(prefix="orionviva-sidecar-") as temporary:
        temporary_root = Path(temporary)
        revision_file = temporary_root / "REVISION"
        revision_file.write_text(build_revision() + "\n", encoding="utf-8")
        build_environment = dict(os.environ)
        build_environment["VIVA_BUILD_REVISION_FILE"] = str(revision_file)
        # A release build owns its cache just as it owns its work and dist
        # directories. A shared cache may belong to another sandbox or process;
        # `--clean` must not make that unrelated state part of this build.
        if not build_environment.get("PYINSTALLER_CONFIG_DIR", "").strip():
            build_environment["PYINSTALLER_CONFIG_DIR"] = str(
                temporary_root / "pyinstaller-config"
            )
        subprocess.run(
            [
                *pyinstaller,
                "--noconfirm",
                "--clean",
                "--distpath",
                str(temporary_root / "dist"),
                "--workpath",
                str(temporary_root / "work"),
                str(SPEC),
            ],
            cwd=PRODUCT,
            env=build_environment,
            check=True,
        )
        suffix = ".exe" if "windows" in target else ""
        built = temporary_root / "dist" / f"{SIDECAR_NAME}{suffix}"
        if not built.is_file():
            fail(f"PyInstaller did not produce {built}")
        staged = output_dir / f"{SIDECAR_NAME}-{target}{suffix}"
        shutil.copy2(built, staged)

    print(f"sidecar build: staged {staged}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
