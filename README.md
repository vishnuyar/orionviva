<div align="center">

# OrionViva

**A personal financial agent you can actually trust.**

*Orion — the stars you steer by. ViVa — you.*

[Website](https://orionviva.com) · [The theory](https://orionviva.com/writing.html) · [Build log](https://orionviva.com/writing.html#build-log)

</div>

---

## What this is

OrionViva is an open-source personal financial agent. It reads your financial
life — statements, accounts, documents — holds one clean picture of it, and
answers your questions in plain language, honestly, proving what it stood on.

It is **local-first** (the vault and keys stay on your machine), **ad-free**
(you're the customer, not the product), and **built in the open** (so "we don't
sell your data" is something you can verify, not a promise you have to take on
faith). If you explicitly configure a model provider, document or question data
needed for that model call can leave the machine; the product records those
calls and exposes the outbound history.

## Why

Your financial life is scattered across a dozen institutions, and none of them
holds the whole picture. Getting a straight answer to a simple question takes an
hour of tab-switching and mental math — so most people never ask. OrionViva
exists to replace that background hum of not-knowing with quiet confidence.

The longer arc: once an agent holds verified, tamper-evident records about you,
it can *vouch* for you — to a lender, a landlord, anyone — only when you allow
it, revealing only what's needed. A trust agent you own, instead of a credit
bureau that profiled you without asking. The reasoning behind this is laid out
in [the theory series](https://orionviva.com/writing.html).

## Principles

- **Trust is the product.** Every decision serves the moment you believe an answer without re-checking it.
- **Honest about uncertainty.** Confident when sure; transparent the moment there's real doubt. Never bluff a number.
- **Your data, your keys.** Local-first. A breach should be a bad day, not a ruin.
- **You own the trust.** The local ledger is encrypted, append-only, and
  tamper-evident. Independent anchoring and issuer-signed source documents are
  longer-term goals, not claims this build makes.

## Status

🚧 **Early.** Being built in public, first user is the author. Watch the
[build log](https://orionviva.com/writing.html#build-log) and this repo's commits.
See [ROADMAP.md](./ROADMAP.md).

## What works today

This tree is OrionViva Desktop **0.2.0**. After a vault opens, the home screen
is **The Desk**: one canvas, no sidebar.

![The Desk with proportional account tiles, net worth, coverage, and Horizon](docs/assets/v020_desk_home_1280x800.png)

On this tree, a person can:

- Create an encrypted local vault and open it from the desktop app, or from a browser on the same computer while the app is running.
- Add statements the registry can read: checking, savings, credit card, pay stub, brokerage (including retirement-statement aliases), mortgage, refinance settlement, term deposit, and property-tax receipt. An unrecognized type is parked, not guessed.
- See net worth, accounts, and a coverage grid on The Desk. Each account tile is sized by its balance. Account type uses a quiet hue: checking, savings, cards and loans.
- Open a figure onto an Ephemeral Surface that lists the vault records behind it.
- Ask from the Horizon bar, by typing or by voice. A settled answer shows **Locked vault facts**, then **Explanation**. Exact Horizon words such as `accounts`, `statements`, `review`, and `settings` open those views. `Cmd+,` opens settings. `Cmd+K` focuses Horizon. `← Back to Desk` returns.
- Confirm imports, model sends, and vault actions on an inline Consent Card.
- Correct a movement's category, treatment, tags, or transfer; set a question aside; and keep a save-up plan separate from reserved funds until an exact proposal is confirmed.
- Export and restore an encrypted backup, and view a saved original locally.

![A Horizon answer on The Desk: locked vault facts, then the explanation](docs/assets/v020_desk_surface_1280x800.png)

Bank aggregation, a general irreversible action, external anchoring, and a signed-installer beta invitation are not part of this build. Configuring a model is optional; admitting that model for release is a separate gate from the deterministic tests.

## Start here

The product uses a Tauri desktop application backed by a packaged Python
sidecar. This source build also provides **Open in browser**: an optional
same-computer browser interface served by the installed app. Keep the app
running; vaults and the engine remain local. See the usage guide for the
session boundaries and the implementation-status document for verification limits.

- [Installation guide](./docs/installation-guide.md) — install a published
  desktop build on macOS, Windows, or Linux, or build this 0.2.0 tree from source.
- [Usage guide](./docs/usage-guide.md) — create or open a vault, use The Desk,
  add statements, inspect evidence, and understand privacy boundaries.
- [Changelog](./CHANGELOG.md) — what 0.2.0 changes from 0.1.1.
- [User acceptance suite](./acceptance/README.md) — repeatable, plain-language
  product tests for human or AI testers, including the private 19-document run.
- [Desktop contributor guide](./desktop/README.md) — frontend and native-host
  commands and architecture.
- [Product package guide](./product/README.md) — Python engine setup, tests, and
  runtime paths.
- [Documentation reading guide](./docs/reading-guide.md) — the design and rule
  system behind the implementation.

## Security model

Private financial data is encrypted inside a local vault. After a successful
private-vault open, the desktop application protects that vault's directory and
vaultphrase in macOS Keychain or Windows Credential Manager and opens it by
default on that device. The vault file itself does not contain the vaultphrase;
moving it to another device still requires the vaultphrase.

Model access is optional. When configured, only data required for an explicit
document-reading or question request crosses the model boundary, and OrionViva
records the observed outbound activity. Read
[SECURITY.md](./SECURITY.md) and the
[storage and cryptography design](./docs/local-first-storage-and-crypto.md)
before changing either boundary.

## Repository layout

- `desktop/` — React/Vite interface and Tauri native host.
- `product/` — encrypted vault, ledger, ingestion, surfaces, and desktop
  sidecar.
- `core/` — shared claims, verification, and model adapters.
- `merchant/` — merchant normalization and shared catalog knowledge.
- `bench/` — synthetic and evaluation harnesses.
- `docs/` — current rules, architecture, design decisions, and historical
  records.

## Maintainer quick start

Use Python 3.12, Node.js with npm, Rust, and the platform prerequisites for
Tauri 2. The packages still declare a floor of Python 3.11. Development, CI,
and the desktop release wheels all use 3.12, which is the interpreter the
pinned SQLCipher wheels are built for. From the repository root:

```sh
uv sync --group dev
uv pip install --python .venv --reinstall --only-binary=:all: --require-hashes --no-deps -r product/requirements-sqlcipher-wheels.txt
cd desktop
npm ci
npm test
npm run build
npm run check:architecture
npm run check:styles
```

`uv sync` installs vivacore, merchantcore, viva, and vivabench from this
checkout. The hash-locked SQLCipher wheel is installed after that so the
workspace cannot substitute a different build.

Build the complete native application, including the packaged sidecar, with:

```sh
cd desktop
npm run desktop:build
```

For routine edits, run affected tests from the repository root:

```sh
.venv/bin/python scripts/test.py
```

This includes staged, unstaged, and untracked changes. Use `--base main` to
include committed branch work, `--dry-run` to inspect the selection, or
`--package product` (also `core`, `merchant`, `bench`, `desktop`) for a complete
package suite. See [the testing guide](./docs/testing.md) for selection rules.

Run all Python and UI tests at verification gates with:

```sh
.venv/bin/python scripts/test.py --all
```

The default command for all Python suites skips tests marked `slow`:

```sh
uv run pytest product core merchant bench -q
```

CI runs the same suite including those tests:

```sh
uv run pytest product core merchant bench -q -o addopts=
```

See the [installation guide](./docs/installation-guide.md) to build from
source, and the [release guide](./RELEASING.md) for versioning, signing,
and publication.

## Contributing

Early and moving fast — open an issue to discuss before large changes. Given the
subject matter, security- and privacy-minded review is especially welcome.
Please report vulnerabilities through [SECURITY.md](./SECURITY.md), not a
public issue containing sensitive details.

Before submitting a change, keep generated installers, sidecars, credentials,
private vaults, source documents, and local diagnostics out of Git. Changes to
surface contracts, security promises, or user-facing copy should update the
corresponding tests and current-state documents in the same commit.

## License

[MIT](./LICENSE). Maximally permissive on purpose: the promise here is that you
never have to take anything on faith, and that's strongest when nothing stands
between you and reading, running, or reusing the code.
