# Personal beta readiness

The first release is a personal financial vault: bring statements together,
understand the recorded money, and inspect the sources behind an answer.
Institution-facing credentials, credit checks, issuer signatures, and shared
proof infrastructure remain future work.

A private beta is ready when a new person can install the intended artifact,
create a vault, import a statement, understand its reading and review result,
ask a supported question, inspect its evidence, and recover an encrypted backup
without developer assistance. A source build or a green unit suite does not
establish that result. This build is not ready for invitations.

## What the product does now

Welcome offers **Restore a backup** without requiring another open vault.
Restore uses the encrypted archive format and checks the archive before
publishing the recovered folder. Opening the recovered vault is a separate
action that asks for the phrase again.

A document's **View saved original** action opens a local rendition of a
supported PDF, PNG, JPEG, or UTF-8 text. It is separate from paid document
reading. See [local source previews](original-source-preview.md). Unit checks
do not establish installed delivery.

Trust can choose a backup destination, an archive, and a restore folder.
Choosing a path fills a field; cancellation submits nothing.

Reviewed questions, three hypothetical scenario families (savings, loan payoff,
and cash flow), obligations, a thirty-day known remainder, and save-up plans
are implemented. Live-model admission, retained-vault financial acceptance, and
signed clean-machine installation remain open. See
[the implementation roadmap](implementation-roadmap.md) and
[backend capability gaps](backend-capability-gaps.md).

## Evidence still required before inviting users

| Journey | Required evidence |
| --- | --- |
| Installation | Signed intended artifact; clean supported-machine launch, update, rollback, and uninstall with the vault preserved. |
| First use | A representative person completes setup and a first statement without coaching, including keyboard and assistive-technology checks. |
| Statement import | Browser verification against independent source records, including held, refused, and duplicate outcomes. |
| Answers | Exact-candidate model qualification and a retained-vault financial-question campaign. Deterministic calculations do not qualify a live model. |
| Recovery | Installed-artifact dialog behavior, beyond the source and browser checks of the backup path. |

## Boundaries

The independent evaluator lives outside this product repository. Its default
complete command is provider-free and does not run model quality. Live model
execution requires explicit opt-in. Preserve failed and incomplete evidence;
a missing report is not a pass.

Use [the acceptance policy](../acceptance/README.md),
[the retained-document continuation](../acceptance/real-document-test.md), and
[the release procedure](../RELEASING.md) for their respective gates. This page
changes neither the model-admission rules nor release authority.
