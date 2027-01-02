import { describe, expect, it } from "vitest";
import { layoutFinancialBody } from "./body-layout";
import type { BodyNodeView, FinancialBodyData } from "./types";

function node(overrides: Partial<BodyNodeView> & Pick<BodyNodeView, "id" | "name">): BodyNodeView {
  return {
    kind: "liquidity", parentId: "", presence: "present_current", membrane: "", role: "liquidity",
    vitality: "calm", clarity: "fresh", ageCue: "", figure: { amount: "10.00", display: "USD 10.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "doc" },
    inferredFrom: "", rollup: null, ...overrides,
  };
}

const data: FinancialBodyData = {
  contract: "FinancialBody.v1",
  readOn: "2021-06-30",
  roots: ["entity:individual", "entity:joint"],
  nodes: [
    node({ id: "entity:individual", name: "Alex Morgan", kind: "entity", role: "legal_membrane", membrane: "individual", figure: null }),
    node({ id: "home", name: "Home", kind: "real_asset", role: "real_asset", parentId: "entity:individual", figure: { amount: "720000.00", display: "USD 720,000.00", currency: "USD", asOf: "2021-06-01", grade: "corroborated", docId: "home" } }),
    node({ id: "mortgage", name: "Mortgage", kind: "obligation", role: "secured_obligation", parentId: "home", figure: { amount: "-618000.00", display: "-USD 618,000.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "mtg" } }),
    node({ id: "entity:joint", name: "Household", kind: "entity", role: "legal_membrane", membrane: "joint", figure: null }),
    node({ id: "joint", name: "Joint", parentId: "entity:joint", figure: { amount: "12400.00", display: "USD 12,400.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "joint" } }),
  ],
  declaredAbsent: [],
  connections: [],
};

describe("layoutFinancialBody", () => {
  it("nests the mortgage inside the home and keeps membranes apart", () => {
    const layout = layoutFinancialBody(data, "");
    const home = layout.orbs.find((orb) => orb.id === "home");
    const mortgage = layout.orbs.find((orb) => orb.id === "mortgage");
    expect(home).toBeTruthy();
    expect(mortgage?.nested).toBe(true);
    expect(mortgage!.diameter).toBeLessThan(home!.diameter);
    const dx = mortgage!.x - home!.x;
    const dy = mortgage!.y - home!.y;
    expect(Math.sqrt(dx * dx + dy * dy) + mortgage!.diameter / 2).toBeLessThanOrEqual(home!.diameter / 2 + 1);
    expect(layout.membranes.map((item) => item.label).sort()).toEqual(["individual", "joint"]);
    const withGhost: FinancialBodyData = { ...data, nodes: [...data.nodes, node({ id: "ghost", name: "Gap", parentId: "entity:individual", presence: "inferred_absent", figure: null })] };
    const collapsed = layoutFinancialBody(withGhost, "");
    expect(collapsed.orbs.some((orb) => orb.id === "ghost")).toBe(false);
    expect(collapsed.orbs.some((orb) => orb.id === "unseen:cluster")).toBe(true);
    expect(layoutFinancialBody(withGhost, "", 1104, 536, true).orbs.some((orb) => orb.id === "ghost")).toBe(true);
    expect(layoutFinancialBody(withGhost, "", 1104, 536, true).orbs.some((orb) => orb.id === "unseen:cluster")).toBe(true);
    expect(layout.width).toBe(1104);
    const left = Math.min(...layout.membranes.map((item) => item.x));
    const right = Math.max(...layout.membranes.map((item) => item.x + item.width));
    expect(left).toBeGreaterThan(40);
    expect(1104 - right).toBeGreaterThan(40);
  });

  it("scales a small card below a large retirement balance", () => {
    const scaled = {
      ...data,
      nodes: [
        ...data.nodes,
        node({ id: "card", name: "Card", kind: "obligation", role: "high_friction_drag", parentId: "entity:individual", figure: { amount: "442.00", display: "USD 442.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "card" } }),
        node({ id: "retire", name: "Retirement", kind: "growth", role: "growth", parentId: "entity:individual", figure: { amount: "156000.00", display: "USD 156,000.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "401k" } }),
      ],
    };
    const layout = layoutFinancialBody(scaled, "");
    const card = layout.orbs.find((orb) => orb.id === "card");
    const retire = layout.orbs.find((orb) => orb.id === "retire");
    expect(card!.diameter).toBeLessThan(retire!.diameter - 8);
  });

  it("zooms a focused home so nested liability stays inside", () => {
    const layout = layoutFinancialBody(data, "home", 800, 480);
    expect(layout.focusId).toBe("home");
    expect(layout.orbs.map((orb) => orb.id).sort()).toEqual(["home", "mortgage"]);
  });
});
