# Installing OrionViva

OrionViva is an early desktop application for macOS, Windows, and Linux. The
desktop interface and its Python financial engine are packaged together; an end
user does not install Python or Node.js separately when using a release build.

## Install a published build

Download the installer for your platform from
[GitHub Releases](https://github.com/vishnuyar/orionviva/releases). Use only an
artifact attached to the intended release and verify its
published signature when signing information is available.

### macOS

1. Download the DMG matching your Mac: Apple silicon (`aarch64`) or Intel
   (`x86_64`).
2. Open the DMG and move OrionViva to Applications.
3. Launch OrionViva from Applications.
4. Complete any macOS trust prompt for the signed application.

OrionViva uses macOS Keychain to protect the default vault's directory and
vaultphrase. macOS may ask for permission to use that credential. Denying
access does not alter the vault, but automatic opening will not work until the
credential can be accessed or is replaced by opening the vault again.

### Windows

1. Download the published NSIS (`.exe`) or MSI installer.
2. Run the installer and review the publisher information shown by Windows.
3. Launch OrionViva from the Start menu.

OrionViva uses Windows Credential Manager to protect the default vault's
directory and vaultphrase. The credential belongs to the signed-in Windows
user. A different Windows account must unlock the vault separately.

### Linux

Published Linux builds are provided as AppImage and Debian packages. The
current automatic protected-credential implementation targets macOS Keychain
and Windows Credential Manager; Linux builds require the vaultphrase after an
application restart.

For an AppImage, mark the downloaded file executable and run it. For a Debian
package, install it with the package-management tool approved for the machine.
Required WebKit and desktop libraries vary by distribution.

## Browser option

Builds containing **Open in browser** can serve the interface to your default
browser on the same computer. Launch OrionViva, then choose that action. The app
must keep running; no separate Python, Node.js or web server setup is required
for an installed build. Older published installers may not contain this feature.
See [usage](usage-guide.md) for creating/opening vaults and ending browser access.

Only one instance of this build runs per operating-system user. Use the existing
app if a second launch reports that OrionViva is already running.

## First launch

The welcome screen offers three entry points:

- **Try sample data** to explore invented records before adding your own.
- **Set up my vault** to choose a folder and vaultphrase for a new encrypted vault.
- **Open existing vault** to select a vault folder and enter its vaultphrase.

Folder and vaultphrase fields appear after a private-vault choice. The setup
form retains an explicit creation choice; choosing a folder alone never creates
a vault. Protection and device-credential details are expandable beside it.

Creating a vault is never inferred from a missing folder. Select **Make a new
vault in that folder** before using **Make and open vault**.

Keep an independent record of the vaultphrase. Keychain or Credential Manager
provides automatic opening on one device; it is not a portable recovery method.

If you have an encrypted backup rather than a vault folder, choose **Restore
a backup** on welcome. Restore into an empty folder with the backup's
passphrase, then explicitly open the recovered vault. See the
[recovery instructions](usage-guide.md#close-switch-export-and-restore).

## Build from source

Maintainers need:

- Git.
- Python 3.12. The packages allow 3.11 or newer; development and CI use 3.12,
  the interpreter the pinned SQLCipher wheels are built for.
- Node.js and npm.
- Rust and Cargo.
- The [platform dependencies required by Tauri 2](https://v2.tauri.app/start/prerequisites/).

Clone the repository, then from its root create the Python environment:

```sh
uv sync --group dev
uv pip install --python .venv --reinstall --only-binary=:all: --require-hashes --no-deps -r product/requirements-sqlcipher-wheels.txt
uv pip install --python .venv -r product/requirements-sidecar-build.txt
```

The current prepared-sample implementation checks a complete, compatible
synthetic snapshot before treating the sidecar as a sample build. Finish source
changes, then build and pin that artifact using
[the prepared-sample instructions](prepared-sample.md). Packaging rejects a
present snapshot that is missing a member or does not match the pin and the
current sources. While the pin is still `unbuilt` and those files are absent,
packaging continues without them and the packaged checks say the sample was
not opened. That is not a sample pass. Complete artifact and installed-host
verification remain outstanding in the
[import implementation plan](import-performance-plan.md); these instructions do
not establish a verified release build.

Install desktop dependencies and build the complete native application:

```sh
cd desktop
npm ci
npm run desktop:build
```

The native build first creates the frontend and packaged Python sidecar, then
asks Tauri to produce the platform bundle. Output is written under
`desktop/src-tauri/target/release/bundle/`.

The sidecar includes the exact source files authenticated by runtime admission
alongside their bytecode. These cover the intent/capability builders, registered
numerical reads and reused measurement/projection authorities, source-context
facade, numerical envelopes and binding/rendering route, compiler, runtime,
replay and model adapter. The source map in the sidecar specification and its
owning parity test are the exact inventory. A missing required source stops the
build; changed source invalidates the measured answering profile. The
prepared-sample compatibility check separately includes package source files
shipped with the sidecar; that broader resource set does not widen the
answering-admission source inventory. A generated
manifest covers the current strict 60-entry inventory, including net worth,
accounting, SQL Overview and surface Overview authorities. The earlier
qualification005 package had 56 entries; its original record remains unchanged.
Surface Overview is an explicit source-only resource: admission hashes its raw
bytes without importing or executing the surface module. Its fixed canonical
regular-file path derives from the already authenticated intents source; strict
resolution rejects missing, symlinked or escaping resources. On a frozen host,
the regular canonical manifest must retain all 60 entries and the exact
`viva.surface.overview` to `viva/surface/overview.py` mapping. Verification of
this bounded architecture correction remains pending.

The sidecar source-inspection hook
runs immediately after PyInstaller's built-in inspection hook and recognizes
the exact `PyiFrozenImporter` loader for mapped modules. It checks module and
package identity, extraction-root containment and readable raw source resources
before returning their `.py` paths; unrelated inspection delegates unchanged.
Packaging-only repairs require equality of all 13 admission contracts, complete
artifact provenance and explicit owner acceptance. The current net-worth and
Overview source changes require fresh exact-candidate qualification; original
qualification005 does not admit changed valuation bytes.

For frontend-only development:

```sh
cd desktop
npm run dev
```

This browser-facing development view does not provide the native file picker,
protected credential store, or packaged sidecar boundary. Use a native build
before accepting platform behavior.

## Optional model configuration

OrionViva can keep documents local without a model provider, but documents that
require model reading will wait. To enable a provider, configure it through
**Trust & settings** and confirm the proposed change. Never place provider API
keys in source control, issue reports, screenshots, or diagnostics.

Repository developers can use `.env.example` as the reference for environment-
based engine configuration. Copy only required values into a git-ignored
`.env`, and provide API keys through the named environment variable.

## Updating and uninstalling

OrionViva currently has no automatic update channel. Install a newer reviewed
release using its platform installer. Updating the application must not require
deleting or replacing the vault.

Before uninstalling, keep the vault directory and vaultphrase if the data must
remain accessible. Removing the application does not make a copied vault
decryptable without its vaultphrase. Removing a saved Keychain or Credential
Manager entry disables automatic opening but does not delete the vault.

## Troubleshooting

- **No window appears:** confirm the installed application is running, then
  quit it completely and relaunch. Record the platform and application version
  before reporting the defect.
- **The default vault stays locked:** enter its vaultphrase again. A successful
  open replaces the protected credential for that vault on this device.
- **The vault is absent:** verify the selected folder. OrionViva will not create
  a replacement unless creation is explicitly selected.
- **A document waits:** open Statements and inspect its visible reading state,
  then confirm model configuration in Trust & settings when model reading is
  intended.
- **A figure looks wrong:** open its evidence and review its date, currency,
  coverage, exclusions, and source before changing any record.

Report security-sensitive problems privately through
[SECURITY.md](../SECURITY.md). For release construction and signing, use
[RELEASING.md](../RELEASING.md).

## Expanded conversation qualification

The reviewed analysis, measurement and scenario capabilities require a fresh exact-model qualification before the expanded runtime profile is usable. Source builds and deterministic tests do not publish that profile. The unchanged canonical questions and mandatory independent capability supplement share authenticated case-specific fixture dates. Qualification005 admitted the original expanded candidate. The repaired package needs complete artifact binding and explicit owner acceptance of retained-evidence applicability before browser Witness continuation; no document re-ingestion is required for this conversation-only change. See [financial-analysis-measurements-and-scenarios.md](financial-analysis-measurements-and-scenarios.md) for supported scenario input forms and the deferred local-receipt viewer limitation.
