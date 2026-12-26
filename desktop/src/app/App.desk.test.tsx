import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, horizonSubmit, installResponsiveMatchMedia, openSample } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Stage 1 Desk", () => {
  it("opens the sample vault onto a chromeless Desk with Living Brief and Horizon Intake", async () => {
    const view = await openSample();
    expect(view.container.querySelector(".desk-shell")).not.toBeNull();
    expect(view.getByText("USD 17,486.45", { selector: ".hero-amount" })).toBeInTheDocument();
    expect(view.getByText("USD 3,081.45", { selector: ".account-amount" })).toBeInTheDocument();
    expect(view.container.querySelector(".spatial-weight")).not.toBeNull();
    expect(view.container.querySelector(".coverage-grid")).not.toBeNull();
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Attach a statement" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Voice intake is unavailable in this runtime" })).toHaveAttribute("aria-disabled", "true");
    expect(view.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Transactions" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Statements" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Trust & settings" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Add statement" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    horizonSubmit("accounts");
    await waitFor(() => expect(view.getByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument());
    expect(view.getByRole("button", { name: "← Back to Desk" })).toBeInTheDocument();
  });
});
