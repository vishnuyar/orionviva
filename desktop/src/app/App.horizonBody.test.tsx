import { fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { horizonSubmit, installResponsiveMatchMedia } from "./App.testSupport";
import fixture from "./fixtures/financial-body-horizon-v1.json";

const VIEWPOINTS = [
  { question: "What is missing or stale?", must: ["Fieldstone Savings", "2021-05-31", "USD 132,750.00", "sav-2021-05", "Hearth Cover", "chk-2021-06", "no figure is stated"], forbid: ["USD 0.00", "USD 86.00"] },
  { question: "What is my real equity in the home?", must: ["USD 720,000.00", "USD 618,000.00", "USD 102,000.00", "home-2021-06", "mortgage-2021-06", "counted once"], forbid: ["USD 0.00"] },
  { question: "What sits in joint or trust accounts?", must: ["Morgan household", "Riley Morgan", "USD 12,400.00", "joint-2021-06", "Morgan family trust", "USD 50,000.00", "trust-2021-06"], forbid: ["Harborline Checking"] },
  { question: "What is exposed individually?", must: ["Alex Morgan", "Harborline Checking", "USD 118,875.88", "no statement figure"], forbid: ["Household joint checking", "Trust reserve"] },
  { question: "What breaks if my paycheck stops?", must: ["Harborline Checking", "USD 12,450.00", "stub-2021-06", "Stonepath mortgage", "Hearth Cover", "no figure is stated"], forbid: ["USD 0.00"] },
  { question: "What depends on Checking?", must: ["Stonepath mortgage", "USD 3,488.12", "chk-2021-06", "Primary residence"], forbid: ["USD 0.00"] },
  { question: "Where is there strain or high utilization?", must: ["Harborline Card", "18.99", "Ridgeline personal loan", "11.90", "Northline HSA", "0.43", "USD 102,000.00", "USD 720,000.00"], forbid: ["USD 0.00"] },
] as const;

function installBodyBridge() {
  const previous = window.orionVivaBridge;
  const answers = fixture.answers as Record<string, { kind: string; message: string; state: Record<string, unknown> }>;
  window.orionVivaBridge = {
    pickDocumentPaths: async () => [],
    request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
      if (operation === "bridge.open_demo_vault") {
        return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", sample: true, frame: fixture.frame, priority_reads: ["overview_accounts"] } as T };
      }
      if (operation === "bridge.handshake") return { protocol: "1.0", request_id: "hand", ok: true, result: { protocol: "2.0", transport: "json-lines", revision: "body-build" } as T };
      if (operation === "viva.surface.capabilities") return { protocol: "1.0", request_id: "caps", ok: true, result: { protocol: "2.0", capabilities: [], destinations: { overview: true, accounts: true, activity: true, documents: true, plans: true, review: true, viva: true, trust: true } } as T };
      if (operation === "viva.settings.read") return { protocol: "1.0", request_id: "set", ok: true, result: { state: "ready", locale: "en-US", currency: "USD", adapter: "", model: "", base_url: "", key_set: false, can_send: false } as T };
      if (operation === "viva.conversation.ask") {
        const question = String(payload.question || "");
        const answer = answers[question];
        if (!answer) return { protocol: "1.0", request_id: "ask", ok: true, result: { kind: "refused", message: "No model named.", state: { state: "unavailable", reason: "no_model_named" } } as T };
        return { protocol: "1.0", request_id: "ask", ok: true, result: { kind: answer.kind, message: answer.message, state: answer.state } as T };
      }
      if (operation !== "viva.surface.read") return { protocol: "1.0", request_id: "act", ok: true, result: { kind: "completed", message: "Done.", state: null, reason: null } as T };
      const surface = String(payload.surface);
      if (surface === "overview_accounts") {
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "ready", freshness: "current", lifecycle: "equal", revision: "body-fixture", overview: fixture.overview, accounts: fixture.overview, error: "" } } as T };
      }
      if (surface === "financial_body") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: fixture.financial_body } as T };
      if (surface === "overview") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: fixture.overview } as T };
      if (surface === "conversation") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "ready", turns: [], questions: [], total: 0 } } as T };
      if (surface === "review") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { contract: "ReviewSummary.v1", state: "ready", title: "Review", summary: "Nothing needs your answer.", actionable_count: 0, shown_count: 0, remaining_count: 0, types: [], groups: [] } } as T };
      return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "absent", reason: "not_read" } } as T };
    },
  };
  return () => { window.orionVivaBridge = previous; };
}

async function openBodySample() {
  const restore = installBodyBridge();
  const view = render(<App />);
  fireEvent.click(view.getByRole("button", { name: "Open the Financial Body sample" }));
  await waitFor(() => expect(view.getByText(fixture.frame.title)).toBeInTheDocument());
  await waitFor(() => expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument());
  return { ...view, restore };
}

beforeEach(() => { installResponsiveMatchMedia(1280); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Horizon Financial Body viewpoints", () => {
  it("answers each structural viewpoint from the expanded sample without inventing a missing figure", async () => {
    const view = await openBodySample();
    try {
      for (const viewpoint of VIEWPOINTS) {
        horizonSubmit(viewpoint.question);
        await waitFor(() => expect(view.container.querySelector(".ephemeral-surface-horizon")).not.toBeNull());
        const surface = view.container.querySelector(".ephemeral-surface-horizon");
        const explanation = view.container.querySelector(".ephemeral-explanation")?.textContent ?? "";
        expect(view.getByText("Locked vault facts")).toBeInTheDocument();
        expect(view.getByText("Explanation")).toBeInTheDocument();
        expect(view.getByText("Deterministic answer from the locked facts.")).toBeInTheDocument();
        for (const phrase of viewpoint.must) expect(explanation).toContain(phrase);
        for (const phrase of viewpoint.forbid) expect(explanation).not.toContain(phrase);
        expect(surface?.textContent).not.toContain("USD 0.00");
        fireEvent.click(view.getByRole("button", { name: "Close" }));
        await waitFor(() => expect(view.container.querySelector(".ephemeral-surface-horizon")).toBeNull());
      }
    } finally {
      view.restore();
    }
  });

  it("keeps starter Horizon net-worth answering on the six-month sample", async () => {
    const { openSample } = await import("./App.testSupport");
    const view = await openSample();
    horizonSubmit("What does my net worth include?");
    await waitFor(() => expect(view.container.querySelector(".ephemeral-surface-horizon")).not.toBeNull());
    expect(view.getByText("Locked vault facts")).toBeInTheDocument();
    expect(view.container.querySelector(".ephemeral-surface")?.textContent).toContain("USD 17,486.45");
  });
});

