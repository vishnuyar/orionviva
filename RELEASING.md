# Releasing OrionViva Desktop

Desktop releases are built by
[the release workflow](.github/workflows/release-desktop.yml) for the targets in
`desktop/src-tauri/release-targets.json`. The workflow creates a **draft**
GitHub Release; publication is a deliberate human step. The application has no
automatic update channel.

No release is published by merging this workflow. A release exists only after
a maintainer pushes a `v*` tag and then publishes the draft the workflow
opened. Until that happens, the installation guide is right to say there is
nothing to download.

## Before tagging

1. Choose a SemVer version and set the same value in:
   - `desktop/package.json`
   - `desktop/src-tauri/Cargo.toml`
   - `desktop/src-tauri/tauri.conf.json`
2. Run the full repository and desktop verification described in the package
   READMEs.
3. From `desktop/`, run `npm run release:validate`. This checks synchronized
   versions, the target matrix, tag shape when supplied, and the deliberate
   absence of a half-configured updater.
4. Review `desktop/src-tauri/release-targets.json`. It is the source of truth for
   supported runners, Rust targets, and bundle formats. Linux uses
   `ubuntu-22.04` and Windows uses `windows-latest`, the same runners as the
   Quality desktop jobs. Apple Silicon uses `macos-latest`. Intel macOS
   (`x86_64-apple-darwin`) uses `macos-15-intel`, because the sidecar is
   frozen from the host Python.
5. Confirm that no generated sidecar, release override, installer, signing
   certificate, key, posture file, or local vault is staged for commit.

The release tag must be exactly `v<VERSION>`, for example `v0.2.0`, and must
match the three metadata files. The workflow does not create or move that tag.

## Cutting a release

Do this from the reviewed commit on `main`, after the version files match the
tag you are about to push. The current metadata is `0.2.0`.

1. Optional dry run, which builds every target and writes `SHA256SUMS.txt` as a
   workflow artifact. It does not create a release or a tag. In GitHub:
   **Actions → Release Desktop → Run workflow**, branch `main`, leave **dry
   run** checked, and set **tag** to `v0.2.0` if you want the name checked.
   Read the notes artifact. If Apple and Windows secrets are unset, the notes
   say the macOS bundles are ad-hoc and the Windows installers are unsigned.
2. To sign instead, add the secrets below to the `native-release` environment
   **before** the tag push. Each platform is all-or-nothing. A partial set
   fails the job. Unset means an unsigned build, and the draft notes say that.
3. From a checkout of that exact commit:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

4. The tag push runs the workflow. It builds Linux x86_64 (AppImage and deb),
   Windows x86_64 (NSIS and MSI), and macOS arm64 and x86_64 (app and DMG).
   Each target runs the packaged sidecar and the lifecycle smoke check before
   the installer exists. When every target has succeeded, the workflow opens a
   draft release, attaches the installers and `SHA256SUMS.txt`, and replaces
   the placeholder note with the signing posture.
5. Review the draft. Do not publish a partial matrix. Publish it in the GitHub
   UI only after the checklist below. That publish is the first release users
   can download. Leave the tag where it is; do not move it onto new bytes.

A dispatch with dry run unchecked can attach a draft to a tag that **already
points at the checked-out commit**. It still does not create the tag. Pushing
the tag is the normal path.

## Release environment

The packaging job uses the GitHub environment named `native-release`. Create
it, and configure protection or required reviewers, before placing real
signing material there. If the environment does not exist, GitHub may create
it on the first run without protection rules.

Signing is honest:

- All Apple secrets set: the macOS jobs import the certificate and ask Tauri
  to sign and notarize. The draft notes say the secrets were set. They do not
  themselves prove the notarization ticket is stapled.
- No Apple secrets set: the macOS jobs build an ad-hoc bundle (codesign
  identity `-`). That is not a Developer ID and it is not notarized.
  Gatekeeper will warn. The notes say so.
- All Windows secrets and variables set: the Windows job imports the
  certificate and asks Tauri to Authenticode-sign.
- No Windows secrets set: the Windows installers are unsigned. SmartScreen
  will warn. The notes say so.
- Some but not all of either group: the job fails and names the missing
  variables. It does not invent a signature and it does not continue.
- Linux has no publisher signature. Checksums are the check.

`TAURI_SIGNING_PRIVATE_KEY` is optional. This application has no updater, and
the workflow sets `uploadUpdaterJson` and `uploadUpdaterSignatures` to false so
it does not upload `latest.json`. Setting the updater password without the key
fails the job. Leave both unset.

