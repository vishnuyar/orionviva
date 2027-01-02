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
| `inferred_absent` | A pay stub or checking outflow names an account or loan whose statement is not yet in the vault | Quiet ghost orb |
| `declared_absent` | The person has said this node is not theirs | Stays out of sight |

`inferred_absent` is a blind spot, not a zero balance. `declared_absent`
does not render.

## Empty vaults, ghosts, and Full anatomy

An empty vault shows four quiet silhouettes: Income, Cash, Investments,
and Debt. They disappear as soon as a real statement arrives.

A populated Desk draws only nodes the vault holds, plus evidence-driven
ghosts. A checking outflow or pay stub can imply a missing statement. Each
ghost is one distinct gap, named from the counterparty or issuer in the
record. An internal account code never appears on the Desk. A citation
that already belongs to a held account is not drawn again. If the record
does not name the gap, the Desk leaves it out. The Desk does not keep
unused slots such as Trust or Mortgage on screen for a household that has
no such record.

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

## Next sample scope

The next milestone after 0.2.0 expands Alex Morgan's six-month sample
vault to include pay stubs, a W-2, a mortgage, a personal loan, a 401(k),
an HSA, a joint account, and a trust.
