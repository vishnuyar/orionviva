# OrionViva Desktop

This is the supported OrionViva presentation layer: a React/Vite interface in a
Tauri shell, connected to the Python engine through a packaged JSON-lines
sidecar. Synthetic fixtures still cover presentation states, while private and
sample vault modes exercise the live bridge.

## What is connected

The desktop can open a private vault or the persistent sample vault onto The
Desk; read accounts, activity, documents, jobs, review, Trust, and build
identity; attach and rescan documents; cancel live jobs; answer or decline
review questions; ask from Horizon; configure model and presentation settings
through a confirmation step; export or restore a vault; run maintenance; and
write a privacy-filtered diagnostic. Other views open from Horizon commands
and return with **← Back to Desk**.

Known limitations are tracked in
[UI implementation status](../docs/user-interface-implementation-status.md)
and [backend capability gaps](../docs/backend-capability-gaps.md).
End-user setup and workflows live in the
[installation guide](../docs/installation-guide.md) and
[usage guide](../docs/usage-guide.md).

## Development

Prerequisites: Node.js/npm, Python 3.12, Rust, and the
[platform requirements for Tauri 2](https://v2.tauri.app/start/prerequisites/).
Before building the native application, install the Python packages and
sidecar-build requirements as described in the
[installation guide](../docs/installation-guide.md). From this directory:

```sh
npm ci
npm run dev
```

`npm run dev` runs the web interface. To build the actual desktop application
with its sidecar:

```sh
npm run desktop:build
```

## Verification

```sh
npm test
npm run build
npm run check:architecture
npm run check:styles
npm run release:validate
```

`npm run build` proves the web bundle. `npm run desktop:build` additionally
builds the Python sidecar and native installer. The release workflow builds
those installers for macOS, Windows, and Linux and opens a draft GitHub
Release. It signs and notarizes only when the Apple or Windows secrets are
configured; otherwise the artifacts are ad-hoc or unsigned and the draft notes
say so. See [RELEASING.md](../RELEASING.md).

## Architecture boundaries

- Feature components consume typed surface results; they do not call the
  sidecar directly.
- `src/bridge/client.ts` is the desktop operation client.
- `src/surface/` adapts bridge payloads into interface vocabulary.
- `src-tauri/` owns the native host, file-picker boundary, bundled sidecar, and
  release metadata.
- The capability registry and operation allowlist are owned by the Python
  package, not duplicated as desktop truth.

## Local browser mode

On macOS, the native host resolves the system temporary directory before
starting the Python engine and sets `TMPDIR` only for that child process. This
lets the bundled engine prepare the sample when macOS supplies a `/var` alias
for `/private/var`, while retaining the sample's strict package identity checks.
Remembered-vault credential reads wait at most one second for the operating
system. A delayed read returns an error and cannot open a vault later; only one
credential read can remain outstanding. Credential-store writes retain their
existing behavior.

The native **Open in browser** control serves the production-built
`loopback.html` and shared assets from the application's bundle on 127.0.0.1.
`src-tauri/src/browser.rs` owns authenticated session/page admission, revocation,
vault-generation checks and native file/folder dialogs. Both interfaces share
one supervised Python process. Only one interface controls it at a time.
`src/bridge/browser-transport.ts` implements the installed-host transport;
`loopback-transport.ts` remains the independent evaluator's development adapter.

Build the frontend before a native development launch. `npm run build` now emits
both entry points. `npm run desktop:build` packages the interface and engine.

`npm run test:browser-host` builds the production interface and exercises it in
headless Chrome through the actual Rust HTTP handlers and a disposable Python
engine. It requires the sibling evaluator's WebdriverIO dependencies, a local
Chrome driver, and this checkout's Python environment. It creates only synthetic
vaults/files, disables model configuration and protected credential access, and
uses test-only file-dialog selections. Its native test is explicitly opt-in in
`cargo test`; run this command to execute it. It does not prove an OS dialog,
a signed installation, or supported behavior on another platform/browser.
