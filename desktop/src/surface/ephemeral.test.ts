import { describe, expect, it } from "vitest";
import { accountEvidence, answerEvidence, coverageEvidence, groupEvidence, netWorthEvidence } from "./ephemeral";
import type { AccountView, FeatureResult, FigureView, OverviewData } from "./types";

const proof = { emphasis: "routine" as const, reasons: [], qualifications: [] };

function figure(overrides: Partial<FigureView> = {}): FigureView {
  return {
    id: "USD", display: "USD 10.00", exactValue: "10.00", currency: "USD", measure: "net_worth",
    grade: "corroborated", gradeLabel: "corroborated", gradeDescription: "Stood behind.",
    proofPresentation: proof, asOf: "2026-06-30", coverage: ["This total covers USD."], caveats: [], evidenceLinks: [],
    ...overrides,
  };
}

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    id: "acct:cash", name: "Cash account", maskedNumber: "", kind: "depository", measure: "balance",
    exactValue: "4.00", currency: "USD", display: "USD 4.00", grade: "corroborated", gradeLabel: "corroborated",
    gradeDescription: "Stood behind.", proofPresentation: proof, note: null, asOf: "2026-06-30", coverage: null,
    provenance: null, evidenceLinks: [], state: "ready",
    ...overrides,
  };
}

const overview: OverviewData = {
  picture: { coverage: "", readOn: "2026-06-30", figures: [figure()], withheld: [], unplaced: [] },
  accounts: [account(), account({ id: "acct:blank", name: "Blank", display: "", grade: "unavailable", asOf: "" })],
};

describe("ephemeral evidence", () => {
  it("shows the live net-worth display and keeps a missing account balance unreported", () => {
    const evidence = netWorthEvidence(overview, "net-worth:USD");
    expect(evidence.figure).toBe("USD 10.00");
    expect(evidence.asOf).toBe("2026-06-30");
    expect(evidence.accounts.map((row) => row.value)).toEqual(["USD 4.00", "Balance unavailable"]);
    expect(evidence.accounts[1]?.missing).toBe(true);
    expect(JSON.stringify(evidence)).not.toMatch(/USD 0/);
  });

  it("keeps a blank group member missing rather than writing a zero", () => {
    const evidence = groupEvidence(overview, "Cash", overview.accounts);
    expect(evidence.accounts[1]?.value).toBe("Balance unavailable");
    expect(evidence.notes).toContain("A missing balance in this group stays unreported.");
  });

  it("reads account entries from the matching ledger and ignores a reply for another account", () => {
    const ledger: FeatureResult<import("./types").AccountLedgerData> = {
      state: "ready",
      data: {
        scope: { kind: "account", accountId: "acct:other" },
        revision: "r",
        account: { id: "acct:other", name: "Other", maskedNumber: "", type: "depository", currency: "USD", balance: { state: "absent", reason: "no_authoritative_balance_observation" } },
        coverage: { state: "continuous", runs: [], gaps: [] },
        reconciliation: { balance: "not_established", overlap: { state: "none_observed", deduplication: { state: "none", policy: "exact_economic_posting_in_overlapping_statements_only", collapsed: [], unresolved: [] }, groups: [] }, runningBalance: { state: "absent", reason: "not_authoritatively_available" } },
        sources: [],
        groups: [{ month: "2026-06", label: "June 2026", movements: [] }],
        page: { limit: 50, returned: 0, remaining: 0, nextCursor: null },
      },
    };
    const evidence = accountEvidence(overview, "acct:cash", ledger, { state: "absent", reason: "not_read" });
    expect(evidence.figure).toBe("USD 4.00");
    expect(evidence.notes).toContain("No statement entries were in this read.");
  });

  it("keeps an uncovered month explicit and does not invent entries", () => {
    const evidence = coverageEvidence(overview, "acct:cash", "2026-05", null, { state: "absent", reason: "not_read" });
    expect(evidence.title).toContain("May");
    expect(evidence.notes).toContain("This month is not covered by a statement in the current ledger read.");
    expect(evidence.entries).toEqual([]);
  });

  it("locks vault facts first and leaves a missing cited figure unreported", () => {
    const evidence = answerEvidence("What moved?", {
      state: "settled", question: "What moved?", authoritative: true,
      result: { state: "settled", outcome: { kind: "completed", message: "Done.", reason: "" } },
      turn: {
        question: "What moved?", text: "Cash moved.", answered: true, status: "answered", outcomeTag: "", refusal: "",
        grade: "corroborated", gradeSentence: "Stood behind.",
        figures: [{ id: "f1", evidenceId: "e1", written: "", grade: "unavailable", what: "The movement", recordIds: [], evidenceLinks: [] }],
        options: [], missing: [], spoken: { maySpeak: false, withheld: "", parts: [], text: "", gradeSentence: "", citationSentence: "", localOnly: "" },
      },
    }, { state: "absent", reason: "not_read" }, { state: "ready", data: overview });
    expect(evidence.figure).toBe("USD 10.00");
    expect(evidence.asOf).toBe("2026-06-30");
    expect(evidence.accounts.some((row) => row.value === "USD 10.00")).toBe(false);
    expect(evidence.accounts.some((row) => row.value === "USD 4.00")).toBe(true);
    expect(evidence.accounts.some((row) => row.value === "Balance unavailable")).toBe(true);
    expect(evidence.accounts.some((row) => row.value === "Figure unavailable")).toBe(true);
    expect(evidence.synthesis?.explanation).toBe("Cash moved.");
    expect(evidence.synthesis?.explanationKind).toBe("deterministic");
    expect(evidence.synthesis?.lockedLead).toBe("Locked vault facts");
    expect(evidence.placement).toBe("horizon");
    expect(JSON.stringify(evidence)).not.toMatch(/USD 0/);
  });

  it("shows the two progress cues while a query is locking and then explaining", () => {
    const locking = answerEvidence("What moved?", { state: "working", question: "What moved?" }, { state: "absent", reason: "not_read" }, { state: "absent", reason: "not_read" }, "locking");
    expect(locking.synthesis?.progress).toBe("Locking vault records…");
    expect(locking.synthesis?.explanation).toBe("");
    const explaining = answerEvidence("What moved?", { state: "working", question: "What moved?" }, { state: "absent", reason: "not_read" }, { state: "ready", data: overview }, "explaining");
    expect(explaining.synthesis?.progress).toBe("Explaining from locked facts…");
    expect(explaining.figure).toBe("USD 10.00");
    expect(explaining.accounts.some((row) => row.value === "USD 4.00")).toBe(true);
  });

  it("labels a model-explained answer separately from a deterministic one", () => {
    const turn = {
      question: "What moved?", text: "Cash moved.", answered: true, status: "answered" as const, outcomeTag: "", refusal: "",
      grade: "corroborated", gradeSentence: "Stood behind.",
      figures: [], options: [], missing: [], spoken: { maySpeak: false, withheld: "", parts: [], text: "", gradeSentence: "", citationSentence: "", localOnly: "" },
    };
    const ask = {
      state: "settled" as const, question: "What moved?", authoritative: true,
      result: { state: "settled" as const, outcome: { kind: "completed" as const, message: "Done.", reason: "" } },
      turn,
    };
    expect(answerEvidence("What moved?", ask, { state: "absent", reason: "not_read" }, { state: "ready", data: overview }, "settled", true).synthesis?.explanationLabel).toBe("Model-explained from the locked facts.");
    expect(answerEvidence("What moved?", ask, { state: "absent", reason: "not_read" }, { state: "ready", data: overview }, "settled", false).synthesis?.explanationLabel).toBe("Deterministic answer from the locked facts.");
  });
});
