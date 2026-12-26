import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EphemeralSurface } from "./EphemeralSurface";
import type { EphemeralEvidence } from "../../surface/ephemeral";

const evidence: EphemeralEvidence = {
  title: "Cash account",
  figure: "USD 4.00",
  figureMissing: false,
  asOf: "2026-06-30",
  gradeLabel: "corroborated",
  status: "Stood behind.",
  accounts: [{ key: "acct:cash", label: "Cash account", value: "USD 4.00", missing: false }],
  entries: [{ key: "m1", label: "2026-06-22 · Transfer", value: "USD 1.00", missing: false }],
  sources: [{ targetDocumentId: "doc-1", label: "cash-2026-06.pdf", relation: "attests", page: "1" }],
  notes: ["Balance lineage: reconciled."],
  inspect: "accounts",
  inspectLabel: "Accounts",
  placement: "desk",
};

describe("EphemeralSurface", () => {
  it("renders vault evidence on a desk surface and keeps a missing as-of explicit", () => {
    const view = render(<EphemeralSurface evidence={evidence} onDismiss={vi.fn()} onInspect={vi.fn()} onOpenSource={vi.fn()} />);
    expect(view.getByRole("heading", { name: "Cash account" })).toBeInTheDocument();
    expect(view.getByText("USD 4.00", { selector: ".ephemeral-figure" })).toBeInTheDocument();
    expect(view.getByText("As of 2026-06-30")).toBeInTheDocument();
    expect(view.getByText("2026-06-22 · Transfer")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "cash-2026-06.pdf" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Accounts" })).toBeInTheDocument();
    expect(view.container.querySelector(".ephemeral-surface-horizon")).toBeNull();
  });

  it("places a Horizon answer above the intake bar", () => {
    const view = render(<EphemeralSurface evidence={{ ...evidence, title: "What moved?", figure: "Cash moved.", placement: "horizon", inspect: "activity", inspectLabel: "Transactions" }} onDismiss={vi.fn()} onInspect={vi.fn()} onOpenSource={vi.fn()} />);
    expect(view.container.querySelector(".ephemeral-surface-horizon")).not.toBeNull();
    expect(view.getByText("Cash moved.")).toBeInTheDocument();
  });

  it("says when the as-of date was not supplied", () => {
    const view = render(<EphemeralSurface evidence={{ ...evidence, asOf: "" }} onDismiss={vi.fn()} onInspect={vi.fn()} onOpenSource={vi.fn()} />);
    expect(view.getByText("As-of date unreported")).toBeInTheDocument();
  });
});
