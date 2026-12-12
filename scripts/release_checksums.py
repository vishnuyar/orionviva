#!/usr/bin/env python3
"""Write SHA256SUMS.txt for desktop release assets.

The manifest is the text form `sha256sum -c` reads: 64 lowercase hex digits,
two spaces, then the file name. Lines name the files a person downloads. The
script skips updater signatures, because the release workflow does not upload
them, and it refuses `latest.json`, because this application has no update
channel.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import sys
from pathlib import Path


ASSET_SUFFIXES = (
    ".app.tar.gz",
    ".AppImage.tar.gz",
    ".nsis.zip",
    ".msi.zip",
    ".dmg",
    ".deb",
    ".rpm",
    ".AppImage",
    ".msi",
    ".exe",
)
LINE_PATTERN = re.compile(r"^[0-9a-f]{64}  \S.*$")


def fail(message: str) -> None:
    raise SystemExit(f"release checksums: {message}")


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def checksum_line(digest: str, name: str) -> str:
    if "\n" in name or "\r" in name or name.startswith((" ", "-")) or "  " in name:
        fail(f"asset name cannot be written as a sha256sum line: {name!r}")
    line = f"{digest}  {name}"
    if not LINE_PATTERN.fullmatch(line):
        fail(f"refusing to write a checksum line sha256sum cannot check: {line!r}")
    return line


def parse_line(line: str) -> tuple[str, str]:
    if not LINE_PATTERN.fullmatch(line):
        fail(f"checksum line is not sha256sum form: {line!r}")
    digest, name = line.split("  ", 1)
    if "/" in name or "\\" in name:
        fail(f"checksum fragment names must be a single file name: {name!r}")
    return digest, name


def _reject_updater_manifest(path: Path) -> None:
    if path.name == "latest.json":
        fail("refusing to publish latest.json; this application has no update channel")


def bundle_assets(bundle_dir: Path) -> list[Path]:
    if not bundle_dir.is_dir():
        fail(f"bundle directory is missing: {bundle_dir}")
    chosen: list[Path] = []
    for path in sorted(bundle_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(bundle_dir)
        if any(part.endswith(".app") for part in relative.parts):
            continue
        _reject_updater_manifest(path)
        if path.name.endswith(".sig"):
            continue
        if any(path.name.endswith(suffix) for suffix in ASSET_SUFFIXES):
            chosen.append(path)
    if not chosen:
        fail(f"no installer files under {bundle_dir}")
    names = [path.name for path in chosen]
    if len(names) != len(set(names)):
        fail(f"duplicate installer names under {bundle_dir}")
    return chosen


def release_assets(directory: Path) -> list[tuple[str, Path]]:
    """Hash the files downloaded from a draft, under the names GitHub stored."""
    if not directory.is_dir():
        fail(f"release asset directory is missing: {directory}")
    chosen: list[tuple[str, Path]] = []
    for path in sorted(directory.rglob("*")):
        if not path.is_file():
            continue
        name = path.relative_to(directory).as_posix()
        if name == "SHA256SUMS.txt" or name.endswith("/SHA256SUMS.txt"):
            continue
        _reject_updater_manifest(path)
        chosen.append((name, path))
    if not chosen:
        fail("the draft release has no assets to hash")
    return chosen


def write_lines(output: Path, rows: list[tuple[str, str]]) -> None:
    ordered = sorted(rows, key=lambda item: item[1])
    names = [name for _digest, name in ordered]
    if len(names) != len(set(names)):
        fail("duplicate names in the checksum manifest")
    text = "".join(checksum_line(digest, name) + "\n" for digest, name in ordered)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(text, encoding="utf-8")


def hash_bundle(bundle_dir: Path, output: Path, copy_to: Path | None) -> None:
    assets = bundle_assets(bundle_dir)
    if copy_to is not None:
        copy_to.mkdir(parents=True, exist_ok=True)
        for path in assets:
            destination = copy_to / path.name
            if destination.exists():
                fail(f"installer copy already exists: {destination.name}")
            shutil.copy2(path, destination)
    write_lines(output, [(file_digest(path), path.name) for path in assets])


def hash_release(directory: Path, output: Path) -> None:
    rows = [(file_digest(path), name) for name, path in release_assets(directory)]
    write_lines(output, rows)


def merge_fragments(directory: Path, output: Path) -> None:
    fragments = sorted(directory.rglob("checksums-*.txt"))
    if not fragments:
        fail(f"no checksum fragments in {directory}")
    rows: list[tuple[str, str]] = []
    for fragment in fragments:
        if not fragment.name.endswith(".txt") or not fragment.name.startswith("checksums-"):
            fail(f"unexpected checksum fragment name: {fragment.name}")
        target = fragment.name[len("checksums-"):-len(".txt")]
        if not target:
            fail("checksum fragment is missing a target")
        for raw in fragment.read_text(encoding="utf-8").splitlines():
            if not raw.strip():
                continue
            digest, name = parse_line(raw)
            rows.append((digest, f"{target}__{name}"))
    if not rows:
        fail("checksum fragments were empty")
    write_lines(output, rows)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle-dir", type=Path)
    parser.add_argument("--directory", type=Path)
    parser.add_argument("--fragments", type=Path)
    parser.add_argument("--copy-to", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    selected = [args.bundle_dir, args.directory, args.fragments]
    if sum(path is not None for path in selected) != 1:
        fail("pass exactly one of --bundle-dir, --directory, or --fragments")
    if args.copy_to is not None and args.bundle_dir is None:
        fail("--copy-to is only valid with --bundle-dir")
    if args.bundle_dir is not None:
        hash_bundle(args.bundle_dir, args.output, args.copy_to)
    elif args.directory is not None:
        hash_release(args.directory, args.output)
    else:
        merge_fragments(args.fragments, args.output)
    print(f"release checksums: wrote {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
