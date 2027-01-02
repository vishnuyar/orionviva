import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, approveConsent, horizonSubmit, installResponsiveMatchMedia, moments, openSample } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Stage 1 Desk", () => {
  it("opens the sample vault onto a chromeless Desk with the Financial Body and Horizon Intake", async () => {
    const view = await openSample();
    expect(view.container.querySelector(".desk-shell")).not.toBeNull();
    expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Everyday Checking/ })).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Household Card/ })).toBeInTheDocument();
    expect(view.container.querySelector(".hero-amount")).toBeNull();
    expect(view.container.querySelector(".coverage-grid")).toBeNull();
    expect(view.container.querySelector(".sample-frame")).toBeNull();
    expect(view.getByText(/Fictional records/)).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Leave" })).toBeInTheDocument();
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Attach a statement" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Ask by voice" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(view.getByRole("button", { name: "Ask by voice" }));
    expect(view.getByText("Voice intake is unavailable in this runtime.")).toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Transactions" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Statements" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Trust & settings" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Add statement" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    horizonSubmit("accounts");
    await waitFor(() => expect(view.getByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument());
    expect(view.queryByRole("button", { name: "← Back to Desk" })).not.toBeInTheDocument();
  });

  it("keeps sourced figures on the Body and never draws a missing balance as zero", async () => {
    const view = await openSample();
    expect(view.getByRole("button", { name: /unseen account/ })).toBeInTheDocument();
    expect(view.queryByRole("button", { name: /Rainy Day Savings/ })).not.toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: /unseen account/ }));
    expect(view.getByRole("button", { name: /Rainy Day Savings/ })).toHaveTextContent("No statement");
    fireEvent.click(view.getByRole("button", { name: /unseen account/ }));
    fireEvent.click(view.getByRole("button", { name: /Everyday Checking, USD 3,081.45/ }));
    expect(view.container.querySelector(".financial-body-whisper")?.textContent).toContain("USD 3,081.45");
    expect(view.container.querySelector(".financial-body-whisper")?.textContent).toMatch(/Source /);
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("answers a Horizon question as a viewpoint on the body, with the locked figure then the explanation", async () => {
    const view = await openSample();
    horizonSubmit("What does my net worth include?");
    await waitFor(() => expect(view.container.querySelector(".financial-body-lock-figure")?.textContent).toContain("net worth"));
    expect(view.container.querySelector(".financial-body-lock")?.textContent).toContain("USD 17,486.45");
    expect(view.container.querySelector(".ephemeral-surface-horizon")).toBeNull();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Back" })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    expect(view.container.querySelector(".financial-body-lock")).toBeNull();
  });

  it("does not open a modal when Horizon is given the word ask", async () => {
    const view = await openSample();
    horizonSubmit("ask");
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument();
  });
});

describe("Stage 5 Consent Cards and retired chrome", () => {
  it("asks before leaving the sample vault and declines on Escape", async () => {
    const view = await openSample();
    fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]);
    expect(view.getByRole("region", { name: `${moments.sample_frame_leave}?` })).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector(".conversation-backdrop, .navigation-backdrop")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(view.getByRole("status")).toHaveTextContent("Declined. The vault is unchanged.");
    expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument();
  });

  it("opens Settings from Horizon without Back to Desk, vault form, or v0.1 navigation chrome", async () => {
    const view = await openSample();
    horizonSubmit("settings");
    await waitFor(() => expect(view.getByRole("heading", { name: "Trust & settings", level: 1 })).toBeInTheDocument());
    expect(view.queryByRole("button", { name: "← Back to Desk" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Open local vault" })).not.toBeInTheDocument();
    expect(view.queryByText("Start with a private vault")).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Add statement" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(view.container.querySelector(".sidebar, .topbar, #primary-navigation")).toBeNull();
    horizonSubmit("desk");
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
    await waitFor(() => expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument());
  });

  it("holds a model explanation until Approve, Keep local, or Decline", async () => {
    const view = await openSample({ settings: { adapter: "openai-compatible", model: "a-pinned-1", base_url: "https://model.example/v1", key_set: true, can_send: true } });
    horizonSubmit("What does my net worth include?");
    expect(view.getByRole("region", { name: "Send locked facts off this computer?" })).toBeInTheDocument();
    expect(view.getByText("Would leave this computer")).toBeInTheDocument();
    expect(view.getByText("Stays on this computer")).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Keep local" }));
    expect(view.getByRole("status")).toHaveTextContent("Kept on this computer. Nothing was sent.");
    await waitFor(() => expect(view.container.querySelector(".financial-body-lock")).not.toBeNull());
  });

  it("approves leaving the sample vault from the Consent Card", async () => {
    const view = await openSample();
    fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]);
    approveConsent();
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument());
    expect(view.queryByRole("button", { name: "Individual" })).not.toBeInTheDocument();
  });
});
