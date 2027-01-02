import { fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { horizonSubmit, installResponsiveMatchMedia } from "./App.testSupport";
import fixture from "./fixtures/financial-body-horizon-v1.json";

const VIEWPOINTS = [
  { question: "What is missing or stale?", lit: ["Fieldstone Savings", "Hearth Cover"], recede: ["Harborline Card"], lock: "Missing or stale on", forbid: ["USD 0.00", "USD 564,983.88"] },
  { question: "What is my real equity in the home?", lit: ["Primary residence", "Stonepath mortgage"], recede: ["Harborline Card"], lock: "USD 102,000.00 net equity", forbid: ["USD 0.00", "USD 564,983.88"] },
  { question: "What sits in joint or trust accounts?", lit: ["Household joint checking", "Trust reserve"], recede: ["Harborline Checking"], lock: "Joint and Trust", forbid: ["USD 564,983.88"] },
  { question: "What is exposed individually?", lit: ["Harborline Checking"], recede: ["Trust reserve"], lock: "Individual", forbid: ["USD 564,983.88"] },
  { question: "What breaks if my paycheck stops?", lit: ["Lumenfield wages", "Harborline Checking"], recede: ["Trust reserve"], lock: "Lumenfield wages", forbid: ["USD 0.00", "USD 564,983.88"] },
  { question: "Where is there strain or high utilization?", lit: ["Harborline Card"], recede: ["Trust reserve"], lock: "Strain on", forbid: ["USD 0.00", "USD 564,983.88", "USD 442.00 Harborline Card"] },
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
      if (surface === "documents") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { contract_version: "documents-page-v1", state: "ready", documents: [], selected_document: { state: "none", reason: null, document: null }, revision: {}, summary: { scope: "revision" }, page: { total_documents: 0, total_unavailable_reason: null, page_start: 0, page_end: 0, page_count: 0, has_more: false, next_cursor: null } } } as T };
      if (surface === "activity") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "absent", sentence: "No movements in this read.", items: [], beyond: { count: 0 }, vocabularies: { categories: { items: [], complete: true, limit: 40 }, tags: { items: [], complete: true, limit: 40, max_selected: 40, max_label_length: 80 } } } } as T };
      if (surface === "trust") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "ready", notes: [], outbound: { state: "ready", sentence: "Nothing left this computer.", call_count: 0, phases: [], models: [], model_sentence: "", span: null, cost: null, absences: [] }, absences: [] } } as T };
      if (surface === "plans") return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "absent", title: "", invitation: { title: "", body: "" }, no_money_moved: "", goals: [], groups: {}, proposals: [], actions: [] } } as T };
      return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: { state: "absent", reason: "not_read" } } as T };
    },
  };
  return () => { window.orionVivaBridge = previous; };
}

async function openBodySample() {
  const restore = installBodyBridge();
  const view = render(<App />);
  fireEvent.click(view.getByRole("button", { name: "Open the Financial Body sample" }));
  await waitFor(() => expect(view.getByRole("button", { name: "Individual" })).toBeInTheDocument());
  return { ...view, restore };
}

function orbNamed(view: { container: HTMLElement }, name: string): HTMLElement | null {
  return [...view.container.querySelectorAll<HTMLElement>(".body-orb")].find((node) => (node.getAttribute("aria-label") || "").includes(name) || (node.textContent || "").includes(name)) ?? null;
}

beforeEach(() => { installResponsiveMatchMedia(1280); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("Horizon Financial Body viewpoints", () => {
  it("answers each structural viewpoint on the body without a covering card or an invented figure", async () => {
    const view = await openBodySample();
    try {
      for (const viewpoint of VIEWPOINTS) {
        horizonSubmit(viewpoint.question);
        await waitFor(() => expect(view.container.querySelector(".financial-body-lock-figure")?.textContent).toContain(viewpoint.lock));
        expect(view.container.querySelector(".ephemeral-surface-horizon")).toBeNull();
        expect(view.queryByRole("dialog")).not.toBeInTheDocument();
        expect(view.container.querySelector(".financial-body-lock")?.textContent).not.toContain("USD 564,983.88");
        for (const name of viewpoint.lit) expect(orbNamed(view, name)?.className).toContain("body-lit");
        for (const name of viewpoint.recede) expect(orbNamed(view, name)?.className).toContain("body-recede");
        for (const phrase of viewpoint.forbid) expect(view.container.querySelector(".financial-body")?.textContent).not.toContain(phrase);
        fireEvent.click(view.getByRole("button", { name: "Back" }));
        await waitFor(() => expect(view.container.querySelector(".financial-body-lock")).toBeNull());
      }
    } finally {
      view.restore();
    }
  }, 20000);

  it("keeps starter Horizon net-worth answering on the six-month sample", async () => {
    const { openSample } = await import("./App.testSupport");
    const view = await openSample();
    horizonSubmit("What does my net worth include?");
    await waitFor(() => expect(view.container.querySelector(".financial-body-lock-figure")?.textContent).toContain("USD 17,486.45"));
    expect(view.container.querySelector(".financial-body")?.textContent).toContain("USD 17,486.45");
    expect(view.container.querySelector(".ephemeral-surface-horizon")).toBeNull();
  });

  it("opens a source as a sheet beside the body and keeps the body on screen", async () => {
    const view = await openBodySample();
    try {
      fireEvent.click(view.getByRole("button", { name: "Primary residence, USD 720,000.00" }));
      fireEvent.click(view.getByRole("button", { name: /Source / }));
      await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
      expect(view.getByRole("button", { name: "Primary residence, USD 720,000.00" })).toBeInTheDocument();
      expect(view.getByLabelText("Financial Body")).toBeInTheDocument();
      expect(view.queryByRole("dialog")).not.toBeInTheDocument();
      expect(view.container.querySelector(".evidence-drawer")).toBeNull();
    } finally {
      view.restore();
    }
  });
});
