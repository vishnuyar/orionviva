# Roadmap

Directional, not a promise. Built in public, so this will change as reality
grades the theory. Each phase maps to the four jobs in the vision:
organize → explain → act → peace of mind.

For what is actually built, in detail, see
[docs/implementation-roadmap.md](./docs/implementation-roadmap.md).

## Phase 0 — Foundations ✅
- [x] Unified data model: one clean internal representation of accounts, transactions, holdings, and net-worth snapshots, regardless of source.
- [x] Document ingestion: read an arbitrary statement (PDF/image) the way a person would — no per-institution parsers.
- [x] Confidence + provenance: every extracted figure carries a source and a "how sure" signal. This gates everything else.
- [x] Local-first storage, encrypted, keys held by the user.

## Phase 1 — Organize & consolidate (now)
- [ ] Account connection (aggregation) alongside manual upload.
- [x] Transfer-linking so a card payment isn't miscounted as new spending.
- [x] A net-worth curve current through the available evidence, carrying its coverage and stale inputs.
- [ ] Breadth of instruments: nine shapes are read (checking, savings, card, pay stub, brokerage including retirement-statement aliases, mortgage, refinance settlement, term deposit, and property-tax receipt). A full financial life is still much wider.

## Phase 2 — Explain & advise
- [x] Reviewed questions over the held picture, in plain language, with cited deterministic answers. Live-model admission and unread document types still bound what can be asked.
- [x] Obligations and quiet findings: expected payments, recurring charges,
  fees, anomalies, and trends appear in the picture; Viva never initiates and
  the product never notifies.
- [x] Current-period control: a bounded known remainder over held funds,
  carrying its horizon, assumptions, coverage, and caveats.
- [x] Honest-uncertainty surfacing in the desktop: figures and answers carry
  their grades, dates, coverage, caveats, and evidence into the interface.

## Phase 3 — Take action
- [x] Durable conversation and correction: turns, answers, set-asides and exact
  correction proposals persist and update the picture across sessions. The
  unreleased product starts this contract clean, with no prior-vault migration
  or technical-record backfill.
- [x] Goals and plans: draft save-up targets and contributions, keep desired
  amounts separate from locally reserved funds, and show deterministic progress
  without changing the person's records until an exact proposal is confirmed.
- [x] Deterministic scenarios for savings, monthly loan payoff, and cash flow.
  Results stay hypothetical. Broader comparison and turning a scenario into a
  plan are not built.
- [ ] Drafted irreversible actions. Bounded confirmations exist for corrections,
  settings, and save-up proposals. There is no general action that re-checks a
  complete financial-action draft and records proposal, consent, and outcome
  separately.

## Phase 4 — Trust agent (the longer arc)

This phase begins only after the single-user product has earned trust in use.

- [ ] Verifiable credentials: cryptographically attested source data.
- [ ] Selective, permissioned disclosure (prove a fact without revealing the raw number).
- [ ] Counterparty flow: your agent answers a lender's agent, on your consent — the credit-bureau alternative.

See the [build log](https://orionviva.com/writing.html#build-log) for what's actually happening week to week.
