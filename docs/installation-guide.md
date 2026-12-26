# Installing OrionViva

OrionViva is a local-first personal financial agent for macOS, Windows, and
Linux. The application and your encrypted vault stay on your computer. Viva
is the financial butler you talk to once a vault is open. This page is how
you install the application and open it the first time.

A published build is the desktop application: the interface and the
financial engine in one install.

This source tree is OrionViva Desktop 0.2.0. A published installer for that
version exists only after a maintainer tags and publishes it. Until then,
install the latest published release.

## Download

Download the latest published release from
[Releases](https://github.com/vishnuyar/orionviva/releases). The current
published build is
[OrionViva Desktop v0.1.1](https://github.com/vishnuyar/orionviva/releases/tag/v0.1.1).

v0.1.1 contains:

- macOS Apple silicon: `OrionViva_0.1.1_aarch64.dmg`, and the app bundle
  `OrionViva_0.1.1_aarch64.app.tar.gz`.
- macOS Intel: `OrionViva_0.1.1_x64.dmg`, and the app bundle
  `OrionViva_0.1.1_x64.app.tar.gz`.
- Windows 64-bit: `OrionViva_0.1.1_x64-setup.exe` and
  `OrionViva_0.1.1_x64_en-US.msi`. There is no 32-bit build and no Windows
  on ARM build.
- Linux 64-bit x86: `OrionViva_0.1.1_amd64.deb` and
  `OrionViva_0.1.1_amd64.AppImage`. There is no ARM Linux build.
- `SHA256SUMS.txt`, one checksum for each of those files.

OrionViva has no automatic update channel. A newer version is a new download.

The v0.1.1 notes say the Apple and Windows signing secrets were not set:

- The macOS app is ad-hoc signed with identity `-`. That is a local
  signature. It is not a Developer ID signature, and Apple has not notarized
  the app. Gatekeeper will not treat it as a notarized app.
- The Windows installers have no Authenticode signature. SmartScreen will
  warn.
- Linux has no publisher signature. The checksum is the check.

A later release's notes say whether that build was signed. Verify
`SHA256SUMS.txt` either way. A matching checksum means the file is the one
that was uploaded. It does not mean Apple or Microsoft signed it.

## Check the download

Download `SHA256SUMS.txt` and the installer from the
[v0.1.1 release](https://github.com/vishnuyar/orionviva/releases/tag/v0.1.1)
into the same folder. Each line is 64 lowercase hexadecimal digits, two
spaces, then the file name. In the commands below, replace `YOUR-FILE` with
the file you downloaded, for example `OrionViva_0.1.1_aarch64.dmg`.

On Linux, and on macOS when `sha256sum` is installed:

```sh
awk -v name="YOUR-FILE" '$2 == name' SHA256SUMS.txt | sha256sum -c
```

On macOS without `sha256sum`:

```sh
awk -v name="YOUR-FILE" '$2 == name' SHA256SUMS.txt | shasum -a 256 -c
```

A good check ends in `YOUR-FILE: OK`. If the command says no properly
formatted checksum lines were found, the name does not match
`SHA256SUMS.txt`.

When every file from the release is in that folder, check them together:

```sh
sha256sum -c SHA256SUMS.txt
```

On macOS without `sha256sum`, the full check is
`shasum -a 256 -c SHA256SUMS.txt`. A file you did not download fails this
form. Use the one-file command when you downloaded a single installer.

On Windows, in PowerShell, from that same folder:

```powershell
$name = "YOUR-FILE"
$pattern = "^[0-9a-f]{64}  " + [regex]::Escape($name) + "$"
$line = @(Get-Content .\SHA256SUMS.txt | ForEach-Object { $_.TrimEnd() } | Where-Object { $_ -match $pattern })
if ($line.Count -ne 1) { "$name is not listed once in SHA256SUMS.txt" }
else {
  $expected = ($line[0] -split "  ", 2)[0]
  $actual = (Get-FileHash -Algorithm SHA256 -Path ".\$name").Hash.ToLower()
  if ($actual -eq $expected) { "$name matches" } else { "$name does not match" }
}
```

`matches` is the passing result. PowerShell prints uppercase digits;
`SHA256SUMS.txt` uses lowercase. The comparison treats them as lowercase.

If the check fails, delete the installer and download it again from the same
release. Leave it unopened.

## Install on macOS

On Apple silicon, About This Mac shows an Apple M-series chip. Download
`OrionViva_0.1.1_aarch64.dmg`. On an Intel Mac, download
`OrionViva_0.1.1_x64.dmg`. Check the file, then open the disk image and drag
**OrionViva** to **Applications**. Eject the disk image. Open OrionViva from
Applications.

The matching app bundle is `OrionViva_0.1.1_aarch64.app.tar.gz` on Apple
silicon and `OrionViva_0.1.1_x64.app.tar.gz` on Intel. Prefer the `.dmg`.
To use the archive, check it against `SHA256SUMS.txt`, unpack it, and move
`OrionViva.app` to Applications:

```sh
tar -xzf OrionViva_0.1.1_aarch64.app.tar.gz
```

On an Intel Mac, use `OrionViva_0.1.1_x64.app.tar.gz` in that command.

### First launch of the v0.1.1 Mac build

The v0.1.1 notes say the Apple signing secrets were not set. The app is
ad-hoc signed and has not been notarized.

1. In Finder, Control-click **OrionViva** in Applications and choose
   **Open**.
2. If macOS says it cannot verify the developer, choose **Open**.
3. If that button is absent, open **System Settings → Privacy & Security**
   and choose **Open Anyway** beside the OrionViva notice, then **Open**.

macOS sometimes reports an ad-hoc app as damaged after download. When the
checksum matched and the notes say the build is ad-hoc, that message is the
download quarantine blocking the signature. Clear the quarantine marker on
this copy:

```sh
xattr -dr com.apple.quarantine /Applications/OrionViva.app
```

Open OrionViva from Applications. Clearing the marker does not notarize the
app and does not assign a Developer ID. If the command says the attribute is
already absent, open the app.

If a later release's notes say the Apple secrets were set, drag that app to
Applications and open it there.

## Install on Windows

Download `OrionViva_0.1.1_x64-setup.exe` or `OrionViva_0.1.1_x64_en-US.msi`.
Both are 64-bit installers for the same application. Check the file you
chose, run it, and start OrionViva from the Start menu.

### First launch of the v0.1.1 Windows installer

The v0.1.1 notes say the Windows signing secrets were not set. The installer
has no Authenticode signature.

1. Run the installer.
2. If Windows shows **Windows protected your PC**, choose **More info**,
   then **Run anyway**.

SmartScreen shows that warning for a file with no Authenticode signature. A
matching checksum does not add one.

If a later release's notes say the Windows secrets were set, run that
installer directly.

## Install on Linux

Download `OrionViva_0.1.1_amd64.deb` or `OrionViva_0.1.1_amd64.AppImage`.
Both are 64-bit x86. Check the file. Linux builds have no publisher
signature.

The `.deb` is built on Ubuntu 22.04. On Debian or Ubuntu, from the download
folder:

```sh
sudo apt install ./OrionViva_0.1.1_amd64.deb
```

If the package manager asks for WebKitGTK, GTK, or AppIndicator libraries,
install the packages it names and run the command again. Start OrionViva
from the application menu.

For the AppImage:

```sh
chmod +x ./OrionViva_0.1.1_amd64.AppImage
./OrionViva_0.1.1_amd64.AppImage
```

If the AppImage does not start, install FUSE and WebKitGTK 4.1 from your
distribution and try again. Package names differ by distribution.

## Open in browser

OrionViva can open the same interface in a browser on this computer. Launch
the app, expand **Browser access**, and choose **Open in browser**. Leave
the app running. Quitting the app ends the browser session. This is local
use of the installed application, not a separate website. Session details
are in the [usage guide](usage-guide.md#open-in-browser).

One copy runs for each operating-system user. If a second launch says
OrionViva is already running, use the window that is already open.

## First launch

The welcome screen offers four ways in.

### Try sample data

**Try sample data** prepares a six-month fictional vault on this computer:
checking, a card, and savings. Nothing in it is yours. A frame on screen
marks the sample until you leave it. On this 0.2.0 tree the sample opens
onto The Desk. **Open the five-year life** is a longer fictional vault. If
OrionViva says that sample is not ready, it leaves your records unopened.
The sample never becomes your default private vault.

### Set up my vault

1. Choose **Set up my vault**.
2. Choose an empty folder, or type its path. **Choose folder** opens the
   system folder dialog when the app can offer one.
3. Enter a vaultphrase in **Passphrase**. Keep a copy somewhere independent
   of this computer. A lost vaultphrase cannot be recovered from the vault.
4. Select **Make a new vault in that folder**.
5. Choose **Make and open vault**.

Choosing a folder does not create a vault. The creation choice has to be
selected. Opening an existing vault never creates one.

### Open existing vault

1. Choose **Open existing vault**.
2. Choose the vault folder and enter its vaultphrase.
3. Leave **Open an existing vault** selected.
4. Choose **Open local vault**.

### Restore a backup

Use this when you have an encrypted `.orionvault` backup.

1. Choose **Restore a backup**.
2. Choose the backup file and an empty destination folder. You can type the
   paths. **Choose backup file** and **Choose restore folder** appear when
   the app can open system dialogs.
3. Enter the backup's vaultphrase and choose **Restore backup**.

OrionViva checks the backup before it writes the recovered vault. A wrong
vaultphrase or a failed check leaves the destination available for another
attempt. Files already in that folder stay where they are. After a completed
restore, choose **Open restored vault** and enter the vaultphrase again.
Restore does not open the vault and does not save a device credential. If a
restore stops answering, look in the destination folder before trying again.
The recovered vault may already be there.

Export and restore after a vault is open live in **Trust & settings**. See
the [usage guide](usage-guide.md#close-switch-export-and-restore).

## Where the vaultphrase is kept

The vault folder does not contain the vaultphrase. Moving the folder to
another computer still requires the vaultphrase you kept.

On macOS, a successful open stores the folder and vaultphrase in Keychain.
Later launches can open that vault. macOS may ask permission to use the
credential. Denying permission leaves the vault unchanged. Automatic opening
waits until Keychain access works, or until you open the vault again and
replace the saved credential.

On Windows, the folder and vaultphrase are stored in Credential Manager for
the Windows user who is signed in. A different Windows account unlocks the
vault separately.

On Linux, OrionViva does not store the vaultphrase. The first open says this
device could not protect it, and the next launch asks for the vaultphrase
again.

Keychain and Credential Manager open one vault on one device. They are not
a copy of the vaultphrase you can take somewhere else. The sample vault is
never stored as that default.

## A model is optional

OrionViva keeps the vault and your documents on this computer with no model.
A document that needs a model to be read waits until you configure one.

Bring-your-own-model is optional. On this 0.2.0 tree, type `settings` in
Horizon or press `Cmd+,`, expand **Model connection settings**, and enter
the provider, the exact model name, the service address, and the key.
The address can be a hosted service or a model server on this computer.
Review the proposed change and confirm it. The settings already in
effect stay visible beside the proposal.

Reviewed core ledger questions still answer with no model. Those
include net worth, account balances, spending, cash flow, credit-card
debt, the stalest balance, and which accounts or documents need
attention. The figures come from the books and carry their sources. A
question outside those reviewed forms still needs a configured model.

Keep provider keys out of source control, issue reports, screenshots, and
diagnostics. With a model configured, the contents a request needs can leave
the machine. OrionViva records those calls and shows them in Trust &
settings.

## Updating

There is no updater inside the app. When a newer release is published,
download that installer, check its `SHA256SUMS.txt`, and install it over the
application you already have.

Your vault is the folder you chose. Installing a newer version replaces the
application and leaves that folder where it is.

## Uninstalling

Remove OrionViva with the same kind of tool that installed it. On macOS,
drag the app to the Trash. On Windows, remove it from the installed-apps
list in Settings. On Linux, remove the package, or delete the AppImage.

The vault folder remains. Keep the folder and the vaultphrase if you still
want the records. Removing the application leaves the vault encrypted.
Removing the Keychain or Credential Manager entry stops automatic opening on
that device and leaves the vault folder in place.

## Troubleshooting

- **The checksum fails.** Delete the file and download it again from the
  same release. Leave a mismatched file unopened.
- **macOS says the app is damaged, or from an unidentified developer.** Read
  the release notes. For an ad-hoc build, use the Mac first-launch steps
  above. A matching checksum does not notarize the app.
- **Windows shows "Windows protected your PC".** For an unsigned installer,
  choose **More info**, then **Run anyway**. A matching checksum does not
  add an Authenticode signature.
- **No window appears.** Confirm OrionViva is running, quit it completely,
  and open it again. Note the operating system and the application version
  if you report it.
- **A second launch says OrionViva is already running.** Use the open
  window. One copy runs for each operating-system user.
- **The default vault stays locked.** Enter the vaultphrase again. A
  successful open replaces the protected credential for that vault on this
  device.
- **The folder you picked has no vault.** OrionViva creates a vault only
  when **Make a new vault in that folder** is selected.
- **A document waits.** Type `statements` in Horizon and read its state.
  When you want a model to read it, confirm the provider from `settings`.
- **A figure looks wrong.** Open its evidence and check the date, currency,
  coverage, exclusions, and source before changing a record.

Report security-sensitive problems privately through
[SECURITY.md](../SECURITY.md).

## Build from source

Use this section to work on OrionViva. A published installer is the path
above.

You need Git, Python 3.12, Node.js and npm, Rust and Cargo, and the
[platform dependencies for Tauri 2](https://v2.tauri.app/start/prerequisites/).
The Python packages allow 3.11 or newer. Development and CI use 3.12, the
interpreter the pinned SQLCipher wheels are built for.

Clone the repository. From its root:

```sh
uv sync --group dev
uv pip install --python .venv --reinstall --only-binary=:all: --require-hashes --no-deps -r product/requirements-sqlcipher-wheels.txt
uv pip install --python .venv -r product/requirements-sidecar-build.txt
```

The six-month welcome sample is prepared on the computer from its starter
pack. The longer sample opens from a prepared synthetic snapshot. Build and
pin that snapshot with the
[prepared-sample instructions](prepared-sample.md). While the pin is
`unbuilt` and those files are absent, packaging continues, and the packaged
checks say the sample was not opened. That result is not a sample pass.

Build the desktop application:

```sh
cd desktop
npm ci
npm run desktop:build
```

The bundle is written under
`desktop/src-tauri/target/release/bundle/`.

For interface work without the native application:

```sh
cd desktop
npm run dev
```

That view has no native file picker, no protected credential store, and no
packaged engine. Use `npm run desktop:build` before treating platform
behavior as settled.

To configure the engine from the environment, copy the values you need from
`.env.example` into a git-ignored `.env`. Supply API keys through the named
environment variable.

Versioning, signing, and publication are in
[RELEASING.md](../RELEASING.md).
