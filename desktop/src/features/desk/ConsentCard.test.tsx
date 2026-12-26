import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { importConsent, modelConsent } from "../../surface/consent";
import { ConsentCard } from "./ConsentCard";

describe("ConsentCard", () => {
  it("shows import scope and records Approve or Decline without a modal backdrop", () => {
    const onDecide = vi.fn();
    const view = render(<ConsentCard request={importConsent(["/chosen/first.pdf"])} settlement={null} onDecide={onDecide} />);
    expect(view.getByRole("region", { name: "Import this statement?" })).toBeInTheDocument();
    expect(view.getByText("first.pdf")).toBeInTheDocument();
    expect(view.getByText("Stays on this computer")).toBeInTheDocument();
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector(".conversation-backdrop, .evidence-backdrop, .navigation-backdrop")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Approve" }));
    expect(onDecide).toHaveBeenCalledWith("approved");
    fireEvent.click(view.getByRole("button", { name: "Decline" }));
    expect(onDecide).toHaveBeenCalledWith("declined");
  });

  it("declines on Escape and offers Keep local for a model send", () => {
    const onDecide = vi.fn();
    const view = render(<ConsentCard request={modelConsent("What moved?", [{ label: "Net worth", value: "USD 4.00" }], "a-pinned-1")} settlement={null} onDecide={onDecide} />);
    expect(view.getByText("Would leave this computer")).toBeInTheDocument();
    expect(view.getByText("Net worth: USD 4.00")).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Keep local" }));
    expect(onDecide).toHaveBeenCalledWith("kept_local");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDecide).toHaveBeenCalledWith("declined");
  });

  it("shows the settled confirmation and hides the decision buttons", () => {
    const view = render(<ConsentCard request={importConsent(["/chosen/first.pdf"])} settlement={{ decision: "declined", message: "Declined. Nothing was added." }} onDecide={vi.fn()} />);
    expect(view.getByRole("status")).toHaveTextContent("Declined. Nothing was added.");
    expect(view.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });
});
