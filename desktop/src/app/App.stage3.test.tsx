import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, horizonSubmit, installResponsiveMatchMedia, openSample } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1280); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Stage 3 intake, paper, and consent", () => {
  it("keeps the Body canvas for documents, transactions, and review", async () => {
    const view = await openSample();
    horizonSubmit("documents");
    await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
    expect(view.container.querySelector(".financial-body-documents")).not.toBeNull();
    expect(view.queryByRole("heading", { name: "Add a statement" })).not.toBeInTheDocument();
    horizonSubmit("transactions");
    await waitFor(() => expect(view.container.querySelector(".financial-body-transactions")).not.toBeNull());
    expect(view.queryByRole("searchbox")).not.toBeInTheDocument();
    horizonSubmit("review");
    await waitFor(() => expect(view.container.querySelector(".financial-body-review")).not.toBeNull());
    expect(view.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("asks leave-sample consent without a dimmed backdrop or header bar", async () => {
    const view = await openSample();
    fireEvent.click(view.getByRole("button", { name: "Leave" }));
    expect(view.getByRole("region", { name: "Leave the sample vault?" })).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector(".conversation-backdrop, .navigation-backdrop, .sample-frame")).toBeNull();
    expect(view.container.querySelector(".consent-card h2")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(view.getByText("Declined. The vault is unchanged.")).toBeInTheDocument();
  });
});
