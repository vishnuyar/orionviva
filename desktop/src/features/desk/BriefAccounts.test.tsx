import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AccountView } from "../../surface/types";
import { BriefAccounts } from "./BriefAccounts";

const proof = { emphasis: "routine" as const, reasons: [], qualifications: [] };

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    id: "acct:cash", name: "Cash account", maskedNumber: "", kind: "depository", measure: "balance",
    exactValue: "4.00", currency: "USD", display: "USD 4.00", grade: "corroborated", gradeLabel: "corroborated",
    gradeDescription: "Stood behind.", proofPresentation: proof, note: null, asOf: "2026-06-30", coverage: null,
    provenance: null, evidenceLinks: [], state: "ready",
    ...overrides,
  };
}

describe("BriefAccounts orbs", () => {
  it("opens the same account surface from a large orb and a small labelled orb", () => {
    const onInspectAccount = vi.fn();
    const view = render(<BriefAccounts accounts={[
      account({ id: "acct:savings", name: "Reserve Savings", kind: "savings", display: "USD 132,750.00" }),
      account({ id: "acct:card", name: "Harbor Card", kind: "liability", measure: "owed", display: "USD 442.00" }),
    ]} selectedAccount="" onOpenEvidence={vi.fn()} onInspectAccount={onInspectAccount} onNavigate={vi.fn()} />);
    const savings = view.getByRole("button", { name: "Reserve Savings, USD 132,750.00" });
    const card = view.getByRole("button", { name: "Harbor Card, USD 442.00" });
    expect(savings.closest(".account-orb-inside")).not.toBeNull();
    expect(card.closest(".account-orb-outside")).not.toBeNull();
    expect(card.parentElement?.querySelector(".account-orb-caption")?.textContent).toBe("Harbor Card");
    fireEvent.click(savings);
    fireEvent.click(card);
    expect(onInspectAccount).toHaveBeenNthCalledWith(1, "acct:savings");
    expect(onInspectAccount).toHaveBeenNthCalledWith(2, "acct:card");
  });

  it("keeps a missing balance labelled unavailable and never writes a zero", () => {
    const view = render(<BriefAccounts accounts={[
      account({ id: "acct:blank", name: "Quiet Savings", kind: "savings", display: "", grade: "unavailable" }),
    ]} selectedAccount="acct:blank" onOpenEvidence={vi.fn()} onInspectAccount={vi.fn()} onNavigate={vi.fn()} />);
    expect(view.container.querySelector(".account-orb-missing")).not.toBeNull();
    expect(view.getByRole("button", { name: "Quiet Savings, Amount unavailable from this preview read." })).toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/USD 0/);
    expect(view.getAllByText("Balance unavailable").length).toBeGreaterThan(0);
  });
});
