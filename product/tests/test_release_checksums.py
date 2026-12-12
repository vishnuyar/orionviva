"""Checksum manifests for desktop release assets."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest

from scripts import release_checksums as checksums


def _digest(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def test_bundle_checksums_skip_app_contents_and_updater_signatures(tmp_path: Path):
    bundle = tmp_path / "bundle"
    app = bundle / "macos" / "Synthetic.app" / "Contents"
    app.mkdir(parents=True)
    (app / "binary").write_bytes(b"not-the-download")
    dmg = bundle / "dmg" / "Synthetic_0.1.0_aarch64.dmg"
    dmg.parent.mkdir()
    dmg.write_bytes(b"synthetic-dmg")
    packed = bundle / "macos" / "Synthetic.app.tar.gz"
    packed.write_bytes(b"synthetic-tar")
    (bundle / "macos" / "Synthetic.app.tar.gz.sig").write_bytes(b"not-uploaded")
    output = tmp_path / "checksums-aarch64-apple-darwin.txt"

    checksums.hash_bundle(bundle, output, tmp_path / "copies")

    lines = output.read_text(encoding="utf-8").splitlines()
    assert lines == [
        f"{_digest(b'synthetic-tar')}  Synthetic.app.tar.gz",
        f"{_digest(b'synthetic-dmg')}  Synthetic_0.1.0_aarch64.dmg",
    ]
    copied = sorted(path.name for path in (tmp_path / "copies").iterdir())
    assert copied == ["Synthetic.app.tar.gz", "Synthetic_0.1.0_aarch64.dmg"]


def test_latest_json_is_refused(tmp_path: Path):
    bundle = tmp_path / "bundle" / "appimage"
    bundle.mkdir(parents=True)
    (bundle / "Synthetic.AppImage").write_bytes(b"synthetic")
    (bundle / "latest.json").write_text("{}\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="latest.json"):
        checksums.hash_bundle(tmp_path / "bundle", tmp_path / "sums.txt", None)


def test_release_download_hashes_asset_names_and_skips_the_manifest(tmp_path: Path):
    assets = tmp_path / "assets"
    assets.mkdir()
    payload = b"synthetic-installer"
    (assets / "Synthetic_0.1.0_amd64.deb").write_bytes(payload)
    (assets / "SHA256SUMS.txt").write_text("stale\n", encoding="utf-8")
    output = tmp_path / "SHA256SUMS.txt"

    checksums.hash_release(assets, output)

    assert output.read_text(encoding="utf-8") == (
        f"{_digest(payload)}  Synthetic_0.1.0_amd64.deb\n"
    )


def test_fragments_are_prefixed_by_target_and_duplicates_fail(tmp_path: Path):
    first = tmp_path / "fragments" / "one"
    second = tmp_path / "fragments" / "two"
    first.mkdir(parents=True)
    second.mkdir()
    digest = _digest(b"one")
    (first / "checksums-aarch64-apple-darwin.txt").write_text(
        f"{digest}  Synthetic.app.tar.gz\n", encoding="utf-8",
    )
    (second / "checksums-x86_64-apple-darwin.txt").write_text(
        f"{digest}  Synthetic.app.tar.gz\n", encoding="utf-8",
    )
    output = tmp_path / "SHA256SUMS.txt"

    checksums.merge_fragments(tmp_path / "fragments", output)

    text = output.read_text(encoding="utf-8")
    assert f"{digest}  aarch64-apple-darwin__Synthetic.app.tar.gz" in text
    assert f"{digest}  x86_64-apple-darwin__Synthetic.app.tar.gz" in text
    (second / "checksums-aarch64-apple-darwin.txt").write_text(
        f"{digest}  Synthetic.app.tar.gz\n", encoding="utf-8",
    )
    with pytest.raises(SystemExit, match="duplicate"):
        checksums.merge_fragments(tmp_path / "fragments", output)


def test_empty_bundle_does_not_write_a_manifest(tmp_path: Path):
    (tmp_path / "bundle").mkdir()
    output = tmp_path / "SHA256SUMS.txt"
    with pytest.raises(SystemExit, match="no installer"):
        checksums.hash_bundle(tmp_path / "bundle", output, None)
    assert not output.exists()


def test_cli_accepts_one_source(tmp_path: Path):
    with pytest.raises(SystemExit, match="exactly one"):
        checksums.main(["--output", str(tmp_path / "SHA256SUMS.txt")])
