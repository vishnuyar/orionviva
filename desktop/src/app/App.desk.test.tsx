import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, approveConsent, horizonSubmit, installResponsiveMatchMedia, moments, openSample } from "./App.testSupport";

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
    expect(view.getByRole("button", { name: "Ask by voice" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(view.getByRole("button", { name: "Ask by voice" }));
    expect(view.getByText("Voice intake is unavailable in this runtime.")).toBeInTheDocument();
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

  it("opens generative evidence on The Desk from net worth, an account, and a covered month", async () => {
    const view = await openSample();
    fireEvent.click(view.getByRole("button", { description: "View the evidence for net worth in USD." }));
    expect(view.container.querySelector(".ephemeral-surface")).not.toBeNull();
    expect(view.container.querySelector("#ephemeral-surface-title")).toHaveTextContent("Net worth");
    expect(view.getByText("USD 17,486.45", { selector: ".ephemeral-figure" })).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    expect(view.container.querySelector(".ephemeral-surface")).toBeNull();

    const checking = [...view.container.querySelectorAll<HTMLElement>(".account-card-button")].find((button) => button.textContent?.includes("Everyday Checking"));
    fireEvent.click(checking!);
    await waitFor(() => expect(view.getByRole("heading", { name: "Everyday Checking" })).toBeInTheDocument());
    expect(view.getByText("USD 3,081.45", { selector: ".ephemeral-figure" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(view.container.querySelector(".ephemeral-surface")).toBeNull();

    const covered = await view.findByRole("gridcell", { name: "Everyday Checking · Jun" });
    fireEvent.click(covered);
    await waitFor(() => expect(view.getByRole("heading", { name: "Everyday Checking · Jun" })).toBeInTheDocument());
    expect(view.container.querySelector(".ephemeral-surface")).not.toBeNull();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("answers a Horizon question with locked vault facts above the explanation", async () => {
    const view = await openSample();
    horizonSubmit("What does my net worth include?");
    await waitFor(() => expect(view.container.querySelector(".ephemeral-surface-horizon")).not.toBeNull());
    expect(view.getByText("Locked vault facts")).toBeInTheDocument();
    expect(view.container.querySelector(".ephemeral-surface .ephemeral-figure")?.textContent?.trim()).toBeTruthy();
    expect(view.container.querySelector(".ephemeral-surface")?.textContent).toContain("USD 17,486.45");
    expect(view.getByText("Explanation")).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

describe("Stage 5 Consent Cards and retired chrome", () => {
  it("asks before leaving the sample vault and declines on Escape", async () => {
    const view = await openSample();
    fireEvent.click(view.getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    expect(view.getByRole("region", { name: `${moments.sample_frame_leave}?` })).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector(".conversation-backdrop, .navigation-backdrop")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(view.getByRole("status")).toHaveTextContent("Declined. The vault is unchanged.");
    expect(view.getByText("USD 17,486.45", { selector: ".hero-amount" })).toBeInTheDocument();
  });

  it("opens Settings from Horizon with Back to Desk and no v0.1 navigation chrome", async () => {
    const view = await openSample();
    horizonSubmit("settings");
    await waitFor(() => expect(view.getByRole("heading", { name: "Trust & settings", level: 1 })).toBeInTheDocument());
    expect(view.getByRole("button", { name: "← Back to Desk" })).toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Add statement" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(view.container.querySelector(".sidebar, .topbar, #primary-navigation")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "← Back to Desk" }));
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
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
    await waitFor(() => expect(view.container.querySelector(".ephemeral-surface-horizon")).not.toBeNull());
  });

  it("approves leaving the sample vault from the Consent Card", async () => {
    const view = await openSample();
    fireEvent.click(view.getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    approveConsent();
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument());
    expect(view.queryByText("USD 17,486.45")).not.toBeInTheDocument();
  });
});
