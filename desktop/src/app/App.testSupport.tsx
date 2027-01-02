import { documentsPageFixture } from "./documentsPage.testSupport";
import isolatedReviewReads from "./fixtures/requested-editors-synthetic.json";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createRef } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, ConversationDialogShell } from "./App";
// The sentences a person is told, read from the pack that ships them.
import moments from "../../../product/viva/persona/pack-v40/moments.json";
// The sample vault as the backend answers for it, produced by running the
// product rather than authored here.
import sampleVault from "../../../product/viva/surface/fixtures/overview-parity-v1.json";

const SAVED_NO_READER = moments.documents_saved_no_reader;
const queryByRoleIn = (root: HTMLElement, role: string) => root.querySelector(`[role="${role}"]`);

function ThrowingConversationBody(): never { throw new Error("bounded conversation render failure"); }

function installResponsiveMatchMedia(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    media: "(max-width: 760px)",
    get matches() { return width <= 760; },
    onchange: null,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => { listeners.delete(listener); },
    addListener: (listener: (event: MediaQueryListEvent) => void) => { listeners.add(listener); },
    removeListener: (listener: (event: MediaQueryListEvent) => void) => { listeners.delete(listener); },
    dispatchEvent: () => true,
  };
  window.matchMedia = vi.fn(() => media as unknown as MediaQueryList);
  return {
    resize(nextWidth: number) {
      width = nextWidth;
      const event = { matches: media.matches, media: media.media } as MediaQueryListEvent;
      listeners.forEach((listener) => listener(event));
    },
  };
}

function installCapturedAnimationFrames() {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const callbacks: FrameRequestCallback[] = [];
  globalThis.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => { callbacks.push(callback); return callbacks.length; });
  globalThis.cancelAnimationFrame = vi.fn();
  return {
    runCaptured() { [...callbacks].forEach((callback) => callback(performance.now())); },
    restore() { globalThis.requestAnimationFrame = originalRequestAnimationFrame; globalThis.cancelAnimationFrame = originalCancelAnimationFrame; },
  };
}

// What a live trust read answers with. It is the shape the sidecar sends, so a
// stub that omitted it would make every destination test in this file also a
// test of what happens when Trust cannot be read.
// What a live activity read answers with. A stub that omitted it would make
// every destination test in this file also a test of what happens when Activity
// cannot be read.
const activityPayload = { state: "absent", sentence: moments.activity_empty, items: [], beyond: { count: 0 }, vocabularies: { categories: { items: [], complete: true, limit: 40 }, tags: { items: [], complete: true, limit: 40, max_selected: 40, max_label_length: 80 } } };
const reviewEmptyPayload = { contract: "ReviewSummary.v1", state: "ready", title: "Review", summary: "Nothing needs your answer.", actionable_count: 0, shown_count: 0, remaining_count: 0, types: [], groups: [] };
type ReviewFixtureQuestion = { id: string; kind?: string; text?: string; why?: string; refs?: { movement?: string; movements?: readonly string[]; candidates?: readonly string[]; document?: string; doc_id?: string; account?: string } };
function reviewBindingForQuestion(question: ReviewFixtureQuestion) {
  const target = { kind: "conversation", question_id: question.id, disclosure: "No exact transaction mapping was supplied. The existing conversation will open instead." };
  return {
    item_id: `question:${question.id}`,
    question_id: question.id,
    question_kind: question.kind || "identity",
    label: question.text || "Question",
    reason: question.why || "An answer is needed.",
    refs: {
      movement: question.refs?.movement || "",
      movements: [...(question.refs?.movements || [])],
      candidates: [...(question.refs?.candidates || [])],
      document: question.refs?.document || "",
      doc_id: question.refs?.doc_id || "",
      account: question.refs?.account || "",
    },
    target,
    status: "open",
    primary_action: "open_question",
    allowed_actions: ["open_question"],
  };
}
function reviewBoundQuestion<T extends ReviewFixtureQuestion>(question: T) {
  return { ...question, review_binding: reviewBindingForQuestion(question) };
}
function reviewQuestionPayload(questions: readonly ReviewFixtureQuestion[]) {
  const items = questions.map((question) => {
    const binding = reviewBindingForQuestion(question);
    return { id: binding.item_id, type: "question", type_label: "Question", marker: "?", marker_label: "Viva needs an answer", label: binding.label, reason: binding.reason, status: "open", context: { date: "", amount: "", account: "", merchant: "" }, target: binding.target, primary_action: "open_question", action_label: "Answer question", allowed_actions: ["open_question"], binding };
  });
  return items.length ? { contract: "ReviewSummary.v1", state: "ready", title: "Review", summary: `${items.length} ${items.length === 1 ? "item needs" : "items need"} your answer.`, actionable_count: items.length, shown_count: items.length, remaining_count: 0, types: [{ id: "questions", label: "Questions", count: items.length }], groups: [{ id: "questions", label: "Questions", count: items.length, items }] } : reviewEmptyPayload;
}
const trustPayload = { state: "ready", notes: [], outbound: { state: "ready", sentence: moments.outbound_none, call_count: 0, phases: [], models: [], model_sentence: "", span: null, cost: null, absences: [{ id: "scope", sentence: moments.outbound_scope }, { id: "anchoring", sentence: moments.outbound_no_anchor }] } };

