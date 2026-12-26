import { describe, expect, it } from "vitest";
import { anatomyBody, bodyHasLiveNodes, bodyNodeSlot, emptySilhouetteBody } from "./body-anatomy";
import type { BodyNodeView, FinancialBodyData } from "./types";

function node(overrides: Partial<BodyNodeView> & Pick<BodyNodeView, "id" | "name">): BodyNodeView {
  return {
    kind: "liquidity", parentId: "", presence: "present_current", membrane: "", role: "liquidity",
    vitality: "calm", clarity: "fresh", ageCue: "", figure: { amount: "10.00", display: "USD 10.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "doc" },
    inferredFrom: "", rollup: null, ...overrides,
  };
}

describe("body anatomy", () => {
  it("treats an entity-only graph as empty and builds four silhouettes", () => {
    const empty: FinancialBodyData = { contract: "FinancialBody.v1", readOn: "2021-06-30", roots: ["entity:individual"], nodes: [node({ id: "entity:individual", name: "Individual", kind: "entity", role: "legal_membrane", membrane: "individual", figure: null })], declaredAbsent: [], connections: [] };
    expect(bodyHasLiveNodes(empty)).toBe(false);
    expect(emptySilhouetteBody().nodes.map((item) => item.name)).toEqual(["Income", "Cash", "Investments", "Debt"]);
    expect(emptySilhouetteBody().nodes.every((item) => item.figure === null)).toBe(true);
  });

  it("adds missing template slots without inventing a zero figure", () => {
    const live: FinancialBodyData = {
      contract: "FinancialBody.v1", readOn: "2021-06-30", roots: ["entity:individual"],
      nodes: [
        node({ id: "entity:individual", name: "Alex", kind: "entity", role: "legal_membrane", membrane: "individual", figure: null }),
        node({ id: "checking", name: "Harborline Checking", parentId: "entity:individual" }),
      ],
      declaredAbsent: [], connections: [],
    };
    const anatomy = anatomyBody(live);
    expect(anatomy.nodes.some((item) => item.id === "checking")).toBe(true);
    const trust = anatomy.nodes.find((item) => item.membrane === "trust");
    expect(trust).toBeTruthy();
    expect(bodyNodeSlot(trust!)).toBe("template");
    expect(anatomy.nodes.filter((item) => bodyNodeSlot(item) === "template").every((item) => item.figure === null)).toBe(true);
    expect(JSON.stringify(anatomy)).not.toMatch(/USD 0/);
  });
});
