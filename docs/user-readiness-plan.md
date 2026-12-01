# User-readiness execution plan

Keep the independent evaluator outside this repository, and make the personal
product ready for a first user.

## Repository decision

The independent evaluator stays private and separate. It observes the product
and supplies financial oracles; it must not ship inside the application.
Update its journeys when intended product interaction changes. Product defects
are repaired in this repository.

## Outcome

A first-time personal user can install the intended build, create or open a
vault, add a statement, understand its outcome, ask a supported question,
inspect evidence, save a backup, and recover it without developer assistance.
Institution-facing verification remains outside this release. That outcome is
not met.

## Stages

1. **Independent baseline.** The evaluator stays outside this repo. The default
   complete command must not use ambient provider configuration or make paid
   calls. Live model quality requires explicit opt-in. Provider-free browser
   journeys and whole-product acceptance remain a release gate.
2. **Encrypted backup.** Native and browser hosts can choose a save path.
   Trust exposes archive and folder selection. Cancellation writes nothing.
   Restore checks the archive, then leaves opening the recovered vault as a
   separate action. Installed-artifact dialog behavior is still unverified.
3. **Financial answers.** Reviewed questions lower to deterministic cited
   answers. Three scenario families stay hypothetical. Exact runtime admission
   and the retained-document campaign remain open. A supporting repair is not
   a financial-question pass. See
   [numerical answer receipts](numerical-answer-receipts.md).
4. **Release experience.** Signed clean-machine installation, update, rollback,
   uninstall, assistive technology, and an uncoached first-user walkthrough
   still require their own evidence. Local unsigned packaging and unit tests
   do not certify readiness.

## Boundaries

Scope, real-data access, spending, and final evidence stay with the owner.
Fresh verification is required after product changes. This plan does not
authorize a release, extra funding, a paid retry, or a weaker oracle.

The personal beta is not ready for invitations. See
[personal beta readiness](personal-beta-readiness.md).
