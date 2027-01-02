# Financial Body

**State:** design-only

This is the locked Desk architecture after 0.2.0. The Financial Body is the
only room. A person opens the vault and stands in front of the body: no
second home, no page stack, no header. The graph, presence states, typed
connections, nested zoom, and three-channel health grammar below are the
contract.

A figure still comes from the vault, with a source. Missing data is never
drawn as zero.

## One canvas

The Desk is one chromeless canvas. Every populated Desk draws the Financial
Body, including the starter six-month sample: checking, card, and savings
sit as orbs in an Individual membrane. The empty Desk keeps the four
silhouettes after reads settle.

The canvas carries no top strip, no sample header bar, no Back to Desk, and
no Close this vault control. A browser session is one short caption on the
horizon. A sample vault is one canvas caption, and Leave is a text word.
Horizon remains the way to ask, attach, and name a room. Settings never
mounts the open-or-create vault form while a vault is already open.

## Recursive containment

Every node has a kind and an optional `parent_id`.

Kinds: `inflow`, `liquidity`, `growth`, `real_asset`, `obligation`,
`protection`, `entity`.

Ownership membranes are entities: `individual`, `joint`, `trust`,
`business`. Assets and liabilities nest inside those membranes, and inside
each other.

Examples of nesting:

- a mortgage inside the primary home
- a margin loan inside a brokerage
- a 401(k) loan inside the 401(k)

A child stays inside its parent. The Desk does not flatten ownership into
one undifferentiated list.

## Presence

Each node has one presence state.

| State | Meaning | Drawing |
| --- | --- | --- |
| `present_current` | The vault holds a current figure | Solid orb |
| `present_stale` | The vault holds a figure whose statement is old | Dashed freshness halo |
| `inferred_absent` | A pay stub or checking outflow names an account or loan whose statement is not yet in the vault | Named ghost after the unseen ring is expanded |
| `declared_absent` | The person has said this node is not theirs | Stays out of sight |

`inferred_absent` is a blind spot, not a zero balance. `declared_absent`
does not render.

## Empty vaults, ghosts, and Full anatomy

An empty vault shows four quiet silhouettes: Income, Cash, Investments,
and Debt. They disappear as soon as a real statement arrives.

A populated Desk draws only nodes the vault holds, plus evidence-driven
gaps. A checking outflow or pay stub can imply a missing statement. Each
gap is named from the counterparty or issuer in the record. An internal
account code never appears on the Desk. A citation that already belongs
to a held account is not drawn again. If the record does not name the
gap, the Desk leaves it out. The Desk does not keep unused slots such as
Trust or Mortgage on screen for a household that has no such record.

Evidence-backed gaps collapse into one quiet dashed ring, labelled by
count, such as `9 unseen accounts`. Real orbs dominate. Clicking the ring
expands the named ghosts; clicking it again collapses them. The Missing
or stale viewpoint may expand the ring while that viewpoint is lit.

**Full anatomy** is an understated text control beside The Body. It stays
off until asked, shows **off** or **on** beside the label, and previews
every supported slot as a translucent template, distinct from live orbs.

## Connections

Four typed connections. A connection is not a posting.

| Type | Meaning |
| --- | --- |
| `flow` | Verified money movement |
| `collateral` | Debt secured by an asset, so equity is first-class |
| `protection` | A policy shielding an asset, household, or trust |
| `reconciliation` | An annual document that reconciles a monthly stream, such as a W-2 against pay stubs or a 1098 against a mortgage |

## Zoom and scale

When a zone or membrane holds 3 to 12 nodes, those nodes render directly.

When a container holds 15 or more nodes, a trust, a business, or a crowded
role group folds into one composite orb. Clicking the composite expands it.

The same rule applies at each nesting level.

## Visual health

Three channels. Hue is not health. Green and red are not the health
grammar.

**Hue is structural role**

- Mineral sea-glass or teal: liquidity
- Slate-sage: compounding and real assets
- Warm sandstone: secured or structured obligations, such as a mortgage.
  That is structural weight, not an alarm.
- Muted clay or terracotta: high-friction unsecured or revolving drag

**Vitality, chroma, and tension rings are health**

When ratios are healthy, the orb is calm, luminous, and low-chroma.
Deepening warmth or a subtle tension ring appears only at a true pressure
point: thin cash runway, high utilization, or rising drag.

**Clarity and dashed halos are data state**

A dashed halo marks stale data or an inferred-absent blind spot. It does
not mark a bad balance.

## Viewpoint answers

A question does not open a card over the body. It changes the body's
viewpoint. The organs the question is about stay lit. The rest recede in
opacity and chroma and stay on screen.

The locked figure sits under the relevant organ or membrane. The
explanation follows as a second beat of one or two short financial
sentences. Every figure comes from locked vault facts. Missing data is
never drawn as zero.

Net worth lights every live orb and writes the total under the body.
Home equity lights Home and nested Mortgage and states equity with gross
and mortgage. Missing or stale lights the dashed halos and summarizes
those organs. Paycheck and dependency light the wage flow threads and
their dependents. Legal questions highlight the Individual, Joint, or
Trust membranes. Strain lights the strain rings and summarizes the lit
organs. Each lit strain organ states its locked reason when the vault
holds one.

A quiet `Back` word, or Esc, returns to the full body.

## Evidence sheets

Opening a figure's source brings the attesting statement forward as a
sheet beside the orb it backs up. The body stays on screen. The page and
the figure stay linked. There is no evidence drawer.

## Intake and paper

Dropping a file anywhere on the canvas and using Attach do the same
thing. Neither gesture opens a Documents page. Import progress is a
ghost sheet that settles into the orb it posted to, or creates that
orb. A parked statement with no reader chosen is a dashed sheet that
says "Saved. No reader chosen." Voice intake stays a pulse on the
horizon field.

`documents` zooms a ring of sheets around the body. Each sheet is a
small rectangle with issuer and period. Opening one brings it forward
beside its orb. The body stays on screen. A quiet `Back` word, or Esc,
returns to the full body.

## Transactions and review

`transactions` brightens the flow threads. A movement is a dated
whisper on its thread. The Desk does not draw a ledger table.

`review` puts strain or watch on the organ that needs a decision, with
the question beneath that orb. The body stays on screen.

## Consent

A consent card tightens the membrane of the organ or vault it affects.
The facts sit on the canvas. Approve and Decline are text. There is no
dimmed backdrop, no floating dialog, and no header bar. Esc declines.

## Errors

A failed read draws a dashed halo on the organ that failed, or on the
paper ring for a documents read. One sentence and a `Retry` word sit
with that halo. These flows do not use an orange banner.

## Ratios

A locked ratio is written as a percentage. Utilization `0.0884` reads
as `utilization 8.8%`. Missing data is never drawn as zero.

## Next sample scope

The next milestone after 0.2.0 expands Alex Morgan's six-month sample
vault to include pay stubs, a W-2, a mortgage, a personal loan, a 401(k),
an HSA, a joint account, and a trust.
