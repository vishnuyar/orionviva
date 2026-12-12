#!/usr/bin/env python3
"""Validate native release inputs and generate the Tauri release override.

Apple and Windows builds are signed only when every secret for that platform
is present. When none of them are present, the override stays unsigned and the
posture says so. A partial set fails. This script never writes a secret value
and never invents a publisher identity.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, NoReturn
from urllib.parse import urlparse

try:
    import tomllib
except ModuleNotFoundError:
    raise SystemExit("native release: Python 3.11 or newer is required") from None


ROOT = Path(__file__).resolve().parents[1]
DESKTOP = ROOT / "desktop"
TAURI_ROOT = DESKTOP / "src-tauri"
TAURI_CONFIG = TAURI_ROOT / "tauri.conf.json"
PACKAGE_CONFIG = DESKTOP / "package.json"
CARGO_CONFIG = TAURI_ROOT / "Cargo.toml"
TARGETS_CONFIG = TAURI_ROOT / "release-targets.json"
DEFAULT_OUTPUT = TAURI_ROOT / "tauri.release.generated.json"
SIDECAR_NAME = "viva-desktop-bridge"
VERSION_PATTERN = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$")
POSTURE_SCHEMA = "desktop-signing-posture-v1"
# Ad-hoc codesign identity. This is not a Developer ID and not a notarization.
AD_HOC_SIGNING_IDENTITY = "-"

APPLE_SIGNING = (
    "APPLE_CERTIFICATE",
    "APPLE_CERTIFICATE_PASSWORD",
    "APPLE_KEYCHAIN_PASSWORD",
    "APPLE_ID",
    "APPLE_PASSWORD",
    "APPLE_TEAM_ID",
)
WINDOWS_SIGNING = (
    "WINDOWS_CERTIFICATE",
    "WINDOWS_CERTIFICATE_PASSWORD",
    "ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT",
    "ORIONVIVA_WINDOWS_TIMESTAMP_URL",
)
UPDATER_SIGNING = (
    "TAURI_SIGNING_PRIVATE_KEY",
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
)
PLATFORM_SIGNING = {"macos": APPLE_SIGNING, "windows": WINDOWS_SIGNING, "linux": ()}
ALLOWED_MODES = {
    "macos": {"signed", "unsigned"},
    "windows": {"signed", "unsigned"},
    "linux": {"checksum-only"},
}


def fail(message: str) -> NoReturn:
    raise SystemExit(f"native release: {message}")


def read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        fail(f"cannot read {path.relative_to(ROOT)}: {error}")
    if not isinstance(value, dict):
        fail(f"{path.relative_to(ROOT)} must contain a JSON object")
    return value


def read_cargo_version() -> str:
    try:
        value = tomllib.loads(CARGO_CONFIG.read_text(encoding="utf-8"))
        version = value["package"]["version"]
    except (OSError, tomllib.TOMLDecodeError, KeyError, TypeError) as error:
        fail(f"cannot read desktop/src-tauri/Cargo.toml package version: {error}")
    if not isinstance(version, str):
        fail("desktop/src-tauri/Cargo.toml package version must be a string")
    return version


def validate_versions() -> str:
    versions = {
        "desktop/package.json": read_json(PACKAGE_CONFIG).get("version"),
        "desktop/src-tauri/tauri.conf.json": read_json(TAURI_CONFIG).get("version"),
        "desktop/src-tauri/Cargo.toml": read_cargo_version(),
    }
    if any(not isinstance(version, str) for version in versions.values()):
        fail("all desktop package metadata files must declare a string version")
    distinct = set(versions.values())
    if len(distinct) != 1:
        detail = ", ".join(f"{path}={version}" for path, version in versions.items())
        fail(f"desktop versions are not synchronized: {detail}")
    version = next(iter(distinct))
    if not VERSION_PATTERN.fullmatch(version):
        fail(f"desktop version is not release-compatible: {version}")
    return version


def load_targets() -> dict[str, dict[str, str]]:
    entries = read_json(TARGETS_CONFIG).get("include")
    if not isinstance(entries, list) or not entries:
        fail("desktop/src-tauri/release-targets.json must contain a non-empty include list")

    targets: dict[str, dict[str, str]] = {}
    required = {"name", "runner", "platform", "target", "bundles"}
    supported_platforms = {"linux", "windows", "macos"}
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict) or not required.issubset(entry):
            fail(f"release target entry {index} is missing required string fields")
        if any(not isinstance(entry[key], str) or not entry[key] for key in required):
            fail(f"release target entry {index} contains an empty or non-string field")
        target = entry["target"]
        if target in targets:
            fail(f"duplicate release target: {target}")
        if entry["platform"] not in supported_platforms:
            fail(f"unsupported release platform: {entry['platform']}")
        targets[target] = {key: entry[key] for key in required}
    return targets


def environment_values(names: tuple[str, ...]) -> dict[str, str]:
    return {name: os.environ.get(name, "").strip() for name in names}


def validate_https_url(name: str, endpoint: str) -> None:
    parsed = urlparse(endpoint)
    if parsed.scheme != "https" or not parsed.netloc:
        fail(f"{name} must be an absolute HTTPS URL")
    if parsed.username or parsed.password or parsed.fragment:
        fail(f"{name} cannot contain credentials or a fragment")


def normalize_windows_thumbprint(value: str) -> str:
    thumbprint = re.sub(r"\s+", "", value).upper()
    if not re.fullmatch(r"[0-9A-F]{40}", thumbprint):
        fail("ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT must be a 40-digit SHA-1 thumbprint")
    return thumbprint


def expected_tag(version: str) -> str:
    return f"v{version}"


def resolve_release_request(version: str) -> tuple[str, bool]:
    """Return the tag this version would use, and whether this run is a dry run.

    An empty tag is allowed for a local metadata check and for a dry run. A
    publishing run must name ``v<version>``. The workflow does not create that
    tag; the maintainer pushes it first.
    """
    tag = expected_tag(version)
    supplied = os.environ.get("ORIONVIVA_RELEASE_TAG", "").strip()
    dry_raw = os.environ.get("ORIONVIVA_RELEASE_DRY_RUN", "").strip().lower()
    if dry_raw not in {"", "true", "false"}:
        fail("ORIONVIVA_RELEASE_DRY_RUN must be true or false when it is set")
    if supplied and supplied != tag:
        fail(f"release tag {supplied!r} does not match {tag}")
    if dry_raw == "false" and supplied != tag:
        fail(
            f"a publishing run needs the existing tag {tag}. "
            "This workflow does not create or move tags."
        )
    return tag, dry_raw == "true"


def sidecar_path(target: str) -> Path:
    suffix = ".exe" if "windows" in target else ""
    return TAURI_ROOT / "binaries" / f"{SIDECAR_NAME}-{target}{suffix}"


# What names an update channel, on each side of the application. The left half
# is what would let an installed copy read one; the right half is what would
# publish one. This is a list rather than a search for the word "update",
# because the word appears in prose and these are the declarations that decide.
UPDATER_CRATES = ("tauri-plugin-updater",)
UPDATER_CONFIG_KEYS = ("updater", "createUpdaterArtifacts", "pubkey")


def _updater_declarations() -> tuple[list[str], list[str]]:
    """What this build declares about an update channel, on each side.

    Returns what would let an installed copy read one, and what would publish
    one. Read rather than assumed: the day somebody adds either, this says so
    instead of the release quietly acquiring half a channel."""
    cargo = CARGO_CONFIG.read_text(encoding="utf-8")
    readable = [crate for crate in UPDATER_CRATES if crate in cargo]
    configured = json.dumps(read_json(TAURI_CONFIG))
    published = [key for key in UPDATER_CONFIG_KEYS if f'"{key}"' in configured]
    return readable, published


def validate_update_channel() -> None:
    """Ship installers, or ship an updater; never the signature of one without
    the other.

    A signed update manifest beside installers no copy can read would advertise
    a channel that does not exist — a promise on the release page the binary
    cannot keep. And an updater compiled in with nothing published would have
    an installed copy asking a channel nobody publishes.

    This is also the pair that keeps the sentence a person reads true: the
    lifecycle read tells them this copy does not check for updates and cannot
    install one, and that sentence stops being true the moment either half of
    this appears. So it fails here rather than there."""
    readable, published = _updater_declarations()
    if readable and not published:
        fail("an updater plugin is compiled in but nothing publishes a channel: "
             + ", ".join(readable))
    if published and not readable:
        fail("an update channel would be published that no installed copy can "
             "read: " + ", ".join(published))
    if readable and published:
        fail("this build declares an update channel, and the sentence the "
             "product shows a person says there is none; change both or "
             "neither: " + ", ".join(readable + published))


def classify_updater() -> tuple[str, str]:
    """Say whether updater key material is present, without returning its value."""
    values = environment_values(UPDATER_SIGNING)
    key = bool(values["TAURI_SIGNING_PRIVATE_KEY"])
    password = bool(values["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"])
    if not key and password:
        fail(
            "TAURI_SIGNING_PRIVATE_KEY_PASSWORD is set but "
            "TAURI_SIGNING_PRIVATE_KEY is not. Refusing to invent an updater "
            "key. Unset both; this application publishes no update channel."
        )
    if key:
        return "present", (
            "TAURI_SIGNING_PRIVATE_KEY is set. This application still has no "
            "update channel, and the workflow does not upload latest.json or "
            "updater signatures."
        )
    return "absent", (
        "TAURI_SIGNING_PRIVATE_KEY is not set. No updater signature is "
        "produced. This application has no update channel."
    )


def _unsigned_summary(platform: str) -> str:
    if platform == "macos":
        return (
            "Apple signing secrets are not set. This macOS bundle is ad-hoc "
            f'signed with identity "{AD_HOC_SIGNING_IDENTITY}". It is not a '
            "Developer ID build and it is not notarized. Gatekeeper will not "
            "treat it as a notarized app. Verify SHA256SUMS.txt before opening it."
        )
    if platform == "windows":
        return (
            "Windows signing secrets are not set. This installer has no "
            "Authenticode signature. SmartScreen will warn. Verify "
            "SHA256SUMS.txt before running it."
        )
    return (
        "Linux has no configured publisher signature. Verify SHA256SUMS.txt. "
        "A matching checksum means the file matches this workflow's upload. "
        "It does not mean another vendor signed the file."
    )


def _signed_summary(platform: str) -> str:
    if platform == "macos":
        return (
            "Apple signing and notarization secrets were set. The workflow "
            "imports that certificate and asks Tauri to sign and notarize. "
            "This note does not prove the ticket is stapled; confirm with "
            "scripts/verify_native_signature.py before publishing the draft. "
            "Also verify SHA256SUMS.txt."
        )
    return (
        "Windows Authenticode secrets were set. The workflow imports that "
        "certificate and asks Tauri to sign the installer. Confirm with "
        "scripts/verify_native_signature.py before publishing the draft. "
        "Also verify SHA256SUMS.txt."
    )


def classify_platform(platform: str) -> tuple[str, dict[str, str], str]:
    """Classify one platform as signed, unsigned, or checksum-only.

    The returned dictionary holds secret values for the release override. The
    summary is safe to print and to store. Callers must not write the
    dictionary into notes, logs, or artifacts.
    """
    if platform not in PLATFORM_SIGNING:
        fail(f"unsupported release platform: {platform}")
    names = PLATFORM_SIGNING[platform]
    if not names:
        return "checksum-only", {}, _unsigned_summary(platform)
    values = environment_values(names)
    missing = [name for name, value in values.items() if not value]
    label = "Apple" if platform == "macos" else "Windows"
    if not missing:
        if platform == "windows":
            validate_https_url(
                "ORIONVIVA_WINDOWS_TIMESTAMP_URL",
                values["ORIONVIVA_WINDOWS_TIMESTAMP_URL"],
            )
            values["ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT"] = (
                normalize_windows_thumbprint(
                    values["ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT"]
                )
            )
        return "signed", values, _signed_summary(platform)
    if len(missing) == len(names):
        return "unsigned", {}, _unsigned_summary(platform)
    fail(
        f"{label} signing is only partly configured. Set all of these or none "
        f"of them: {', '.join(missing)}. Refusing to build a half-signed "
        "artifact or to invent a signature."
    )


PRIVATE_OVERRIDE_FIELDS = (
    "APPLE_CERTIFICATE",
    "APPLE_CERTIFICATE_PASSWORD",
    "APPLE_KEYCHAIN_PASSWORD",
    "APPLE_ID",
    "APPLE_PASSWORD",
    "APPLE_TEAM_ID",
    "WINDOWS_CERTIFICATE",
    "WINDOWS_CERTIFICATE_PASSWORD",
    "TAURI_SIGNING_PRIVATE_KEY",
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
)


def _string_values(value: Any) -> set[str]:
    if isinstance(value, str):
        return {value}
    if isinstance(value, dict):
        found: set[str] = set()
        for child in value.values():
            found.update(_string_values(child))
        return found
    if isinstance(value, list):
        found = set()
        for child in value:
            found.update(_string_values(child))
        return found
    return set()


def release_override(platform: str, values: dict[str, str]) -> dict[str, Any]:
    # No updater artifacts, and `validate_update_channel` is what holds it:
    # the application has no updater plugin compiled into it, so a signed
    # `latest.json` beside the installers would advertise a channel that no
    # installed copy can read.
    bundle: dict[str, Any] = {}
    if platform == "macos" and not values.get("APPLE_CERTIFICATE"):
        bundle["macOS"] = {"signingIdentity": AD_HOC_SIGNING_IDENTITY}
    if platform == "windows" and values.get("ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT"):
        bundle["windows"] = {
            "certificateThumbprint": values["ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT"],
            "digestAlgorithm": "sha256",
            "timestampUrl": values["ORIONVIVA_WINDOWS_TIMESTAMP_URL"],
        }
    return {"bundle": bundle}


def posture_document(
    target: dict[str, str],
    mode: str,
    summary: str,
    updater: str,
    updater_summary: str,
) -> dict[str, str]:
    return {
        "schema": POSTURE_SCHEMA,
        "target": target["target"],
        "platform": target["platform"],
        "name": target["name"],
        "mode": mode,
        "summary": summary,
        "updater": updater,
        "updater_summary": updater_summary,
    }


def write_github_output(fields: dict[str, str]) -> None:
    path = os.environ.get("GITHUB_OUTPUT", "").strip()
    if not path:
        fail("GITHUB_OUTPUT is not set")
    with open(path, "a", encoding="utf-8") as handle:
        for key, value in fields.items():
            if not re.fullmatch(r"[A-Za-z0-9_-]+", key) or "\n" in value:
                fail(f"refusing to write an unsafe GitHub output field: {key}")
            handle.write(f"{key}={value}\n")


def _read_posture_file(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        fail(f"cannot read signing posture {path.name}: {error}")
    if not isinstance(value, dict):
        fail(f"signing posture {path.name} must be a JSON object")
    required = {
        "schema", "target", "platform", "name", "mode", "summary",
        "updater", "updater_summary",
    }
    if not required.issubset(value) or value.get("schema") != POSTURE_SCHEMA:
        fail(f"signing posture {path.name} does not match {POSTURE_SCHEMA}")
    platform = value["platform"]
    mode = value["mode"]
    if platform not in ALLOWED_MODES or mode not in ALLOWED_MODES[platform]:
        fail(f"signing posture {path.name} has platform {platform!r} and mode {mode!r}")
    if value["updater"] not in {"present", "absent"}:
        fail(f"signing posture {path.name} has an unknown updater state")
    for key in ("summary", "updater_summary", "name", "target"):
        if not isinstance(value[key], str) or not value[key].strip():
            fail(f"signing posture {path.name} is missing {key}")
    return value


def load_postures(directory: Path) -> list[dict[str, Any]]:
    targets = load_targets()
    found: dict[str, dict[str, Any]] = {}
    if not directory.is_dir():
        fail(f"signing posture directory is missing: {directory}")
    for path in sorted(directory.rglob("*.json")):
        document = _read_posture_file(path)
        target = document["target"]
        expected = targets.get(target)
        if expected is None:
            fail(f"signing posture names an unknown target: {target}")
        if document["platform"] != expected["platform"] or document["name"] != expected["name"]:
            fail(f"signing posture for {target} does not match release-targets.json")
        if target in found:
            fail(f"duplicate signing posture for {target}")
        found[target] = document
    missing = [target for target in targets if target not in found]
    if missing:
        fail("signing posture missing for: " + ", ".join(missing))
    updater_states = {document["updater"] for document in found.values()}
    if len(updater_states) != 1:
        fail("signing postures disagree about the updater key")
    for platform in ("macos", "windows", "linux"):
        modes = {document["mode"] for document in found.values()
                 if document["platform"] == platform}
        if len(modes) > 1:
            fail(f"{platform} targets disagree on signing posture")
    return [found[target] for target in targets]


def _checksum_instructions(dry_run: bool) -> str:
    if dry_run:
        return (
            "This was a dry run. No GitHub Release was created and no tag was "
            "created. Each checksum line is `<sha256>  <rust-target>__<filename>` "
            "for an installer in that job's bundle directory. A later tag push "
            "re-hashes the files attached to the draft, under the names GitHub "
            "gives those assets.\n"
        )
    return (
            "SHA256SUMS.txt lists every file attached to this draft, in "
            "`sha256sum` form: 64 hexadecimal digits, two spaces, then the "
            "release asset's file name.\n\n"
            "Linux, and macOS when `sha256sum` is installed:\n\n"
            "```sh\nsha256sum -c SHA256SUMS.txt\n```\n\n"
            "macOS without `sha256sum`:\n\n"
            "```sh\nshasum -a 256 -c SHA256SUMS.txt\n```\n\n"
            "Windows PowerShell, for each downloaded file, compared with the "
            "matching line:\n\n"
            "```powershell\nGet-FileHash -Algorithm SHA256 -Path .\\the-file-you-downloaded\n```\n\n"
            "A matching digest means the file is the one this workflow uploaded. "
            "It does not mean Apple or Microsoft signed it.\n"
        )


def _one_mode(postures: list[dict[str, Any]], platform: str) -> str:
    modes = {item["mode"] for item in postures if item["platform"] == platform}
    if len(modes) != 1:
        fail(f"{platform} signing posture is missing or inconsistent")
    return modes.pop()


def _secret_instructions(postures: list[dict[str, Any]]) -> str:
    macos = _one_mode(postures, "macos")
    windows = _one_mode(postures, "windows")
    lines = [
        "Put these on the `native-release` GitHub environment, or as repository "
        "secrets and variables. Set every name in a group, or none of them. A "
        "partial group fails the workflow. Do not commit the values.",
        "",
        "Apple, all or none. This run: " + (
            "the secrets were set." if macos == "signed" else "the secrets were not set."
        ),
        "- `APPLE_CERTIFICATE` (base64-encoded PKCS #12)",
        "- `APPLE_CERTIFICATE_PASSWORD`",
        "- `APPLE_KEYCHAIN_PASSWORD`",
        "- `APPLE_ID`",
        "- `APPLE_PASSWORD` (app-specific password)",
        "- `APPLE_TEAM_ID`",
        "",
        "Windows, all or none. This run: " + (
            "the secrets and variables were set." if windows == "signed"
            else "the secrets and variables were not set."
        ),
        "- `WINDOWS_CERTIFICATE` (base64-encoded PFX)",
        "- `WINDOWS_CERTIFICATE_PASSWORD`",
        "- variable `ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT`",
        "- variable `ORIONVIVA_WINDOWS_TIMESTAMP_URL` (absolute HTTPS URL)",
        "",
        "Leave `TAURI_SIGNING_PRIVATE_KEY` unset unless a future change adds an "
        "update channel. Setting the password without the key fails the run. "
        "This application does not upload `latest.json`.",
    ]
    return "\n".join(lines) + "\n"


def render_release_notes(version: str, postures: list[dict[str, Any]], *, dry_run: bool) -> str:
    """Release notes a person can check. They quote posture summaries, not secrets."""
    heading = f"# OrionViva Desktop v{version}"
    if dry_run:
        heading += " (dry run)"
    opening = (
        "Draft for review. Nothing here is a published release until a "
        "maintainer publishes the draft. This application has no automatic "
        "update channel. Installing another copy does not replace the vault; "
        "keep the vault folder and its vaultphrase."
    )
    if dry_run:
        opening = (
            "Dry run for review. No GitHub Release was created and no tag was "
            "created. This application has no automatic update channel."
        )
    signing = "\n".join(
        f"- **{item['name']}** (`{item['target']}`): {item['summary']}"
        for item in postures
    )
    updater = postures[0]["updater_summary"]
    parts = [
        heading,
        "",
        opening,
        "",
        "## Signing",
        "",
        signing,
        "",
        updater,
        "",
        "## Checksums",
        "",
        _checksum_instructions(dry_run),
        "## Secrets for a later signed build",
        "",
        _secret_instructions(postures),
        "## What this workflow checked",
        "",
        "Before building installers, each target started the packaged sidecar, "
        "opened the sample vault, and read the live surfaces. That check is "
        "not a clean-machine install, and it is not "
        "`scripts/verify_native_signature.py`. Leave a real draft unpublished "
        "until those remaining checks are recorded. The steps are in RELEASING.md.",
        "",
    ]
    return "\n".join(parts)


def _contained_output(path: Path) -> Path:
    output = path.resolve()
    if output != DEFAULT_OUTPUT.resolve() and ROOT not in output.parents:
        fail("release override output must stay inside the repository")
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", help="Rust target triple from release-targets.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--metadata-only", action="store_true")
    parser.add_argument("--check-sidecar", action="store_true")
    parser.add_argument("--posture-output", type=Path)
    parser.add_argument("--github-output", action="store_true")
    parser.add_argument("--release-notes", type=Path)
    parser.add_argument("--posture-dir", type=Path)
    args = parser.parse_args(argv)

    version = validate_versions()
    targets = load_targets()
    tag, dry_run = resolve_release_request(version)
    validate_update_channel()
    if args.github_output and os.environ.get("ORIONVIVA_RELEASE_DRY_RUN", "").strip().lower() not in {
        "true", "false",
    }:
        fail("ORIONVIVA_RELEASE_DRY_RUN must be true or false for --github-output")

    if args.release_notes:
        if args.posture_dir is None:
            fail("--posture-dir is required with --release-notes")
        notes = render_release_notes(version, load_postures(args.posture_dir), dry_run=dry_run)
        args.release_notes.write_text(notes, encoding="utf-8")
        print(f"native release: wrote notes for {version}")
        return 0
    if args.metadata_only:
        if args.github_output:
            write_github_output({
                "version": version,
                "tag": tag,
                "dry_run": "true" if dry_run else "false",
            })
        state = "dry run" if dry_run else "publishing run" if os.environ.get(
            "ORIONVIVA_RELEASE_DRY_RUN", ""
        ).strip() else "metadata check"
        print(
            f"native release: metadata valid for {version} ({len(targets)} targets, "
            f"tag {tag}, {state}), and no update channel is declared on either side"
        )
        return 0
    if not args.target:
        fail("--target is required unless --metadata-only is used")
    if args.target not in targets:
        fail(f"unsupported target {args.target!r}; expected one of {', '.join(sorted(targets))}")

    target = targets[args.target]
    mode, values, summary = classify_platform(target["platform"])
    updater, updater_summary = classify_updater()
    posture = posture_document(target, mode, summary, updater, updater_summary)
    if args.check_sidecar and not sidecar_path(args.target).is_file():
        fail(f"staged sidecar is missing: {sidecar_path(args.target).relative_to(ROOT)}")

    output = _contained_output(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    override = release_override(target["platform"], values)
    written = _string_values(override)
    for name in PRIVATE_OVERRIDE_FIELDS:
        secret = values.get(name, "")
        if secret and secret in written:
            fail("refusing to write a signing secret into the release override")
    output.write_text(json.dumps(override, indent=2) + "\n", encoding="utf-8")
    if args.posture_output:
        args.posture_output.parent.mkdir(parents=True, exist_ok=True)
        args.posture_output.write_text(json.dumps(posture, indent=2) + "\n", encoding="utf-8")
    if args.github_output:
        write_github_output({"mode": mode})
    print(f"native release: {summary}")
    print(f"native release: {updater_summary}")
    print(
        f"native release: prepared {target['name']} for {version} at "
        f"{output.relative_to(ROOT)} ({mode})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
