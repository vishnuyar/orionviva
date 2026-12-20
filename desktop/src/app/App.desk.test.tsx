import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, installResponsiveMatchMedia, openSample } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Stage 1 Desk", () => {
  it("opens the sample vault onto the Desk with a live net worth, horizon ask, and quiet access to existing views", async () => {
    const view = await openSample();
    expect(view.container.querySelector(".desk-shell")).not.toBeNull();
    expect(view.getByText("USD 17,486.45", { selector: ".hero-amount" })).toBeInTheDocument();
    expect(view.getByLabelText("Ask about this vault")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Voice intake is unavailable in this runtime" })).toHaveAttribute("aria-disabled", "true");
    expect(view.getByRole("button", { name: "Accounts" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Transactions" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Statements" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Trust & settings" })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Accounts" }));
    await waitFor(() => expect(view.getByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument());
  });
});