// The sample vault, as the backend actually answers for it. These are the same
// bytes the parity artifact holds — produced by minting the vault and reading
// it through the real dispatch — so the shell here renders what a person
// meets, rather than rows composed in this file that would agree with
// themselves while disagreeing with the product.
const sampleReads = sampleVault.reads as Record<string, { result: { data: unknown } }>;
const sampleFrame = { title: moments.sample_frame, detail: moments.sample_frame_detail, leave: moments.sample_frame_leave };

// One bridge stub, serving the sample vault's own payloads. Every test here
// enters through the one affordance the sample is entered from, because that
// is how a person enters it and the shell has no other way in.
function installSampleBridge(overrides: Record<string, unknown> = {}) {
  const previous = window.orionVivaBridge;
  window.orionVivaBridge = {
    pickDocumentPaths: async () => [],
    request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
      // Preparation is a finite protocol stub here; financial data still comes from the retained parity artifact.
      if (operation === "bridge.sample.prepare" || operation === "bridge.sample.status") return { protocol: "1.0", request_id: "preparation", ok: true, result: { state: "ready", sample_version: "five-year-life-v1", completed_documents: 794, total_documents: 794, posted_documents: 794, held_documents: 0, phase: "ready", message: "Prepared sample fixture" } as T };
      if (operation === "bridge.open_demo_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", sample: true, frame: sampleFrame, priority_reads: ["overview_accounts"] } as T };
      if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", sample: false, priority_reads: ["overview_accounts"] } as T };
      if (operation === "bridge.handshake") return { protocol: "1.0", request_id: "hand", ok: true, result: { protocol: "2.0", transport: "json-lines", revision: "sample-build" } as T };
      if (operation === "viva.surface.capabilities") return { protocol: "1.0", request_id: "caps", ok: true, result: { protocol: "2.0", capabilities: [], destinations: { overview: true, accounts: true, activity: true, documents: true, plans: true, review: true, viva: true, trust: true } } as T };
      if (operation === "viva.settings.read") return { protocol: "1.0", request_id: "set", ok: true, result: { state: "ready", locale: "en-US", currency: "USD", adapter: "", model: "", base_url: "", key_set: false, can_send: false, ...(overrides.settings as Record<string, unknown> | undefined) } as T };
      if (operation === "viva.conversation.ask") {
        const question = String(payload.question || "");
        const turns = ((overrides.conversation as { turns?: Array<{ prompt?: string; answer?: unknown }> } | undefined)?.turns) ?? [];
        const match = [...turns].reverse().find((turn) => turn.prompt === question && turn.answer);
        if (match?.answer) return { protocol: "1.0", request_id: "ask", ok: true, result: { kind: "completed", message: "Answered from saved records.", state: match.answer } as T };
        return { protocol: "1.0", request_id: "ask", ok: true, result: { kind: "completed", message: "Done.", state: { question, text: "The vault holds no locked figure for that question.", answered: true, status: "answered", figures: [] } } as T };
      }
      if (operation !== "viva.surface.read") return { protocol: "1.0", request_id: "act", ok: true, result: { kind: "completed", message: "Done.", state: null, reason: null } as T };
      const surface = String(payload.surface);
      const data = surface === "overview_accounts"
        ? { state: "ready", freshness: "current", lifecycle: "equal", revision: "sample-fixture", overview: overrides.overview ?? sampleReads.overview?.result.data, accounts: overrides.overview ?? sampleReads.overview?.result.data, error: "" }
        : surface in overrides ? overrides[surface] : sampleReads[surface]?.result.data;
      return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
    },
  };
  return () => { window.orionVivaBridge = previous; };
}

