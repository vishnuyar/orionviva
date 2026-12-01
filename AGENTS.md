# AGENTS.md

This is the contract for any coding agent in this repository. A fresh clone
has this file. It does not have `CLAUDE.md`, `.claude/agents/director.md`, or
`.claude/agents/chronicler.md`; those paths are gitignored local notes. Do not
cite them.

## What this product is

OrionViva is a local-first personal financial agent. It reads statements into
an encrypted, append-only ledger and answers in plain language, with a source
and a confidence grade on every figure. A model may propose a reading. It does
not certify arithmetic, and it does not invent a number.

## Current goal

Build one reconciled net-worth snapshot from checking, savings, and card
statements. Every figure in that snapshot links to the source it came from.
Work that does not serve that snapshot waits.

## Where code goes

Imports point downward. A module may import its own layer and any layer below
it. Do not import a layer above, including where an older file already does.

1. `core/vivacore` — verification, claims, and model adapters. It does not import the product.
2. `merchant/merchantcore` — impersonal merchant knowledge. It may use vivacore.
3. `product/viva/ledger` — events, postings, and projections.
4. `product/viva/ingest` — capture, extract, reconcile, and review.
5. `product/viva/read_store` — the encrypted disposable SQL projection.
6. `product/viva/tools` and `product/viva/answer_program` — deterministic reads and cited answers. They may import each other.
7. `product/viva/surface` and `product/viva/desktop_bridge` — the interface contract and the JSON-lines transport.

The desktop UI talks to the bridge. It does not import the ledger. The engine
does not import `surface` or `desktop_bridge`. That cut is enforced by
`product/tests/test_surface_import_boundaries.py`. The finer order above is
the rule for new code.

A shared helper lives in one module. Extend that module, or move the helper
there. Do not paste a second copy.

## Size

Do not add a module over about 800 lines, or a function over about 100 lines.
Split first. Some files already exceed this, including
`product/viva/read_store/store.py` and `ProjectionCore._apply` in
`product/viva/ledger/projection/core.py`. Leave them no larger, and do not
copy their shape.

## Tests

From the repository root, with the editable install in `product/README.md`:

```sh
PYTHONPATH=.:product:core:merchant:bench .venv/bin/python -m pytest <package> -q
```

`<package>` is the tree you touched: `core`, `merchant`, `product`, or
`bench`. For a narrow change, pass the test file. This is the fast check: no
desktop build, no model call, and no vault.

For a desktop interface change, from `desktop/`:

```sh
npm test
npm run check:architecture
npm run check:styles
```

When a change adds or edits a gate, make that gate fail, then restore it.

One live check follows three synthetic statements through ingest and two
questions to net worth. It calls the configured model and grades the figures
itself:

```sh
python3 scripts/core_job_check.py
```

It reads `VIVA_MODEL_*` the way the product does. When those are unset it uses
OpenRouter `google/gemini-2.5-flash-lite` and `OPENROUTER_API_KEY`. No key
prints `skipped: no key` and exits 2, which is not a pass. The run stops
before a 17th model call. Expected figures are in `scripts/core_job_truth.json`.

## Definition of done

- The diff does the requested change and stops there.
- The fast tests for every touched package pass.
- New code keeps the layer order and the size limits.
- A figure the product shows still has a source. When the ledger does not settle what a test should expect, ask before writing the test.
- Comments say what the code does.
- Prompts stay versioned files in the prompt store. Do not edit a released prompt in place, and do not put model-facing text in a Python string.
- No keyword lists, per-institution parsers, or hardcoded real-world categories.
- No real institution, account number, merchant, person, or balance in code, tests, fixtures, or the write-up. Use synthetic values.

## What not to do

- Do not widen the task. A neighboring cleanup or a second reading of the goal is a separate change.
- Do not add a document, an evidence file, a role, or a status note unless asked. Leave `README.md`, `ROADMAP.md`, and the status files under `docs/` alone.
- Do not open a real vault, spend on a model, or copy a real figure into the tree unless the task says so. Scrubbed notes belong in gitignored `runs/`. Full records stay outside the repo, under `~/.viva-runs/`.
- Do not treat a green helper, or a suite that skipped the original path, as proof that path works.

## Who does what

Four short roles live in `.claude/agents/`. Each one follows this file and adds only its own boundary:

- `builder` — make the change.
- `verifier` — a fresh context. Run the tests, report, and do not edit.
- `witness` — real documents or a real vault, and only when the task asks.
- `tutor` — explain the code. Change nothing.

Acceptance-evaluator runs and the 19-document browser campaign are procedures in `.codex/skills/`. They follow this contract.
