import { describe, expect, it } from "vitest";
import { adaptFinancialBody, financialBodyExpanded } from "./financial-body";

const health = { role: "liquidity", vitality: { state: "calm", metrics: [] }, clarity: { state: "fresh", as_of: "2021-06-30" } };

function node(overrides: Record<string, unknown> = {}) {
  return {
    id: "acct:cash", kind: "liquidity", parent_id: "entity:individual", name: "Cash",
    presence: "present_current", membrane: null, figure: { amount: "4.00", display: "USD 4.00", currency: "USD", as_of: "2021-06-30", grade: "corroborated", doc_id: "doc-1" },
    health, inferred_from: null, rollup: { gross_assets_display: "USD 4.00", gross_liabilities_display: "", net_equity_display: "USD 4.00", liquidity_display: "USD 4.00", complete: true },
    ...overrides,
  };
}

describe("adaptFinancialBody", () => {
  it("keeps a missing ghost figure absent and never writes a zero", () => {
    const data = adaptFinancialBody({
      contract: "FinancialBody.v1", read_on: "2021-06-30", roots: ["entity:individual"],
      nodes: [
        node({ id: "entity:individual", kind: "entity", parent_id: null, name: "Alex Morgan", membrane: "individual", figure: null, health: { role: "legal_membrane", vitality: { state: "calm" }, clarity: { state: "fresh" } } }),
        node({ id: "protection:cover", kind: "protection", name: "Cover", presence: "inferred_absent", figure: null, health: { role: "protection", vitality: { state: "calm" }, clarity: { state: "inferred" } }, inferred_from: { description: "Cover premium" }, rollup: { net_equity_display: "", complete: false } }),
      ],
      declared_absent: [],
      connections: [],
    });
    expect(data?.nodes[1]?.figure).toBeNull();
    expect(data?.nodes[1]?.inferredFrom).toBe("Cover premium");
    expect(JSON.stringify(data)).not.toMatch(/USD 0/);
    expect(financialBodyExpanded(data!)).toBe(false);
  });

  it("marks a stale May figure with its month cue", () => {
    const data = adaptFinancialBody({
      contract: "FinancialBody.v1", read_on: "2021-06-30", roots: [],
      nodes: [node({ presence: "present_stale", figure: { amount: "10.00", display: "USD 10.00", currency: "USD", as_of: "2021-05-31", grade: "corroborated", doc_id: "sav" }, health: { role: "liquidity", vitality: { state: "calm" }, clarity: { state: "stale", as_of: "2021-05-31" } } })],
      connections: [],
    });
    expect(data?.nodes[0]?.ageCue).toBe("May");
  });

  it("keeps locked vitality metrics for a strain reason", () => {
    const data = adaptFinancialBody({
      contract: "FinancialBody.v1", read_on: "2021-06-30", roots: [],
      nodes: [node({ health: { role: "high_friction_drag", vitality: { state: "strain", metrics: [{ name: "apr_drag", value: "18.99" }] }, clarity: { state: "fresh", as_of: "2021-06-30" } } })],
      connections: [],
    });
    expect(data?.nodes[0]?.metrics).toEqual([{ name: "apr_drag", value: "18.99" }]);
  });
});