// Isolated synthetic questions exercise compatibility and focus; the default sample has no classification queue.
// Render the shell and open the sample through its visible entry point.
async function openSample(overrides: Record<string, unknown> = {}) {
  const restore = installSampleBridge(overrides);
  const view = render(<App />);
  fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
  await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
  await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
  return { ...view, restore };
}

async function openReviewSample(overrides: Record<string, unknown> = {}) {
  return openSample({ ...isolatedReviewReads, ...overrides });
}

// Begin each test with the wide-window media-query contract.

const DESK_COMMANDS: Record<string, string> = {
  Overview: "desk",
  Accounts: "accounts",
  Transactions: "transactions",
  Statements: "statements",
  Plans: "plans",
  "Trust & settings": "settings",
};

function approveConsent() {
  const button = document.querySelector(".consent-approve") as HTMLButtonElement | null;
  if (!button) throw new Error("Consent card is not on this screen");
  fireEvent.click(button);
}

function horizonSubmit(command: string) {
  const input = document.getElementById("horizon-question") as HTMLInputElement | null;
  if (!input) throw new Error("Horizon Intake is not on this screen");
  fireEvent.change(input, { target: { value: command } });
  fireEvent.click(document.querySelector(".horizon-ask") as HTMLButtonElement);
}

function deskCommandFor(name: string | RegExp): string | null {
  if (typeof name !== "string") return String(name).includes("Review") ? "review" : null;
  if (name === "Ask Viva" || name === "ask viva") return "What does my net worth include?";
  if (name === "Add statement") return "statements";
  return DESK_COMMANDS[name] ?? null;
}

function rewriteDeskQuery<T extends { getByRole: Function; queryByRole: Function; findByRole: Function; getAllByRole: Function }>(view: T): T {
  const wrap = (original: Function) => (role: string, options?: { name?: string | RegExp; hidden?: boolean; description?: string }) => {
    const command = role === "button" && options?.name !== undefined ? deskCommandFor(options.name) : null;
    if (!command) return original(role, options);
    return {
      click() { horizonSubmit(command); },
      focus() { document.getElementById("horizon-question")?.focus(); },
    };
  };
  return view;
}

async function openAsk(view: { getByRole: Function }) {
  horizonSubmit("What does my net worth include?");
  return view;
}

async function openAccountsEvidence(view: { getByRole: Function; getAllByRole: Function }) {
  horizonSubmit("accounts");
  await waitFor(() => expect(view.getByRole("heading", { name: "Your accounts" })).toBeInTheDocument());
  const trigger = view.getAllByRole("button", { description: /View evidence for/ })[0] as HTMLElement;
  fireEvent.click(trigger);
  await waitFor(() => expect(view.getByRole("button", { name: "Close evidence" })).toBeInTheDocument());
  return trigger;
}

export { act, fireEvent, render, waitFor, createRef, userEvent, afterEach,
  beforeEach, describe, expect, it, vi, App, ConversationDialogShell, moments,
  sampleVault, SAVED_NO_READER, queryByRoleIn, ThrowingConversationBody,
  installResponsiveMatchMedia, installCapturedAnimationFrames, activityPayload,
  reviewEmptyPayload, reviewBoundQuestion, reviewQuestionPayload, trustPayload, sampleReads, sampleFrame, installSampleBridge, openSample, openReviewSample, isolatedReviewReads, horizonSubmit, approveConsent, deskCommandFor, openAsk, openAccountsEvidence };
