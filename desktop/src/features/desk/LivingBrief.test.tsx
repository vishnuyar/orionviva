import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AccountView, ActivityData, FeatureResult, FigureView, OverviewData, ReviewData } from "../../surface/types";
import { LivingBrief } from "./LivingBrief";

const proof = { emphasis: "routine" as const, reasons: [], qualifications: [] };

function figure(overrides: Partial<FigureView> = {}): FigureView {
  return {
    id: "net", display: "USD 10.00", exactValue: "10.00", currency: "USD", measure: "net_worth",
    grade: "corroborated", gradeLabel: "corroborated", gradeDescription: "Stood behind.",
    proofPresentation: proof, asOf: "2026-06-30", coverage: [], caveats: [], evidenceLinks: [],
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

const overview: FeatureResult<OverviewData> = {
  state: "ready",
  data: {
    picture: { coverage: "", readOn: "2026-06-30", figures: [figure()], withheld: [], unplaced: [{ account: "acct:missing", name: "Held back", sentence: "This account has no figure in this read." }] },
    accounts: [account(), account({ id: "acct:card", name: "Card", kind: "liability", measure: "owed", display: "USD 2.00" }), account({ id: "acct:blank", name: "Blank", display: "", grade: "unavailable" })],
  },
};

const review: FeatureResult<ReviewData> = { state: "absent", reason: "not_read" };
const activity: FeatureResult<ActivityData> = { state: "absent", reason: "not_read" };

describe("LivingBrief", () => {
  it("leads with the vault net worth and flags missing balances without writing a zero", () => {
    const view = render(<LivingBrief result={overview} reviewResult={review} activityResult={activity} selectedAccount="" showVerificationDetails={false} coverageByAccount={{}} onOpenEvidence={vi.fn()} onInspectAccount={vi.fn()} onOpenNetWorth={vi.fn()} onOpenGroup={vi.fn()} onOpenCoverage={vi.fn()} onNavigate={vi.fn()} onAttach={vi.fn()} />);
    expect(view.getByText("USD 10.00", { selector: ".hero-amount" })).toBeInTheDocument();
    expect(view.getAllByText("As of 2026-06-30").length).toBeGreaterThan(0);
    expect(view.getByText("Cash")).toBeInTheDocument();
    expect(view.getAllByText("USD 4.00").length).toBeGreaterThan(0);
    expect(view.getAllByText("USD 2.00").length).toBeGreaterThan(0);
    expect(view.getByText("Held back")).toBeInTheDocument();
    expect(view.getByText("This account has no figure in this read.")).toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/USD 0/);
    expect(view.container.querySelector(".hue-missing")).not.toBeNull();
    expect(view.container.querySelector(".hue-liability")).not.toBeNull();
    expect(view.container.querySelector(".spatial-weight")).not.toBeNull();
    expect(view.container.querySelector(".coverage-grid")).not.toBeNull();
  });
});