Repository/environment secrets used by the workflow:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- `APPLE_CERTIFICATE` (base64-encoded PKCS #12)
- `APPLE_CERTIFICATE_PASSWORD`
- `APPLE_KEYCHAIN_PASSWORD`
- `APPLE_ID`
- `APPLE_PASSWORD` (app-specific password)
- `APPLE_TEAM_ID`
- `WINDOWS_CERTIFICATE` (base64-encoded PFX)
- `WINDOWS_CERTIFICATE_PASSWORD`

Repository/environment variables:

- `ORIONVIVA_WINDOWS_CERTIFICATE_THUMBPRINT`
- `ORIONVIVA_WINDOWS_TIMESTAMP_URL` (absolute HTTPS URL)

`GITHUB_TOKEN` is supplied by GitHub Actions and is granted write access only in
the packaging and publish jobs. A dry run does not call the Releases API. Do
not copy signing secrets into `.env`, workflow logs, issue comments, artifacts,
or diagnostics.

## Build and validation performed by CI

For every declared target, the workflow:

1. validates metadata, the tag, and the signing posture (signed, unsigned, or
   checksum-only);
2. installs pinned workflow actions and project dependencies;
3. builds a target-native packaged Python sidecar;
4. verifies that the staged sidecar exists and reports its build identity;
5. runs the packaged sidecar, opens the sample vault, and reads the live
   surfaces before bundling;
6. imports the platform certificate only when that platform's signing posture
   is signed;
7. builds the native bundles;
8. writes `SHA256SUMS.txt` over the files actually attached to the draft (or,
   on a dry run, over the installer files from each target) and records the
   posture in the notes.

The matrix currently produces Linux x86_64 AppImage/deb, Windows x86_64
NSIS/MSI, and macOS arm64/x86_64 app/DMG bundles. Read the target file rather
than copying that list into automation.

`SHA256SUMS.txt` is the `sha256sum` text form: 64 lowercase hex digits, two
spaces, then the file name. From the directory that contains the downloaded
assets and that file:

```sh
sha256sum -c SHA256SUMS.txt
```

On macOS without `sha256sum`:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

On Windows PowerShell, hash each file and compare it with the matching line:

```powershell
Get-FileHash -Algorithm SHA256 -Path .\the-file-you-downloaded
```

A matching digest means the bytes match what the workflow uploaded. It does
not mean Apple or Microsoft signed the file. Read the draft's signing section
for that.

## Publish checklist

After pushing the matching tag, leave the release as a draft until all target
jobs complete and `SHA256SUMS.txt` is attached. Then:

- confirm every expected target and bundle is present once, and that
  `SHA256SUMS.txt` lists those files and no `latest.json`;
- inspect the workflow's packaged-sidecar validation for every target;
- read the signing section. If it says secrets were not set, the artifacts are
  unsigned or ad-hoc; do not describe them as notarized. If it says secrets
  were set, verify signatures with the platform's native tools before
  publishing;
- install on a clean representative machine, start offline, open the sample
  vault, exercise the main reads and one safe action, quit, reopen, and confirm
  the vault remains readable;
- confirm Trust shows the expected sidecar revision and says that no automatic
  update channel exists;
- scan release notes and generated assets for secrets, local paths, and user
  data;
- publish the draft only after the checks above are recorded.

Do not publish a partial matrix as a normal release. If a platform is
intentionally removed, change and review the target manifest first.

## Failure and rollback

- Before publication, delete or replace bad draft assets and rerun from a fixed
  commit with a new version/tag. Do not move an already published tag to new
  bytes.
- After publication, stop distribution by marking the release affected and
  removing compromised assets if necessary, then ship a new version. Preserve
  the advisory record.
- There is no in-app rollback. Keep the prior reviewed installer available when
  safe, and never instruct a user to delete or overwrite a vault as part of an
  application rollback.
- Vault export and restore write verified copies to new locations. They are
  recovery tools, not a substitute for testing schema compatibility or keeping
  independent backups.
- If signing material may have leaked, halt publication, rotate/revoke it at the
  issuing platform, replace the GitHub secret, and document the affected release
  privately before disclosure.

## Running platform checks without signing

The Quality workflow supports manual dispatch, pushes to `main`, `v*` tags,
and pull requests. Pull requests run the Python, surface, layer, denylist, and
Linux frontend checks. The macOS, Windows and Linux desktop matrix runs on
`main`, on `v*` tags, on manual dispatch, and on a pull request that carries
the `build-desktop` label. After the reviewed commit is available remotely,
select **Actions → Quality → Run workflow** and choose that exact branch.
This runs the existing macOS, Windows and Linux desktop matrix without
signing credentials or creating a release. Each target builds its packaged
sidecar, runs the sample reads and same-artifact lifecycle smoke, tests the
native host and builds a desktop bundle.
The JSON smoke reports are retained as `quality-sidecar-lifecycle-<runner>`
artifacts. Record the workflow run and commit alongside those reports.

Manual runs execute the denylist scan when the repository Actions secret
`DENYLIST` is set. Its value is the private pattern list, one regular
expression per line, `#` for comments — the same list as a local `.denylist`.
Do not commit it. A missing or empty secret skips the scan and records a
warning. That skip is not a clean result. Fork pull requests cannot receive
the secret, so they skip the scan the same way. A list that matches still
fails the job.
A successful Quality run proves the checks that executed on those runners; it
does not replace signed installer or native accessibility evidence. Dispatching
a workflow requires the reviewed changes to be pushed first and is separate
from local implementation or test execution.

## Executable checks before the clean-host walkthrough

Run the commands in this section with the project’s Python 3.12 environment
activated. The release job runs `scripts/validate_sidecar_lifecycle.py` before signing
and retains its JSON report as a workflow artifact. This smoke check copies the
packaged sidecar into a disposable application directory, creates the fictional
sample in a separate temporary profile, closes it, replaces the executable,
reopens the existing vault without permission to create it, removes application
bytes, and reinstalls. It checks unchanged encrypted ledger, authenticated head
and original-document bytes. The entire vault must survive application-directory
removal unchanged. Child processes receive a synthetic home and empty explicit
configuration, without inherited model credentials or proxy settings.

The CI run uses the same artifact for both positions and reports
`same-artifact-smoke`. It does not establish compatibility between releases.
For that narrower compatibility check, supply actual packaged sidecars from the
prior reviewed release and candidate, on their matching host. This runner
requires both artifacts to speak the reviewed protocol 2.1; older protocols need
a separately reviewed adapter before their compatibility can be claimed:

```sh
python scripts/validate_sidecar_lifecycle.py --baseline /path/to/prior-sidecar --candidate /path/to/candidate-sidecar --require-distinct --output sidecar-transition.json
```

The report binds both artifact hashes and all observed revisions. A refusal,
changed canonical data, failed reopen, or non-clean process exit fails the check.
Different artifact bytes alone do not prove different storage schemas were
exercised; record the two release versions with the report. This conservative
check rejects in-place canonical migrations and does not authorize them. It is
packaged-sidecar evidence, not native installation, UI launch, operating-system
uninstallation, or a guarantee that every historic vault can be downgraded.

Verify signed native artifacts on their matching host without launching them:

```sh
python scripts/verify_native_signature.py --artifact /path/to/OrionViva.app --expected-identity APPLE_TEAM_ID --output app-signature.json
python scripts/verify_native_signature.py --artifact /path/to/OrionViva.dmg --expected-identity APPLE_TEAM_ID --output dmg-signature.json
python scripts/verify_native_signature.py --artifact C:/artifacts/OrionViva.msi --expected-identity CERTIFICATE_THUMBPRINT --output msi-signature.json
```

For Windows NSIS, supply its `.exe` instead. The expected publisher identifier
must come from the reviewed release configuration, not from whichever artifact
was downloaded. macOS requires strict code-signature verification, the expected
team, Gatekeeper assessment and a valid stapled notarization ticket. Windows
requires native Authenticode validation and the expected signing certificate.
The JSON report binds the checked bytes and lists the commands' checks. The
script refuses unsupported platforms; there is no configured Linux publisher
signature policy to claim. Linux artifact hashes and trusted release provenance
remain separate checks. An unsigned or ad-hoc artifact fails this script; that
failure agrees with the draft notes and is not a checksum failure. These
reports are generated by commands, but are not signed attestations and must
not be accepted as proof merely because somebody supplied a JSON file saying
`passed`.

The real installer walkthrough still needs disposable OS accounts or machines
with no private vault, saved keychain entry, reader credentials or user profile.
Use both actual reviewed installers, preserve the sample vault outside the app
installation, and record native installation, offline launch, quit/reopen,
replacement with the candidate, rollback to the prior release, application
uninstallation and vault reopen after reinstall. Do not substitute deletion of a
temporary sidecar directory for the native uninstaller. Record unsupported
rollback honestly. Native keyboard and screen-reader checks also remain part of
that host walkthrough; the scripts above do not execute the GUI or turn missing
host observations into passing evidence.
