import { describe, expect, it } from "vitest";
import { paperSheets } from "./body-paper";
import type { FinancialBodyData, SurfaceDocument } from "./types";

const document: SurfaceDocument = {
  id: "doc-1", name: "checking-2021-06.pdf", state: "Resolved", phaseLabel: "Parked", detail: "bank_statement",
  source: "Original available", pages: "", provenance: "", evidenceLinks: [], reading: "never_read",
  contribution: "It attested USD 10.00 on acct:checking, good as of 2021-06-30.",
};

const body: FinancialBodyData = {
  contract: "FinancialBody.v1", readOn: "2021-06-30", roots: ["entity:individual"], declaredAbsent: [], connections: [],
  nodes: [{
    id: "acct:checking", kind: "liquidity", parentId: "entity:individual", name: "Everyday Checking",
    presence: "present_current", membrane: "", role: "liquidity", vitality: "calm", clarity: "fresh",
    ageCue: "", inferredFrom: "", rollup: null,
    figure: { amount: "10.00", display: "USD 10.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "doc-1", filename: "checking-2021-06.pdf" },
  }],
};

describe("paperSheets", () => {
  it("names issuer and period from the orb the statement backs", () => {
    expect(paperSheets([document], body)).toEqual([{
      id: "doc-1", issuer: "Everyday Checking", period: "2021-06-30", parked: true, nodeId: "acct:checking", filename: "checking-2021-06.pdf",
    }]);
  });

  it("keeps an older statement on its orb without using an internal account code", () => {
    const older: SurfaceDocument = {
      ...document, id: "doc-older", name: "D0002-checking-CHECK-A-2021-01-31.pdf",
      contribution: "It attested USD 10.00 on Everyday Checking, good as of 2021-01-31.",
    };
    expect(paperSheets([older], body)).toEqual([{
      id: "doc-older", issuer: "Everyday Checking", period: "2021-01-31", parked: true, nodeId: "acct:checking", filename: "D0002-checking-CHECK-A-2021-01-31.pdf",
    }]);
  });
});
