---
name: orionviva-acceptance-repair
description: Run OrionViva's independent acceptance suite, classify its structured failures, and repair product defects inside the AGENTS.md contract. Use when asked to test, repair, or iterate OrionViva.
---

# OrionViva acceptance repair

Read `AGENTS.md` and follow it. Coordinate the product repository that contains
this skill and the independent evaluator at `../orionviva-acceptance`. The
evaluator is a read-only observer. Never edit its assertions, or the product
pack, to turn a failure green.

Use `scripts/repair_loop.py` for preflight, evaluator execution, and report
validation. The script does not interpret product intent, edit code, or commit.

## Before changing the product

Keep the owner's original acceptance outcome as the finish line. Say which of
these you are looking at, and do not relabel an official result:

- a product failure
- an evaluator contract problem
- an environment failure
- a qualification-tooling failure

A tooling or environment failure does not authorize a product change, an
evaluator edit, a wider repair, or another provider call.

For a preparation or performance blocker, inspect retained measurements
first. Record the failing operation, the complete-path clock, the dominant
cost, and the smallest change you propose. Require a failing reproduction
and paired baseline and candidate measurements at the original boundary. A
faster helper does not prove the blocker is gone. Do not rerun an unchanged
unsuccessful experiment without a new reason to expect a different result.

Reuse a previous pass only when the candidate, input, environment, and
relevant dependency identities are still valid, and say why. Distinguish
carried-forward evidence from a new run.

## Spending

Use a paid grant only after checking its scope, remaining balance, and
current accounting. Inside an already approved campaign, a retry may use
that same provider, data scope, and total ceiling. Keep the failed result,
say what the retry is testing, and charge it to the same grant. Stop at the
funding boundary, or after three unsuccessful repair cycles on the same
failure. A new provider, a wider data scope, or more funding needs the
owner. Do not reset accounting or release a hold to buy another attempt.

The same grant allows a strong unique passphrase for a disposable test
vault. Keep it in memory or a protected credential store. Do not write it
into a transcript, a report, source control, or a plaintext file. Do not
change an existing personal vault's passphrase.

## Run

1. `python3 .codex/skills/orionviva-acceptance-repair/scripts/repair_loop.py preflight`
2. Work on a dedicated branch. Leave unrelated changes alone.
3. The evaluator rejects nearly all untracked product files. If preflight lists `working_tree_refused_untracked`, stage only the intended files.
4. `python3 .codex/skills/orionviva-acceptance-repair/scripts/repair_loop.py run --mode working-tree`

Evidence stays under the ignored `runs/` directory. Do not put vaults, real
figures, credentials, provider responses, or sensitive screenshots into a
commit or a repair agent's context.

## How to read the report

- `product_failure` — deterministic behavior failed. Repair that behavior. Acceptance gaps in the same report remain blockers for a final pass.
- `acceptance_gap` — cases are blocked, incomplete, not verified, omitted, or coverage is missing. Improve or authorize the acceptance capability. Do not change product behavior to hide the gap.
- `invalid_report` — stop. A missing, malformed, stale, or contradictory report is not evidence about the product.
- `pass` — the working tree passed. The finish still requires the committed-revision run.

Read case IDs, deterministic failures, blockers, and evidence paths. Do not
treat general advice as an oracle. When the ledger does not settle the
financial meaning of a case, ask before writing a test or a fix.

## Repair

Make one bounded change, inside `AGENTS.md`. Show the defect with a
regression that fails before the fix. Have a fresh context check the diff
and the relevant tests, then rerun the working-tree suite.

Stop after three unsuccessful cycles on the same failure. Report the
signature, what you tried, the remaining evidence, and the next decision.

## After a commit

When the working-tree result is `pass` and the change is committed, require
a clean product tree and run:

`python3 .codex/skills/orionviva-acceptance-repair/scripts/repair_loop.py run --mode committed`

Finish only when that report is `pass`, says `decision: ready`, executes
every case the evaluator pack declares, and names the committed revision.

Preflight prints `maintained_catalog_scenarios` and
`evaluator_declared_cases`. Report those counts. Do not claim every catalog
scenario is automated. `catalog_mapping_verified` stays false until a
reviewed mapping says otherwise. Hosted qualification is a separate
contract. Report it from that run, not from the catalog count.
