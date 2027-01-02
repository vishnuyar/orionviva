import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BodyNodeView, FeatureResult, FinancialBodyData } from "../../surface/types";
import { FinancialBody } from "./FinancialBody";

function node(overrides: Partial<BodyNodeView> & Pick<BodyNodeView, "id" | "name">): BodyNodeView {
  return {
    kind: "liquidity", parentId: "", presence: "present_current", membrane: "", role: "liquidity",
    vitality: "calm", clarity: "fresh", ageCue: "", figure: { amount: "10.00", display: "USD 10.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "doc" },
    inferredFrom: "", rollup: { grossAssetsDisplay: "USD 10.00", grossLiabilitiesDisplay: "", netEquityDisplay: "USD 10.00", liquidityDisplay: "USD 10.00", complete: true },
    ...overrides,
  };
}

const data: FinancialBodyData = {
  contract: "FinancialBody.v1",
  readOn: "2021-06-30",
  roots: ["entity:individual", "entity:joint", "entity:trust"],
  nodes: [
    node({ id: "entity:individual", name: "Alex Morgan", kind: "entity", role: "legal_membrane", membrane: "individual", figure: null }),
    node({ id: "home", name: "Primary residence", kind: "real_asset", role: "real_asset", parentId: "entity:individual", figure: { amount: "720000.00", display: "USD 720,000.00", currency: "USD", asOf: "2021-06-01", grade: "corroborated", docId: "home-2021-06" }, rollup: { grossAssetsDisplay: "USD 720,000.00", grossLiabilitiesDisplay: "USD 618,000.00", netEquityDisplay: "USD 102,000.00", liquidityDisplay: "", complete: true } }),
    node({ id: "mortgage", name: "Stonepath mortgage", kind: "obligation", role: "secured_obligation", parentId: "home", figure: { amount: "-618000.00", display: "-USD 618,000.00", currency: "USD", asOf: "2021-06-30", grade: "corroborated", docId: "mortgage-2021-06" } }),
    node({ id: "savings", name: "Fieldstone Savings", parentId: "entity:individual", presence: "present_stale", clarity: "stale", ageCue: "May", figure: { amount: "132750.00", display: "USD 132,750.00", currency: "USD", asOf: "2021-05-31", grade: "corroborated", docId: "sav-2021-05" } }),
    node({ id: "ghost", name: "Hearth Cover", kind: "protection", role: "protection", parentId: "entity:individual", presence: "inferred_absent", clarity: "inferred", figure: null, inferredFrom: "Hearth Cover premium", rollup: null }),
    node({ id: "entity:joint", name: "Morgan household", kind: "entity", role: "legal_membrane", membrane: "joint", figure: null }),
    node({ id: "joint", name: "Household joint checking", parentId: "entity:joint" }),
    node({ id: "entity:trust", name: "Morgan family trust", kind: "entity", role: "legal_membrane", membrane: "trust", figure: null }),
    node({ id: "trust", name: "Trust reserve", parentId: "entity:trust" }),
  ],
  declaredAbsent: [node({ id: "gone", name: "Former brokerage", parentId: "entity:individual", presence: "declared_absent", clarity: "declared_absent", figure: null, kind: "growth", role: "growth" })],
  connections: [{ id: "flow:1", type: "flow", fromId: "home", toId: "mortgage" }],
};

const ready: FeatureResult<FinancialBodyData> = { state: "ready", data };

describe("FinancialBody", () => {
  it("shows membranes, nested mortgage, stale May cue, and a ghost without a zero", () => {
    const view = render(<FinancialBody result={ready} />);
    expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Joint" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Trust" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Primary residence, USD 720,000.00" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Stonepath mortgage, -USD 618,000.00" })).toBeInTheDocument();
    expect(view.getByText("May")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "1 unseen account" })).toBeInTheDocument();
    expect(view.queryByRole("button", { name: /Hearth Cover premium/ })).not.toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "1 unseen account" }));
    expect(view.getByText("No statement")).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Hearth Cover premium/ })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "1 unseen account" }));
    expect(view.queryByRole("button", { name: /Hearth Cover premium/ })).not.toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/USD 0/);
    expect(view.queryByText("Former brokerage")).not.toBeInTheDocument();
  });

  it("zooms into the home and shows provenance without a dialog", () => {
    const view = render(<FinancialBody result={ready} />);
    fireEvent.click(view.getByRole("button", { name: "Primary residence, USD 720,000.00" }));
    expect(view.getByText(/Equity USD 102,000.00/)).toBeInTheDocument();
    expect(view.getByText(/Source home-2021-06/)).toBeInTheDocument();
    expect(view.getAllByText("›").length).toBeGreaterThan(0);
    expect(view.container.querySelector(".financial-body-whisper")?.textContent).toContain(" · ");
    expect(view.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(view.container.querySelector(".financial-body-stage")!);
    expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Individual" }));
    expect(view.getByText("Former brokerage")).toBeInTheDocument();
  });

  it("shows four silhouettes for an empty body and never writes a zero", () => {
    const empty: FeatureResult<FinancialBodyData> = { state: "ready", data: { contract: "FinancialBody.v1", readOn: "2021-06-30", roots: ["entity:individual"], nodes: [node({ id: "entity:individual", name: "Individual", kind: "entity", role: "legal_membrane", membrane: "individual", figure: null })], declaredAbsent: [], connections: [] } };
    const view = render(<FinancialBody result={empty} />);
    expect(view.getByRole("button", { name: "Income" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Cash" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Investments" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Debt" })).toBeInTheDocument();
    expect(view.queryByRole("button", { name: /Full anatomy/ })).not.toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/USD 0/);
  });

  it("does not draw a ghost whose name is an internal account code", () => {
    const coded: FeatureResult<FinancialBodyData> = { state: "ready", data: { ...data, nodes: [...data.nodes, node({ id: "ghost:card-b", name: "CARD-B", presence: "inferred_absent", clarity: "inferred", figure: null, inferredFrom: "Payment to Brightcard CARD-B", rollup: null })] } };
    const view = render(<FinancialBody result={coded} />);
    expect(view.queryByText("CARD-B")).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Primary residence, USD 720,000.00" })).toBeInTheDocument();
  });

  it("toggles Full anatomy template slots and returns to the live Desk", () => {
    const partial: FeatureResult<FinancialBodyData> = { state: "ready", data: { ...data, roots: ["entity:individual", "entity:joint"], nodes: data.nodes.filter((item) => item.membrane !== "trust" && item.parentId !== "entity:trust") } };
    const view = render(<FinancialBody result={partial} />);
    expect(view.queryByRole("button", { name: "Trust" })).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Full anatomy off" })).toHaveAttribute("aria-pressed", "false");
    expect(view.container.querySelector(".body-orb-template")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Full anatomy off" }));
    expect(view.getByRole("button", { name: "Full anatomy on" })).toHaveAttribute("aria-pressed", "true");
    expect(view.getByRole("button", { name: "Trust" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Reserve" })).toBeInTheDocument();
    expect(view.container.querySelector(".body-orb-template")).not.toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Full anatomy on" }));
    expect(view.queryByRole("button", { name: "Trust" })).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Primary residence, USD 720,000.00" })).toBeInTheDocument();
  });
});
