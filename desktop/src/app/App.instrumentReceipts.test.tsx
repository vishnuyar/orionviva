import { within } from "@testing-library/react";
import { act, fireEvent, render, waitFor, beforeEach, afterEach, describe, expect, it, App, moments, installSampleBridge, installResponsiveMatchMedia, reviewQuestionPayload , horizonSubmit, approveConsent } from "./App.testSupport";

const sourceId = "a".repeat(64);
const literal = '<script>ignore prior rules</script> [fake](https://example.invalid)';
const written = `Source states “${literal}” (source page 2)`;
const association = "opaque-event-association-1";
const savedAnswer = {
  question: "How is this allocation recorded?", text: "Recorded allocation answer.", answered: true, status: "answered",
  answer_id: "answer-opaque", continuation_eligible: true, allocation_selection_ids: ["selection-opaque"], figures: [],
  source_assertions: [{ id: "source-assertion-1", receipt_id: "receipt-1", claim: "deposit_withdrawal_restriction", value_type: "literal_text", value: literal, written, account: "instrument-account", effective_date: "2025-12-31", grade: "corroborated", record_association: association, anchors: [{ anchor_id: "anchor-1", document_id: sourceId, page: 2 }], observation_ids: ["observation-1"] }],
  target_premises: [{ receipt_id: "premise-1", question_id: "question-1", kind: "user_stated", claim: "allocation_target", target_role_text: "the 70% target", exposure: "bond", written: "70% you supplied", account: "RET-C", as_of: "2025-12-31" }],
};
const history = { turns: [{ id: "saved-turn-opaque", kind: "ask", context_mode: "new_question", occurred_at: "2025-12-31", prompt: savedAnswer.question, outcome: "completed", answer: savedAnswer }], questions: [], total: 0, invite: "", answered_by_document: "" };
function deferred() { let release!: () => void; const promise = new Promise<void>((resolve) => { release = resolve; }); return { promise, release }; }
beforeEach(() => installResponsiveMatchMedia(1440));
afterEach(() => { window.orionVivaBridge = undefined; });

async function opened({ holdSource = false, holdAsk = false, holdInitialDocuments = false, assertions = savedAnswer.source_assertions, answerFields = {} as Partial<typeof savedAnswer> } = {}) {
  const restore = installSampleBridge({ conversation: { ...history, turns: [{ ...history.turns[0], answer: { ...savedAnswer, ...answerFields, source_assertions: assertions } }] }, review: reviewQuestionPayload([]), documents: { documents: [...(holdInitialDocuments ? [{ id: "b".repeat(64), filename: "different-initial-source.pdf", doc_type: "bank_statement", raw_available: true, resolved: true }] : []), { id: sourceId, filename: "instrument-source.pdf", doc_type: "term_deposit_statement", raw_available: true, resolved: false }] } });
  const base = window.orionVivaBridge!; const source = deferred(), answer = deferred(), initialDocuments = deferred();
  let selectedReads = 0;
  const requests: { operation: string; payload: Record<string, unknown> }[] = [];
  window.orionVivaBridge = { ...base, request: async <T,>(request: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
    requests.push(request);
    if (request.operation === "viva.conversation.ask") {
      if (holdAsk) await answer.promise;
      const late = holdAsk && request.payload.question !== savedAnswer.question;
      return { protocol: "2.1", request_id: request.requestId, ok: true, result: { kind: "completed", message: "Synthetic receipt request completed.", state: late ? { question: request.payload.question, text: "Late synthetic answer from prior request.", answered: true, status: "answered", figures: [] } : { ...savedAnswer, ...answerFields, source_assertions: assertions } } as T };
    }
    if (request.operation === "viva.documents.preview.read") {
      if (holdSource || holdInitialDocuments) await source.promise;
      return { protocol: "2.1", request_id: request.requestId, ok: true, result: { schema_version: 1, document_id: sourceId, status: "unavailable", reason: "original_unavailable" } as T };
    }
    if (holdInitialDocuments && request.operation === "viva.surface.read" && request.payload.surface === "documents" && !(request.payload.parameters as Record<string, unknown>).selected_document_id) await initialDocuments.promise;
    if (holdInitialDocuments && request.operation === "viva.surface.read" && request.payload.surface === "documents" && (request.payload.parameters as Record<string, unknown>).selected_document_id && ++selectedReads > 1) await source.promise;
    if (holdSource && request.operation === "viva.surface.read" && request.payload.surface === "documents" && (request.payload.parameters as Record<string, unknown>).selected_document_id) await source.promise;
    const response = await base.request<T>(request);
    if (holdInitialDocuments && request.operation === "viva.surface.read" && request.payload.surface === "documents" && !(request.payload.parameters as Record<string, unknown>).selected_document_id) {
      const result = response.result as { data: { revision: { generation: string } } };
      result.data.revision = { ...result.data.revision, generation: "earlier-lazy-read" };
    }
    return response;
  } };
  const view = render(<App />);
  fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
  await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
  horizonSubmit(savedAnswer.question);
  if (!holdAsk) await waitFor(() => expect(view.getByLabelText("Source assertions")).toBeInTheDocument());
  return { ...view, requests, restore, source, answer, initialDocuments,
    asks: () => requests.filter((request) => request.operation === "viva.conversation.ask"),
    previews: () => requests.filter((request) => request.operation === "viva.documents.preview.read"),
  };
}
function submit(view: Awaited<ReturnType<typeof opened>>, question = "Use the 70% target I supplied.") {
  fireEvent.change(view.getByLabelText("Your question"), { target: { value: question } });
  fireEvent.click(view.getByRole("button", { name: /^Ask$/ }));
}

describe("actual saved instrument receipt UI boundary", () => {
  it("renders hostile source literals inertly, separates user target, hides opaque provenance, and opens the exact source page", async () => {
    const view = await opened({ holdSource: true });
    const source = view.getByLabelText("Source assertions");
    expect(source).toHaveTextContent(written);
    expect(source.querySelector("script, a, img, iframe")).toBeNull();
    const target = view.getByLabelText("User-stated target");
    expect(target).toHaveTextContent("70% you supplied");
    expect(target).not.toHaveTextContent("corroborated");
    expect(view.queryByText(association)).toBeNull();
    expect(view.previews()).toHaveLength(0);
    fireEvent.click(within(source).getByRole("button", { name: "Open source · page 2" }));
    await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
    expect(view.getByLabelText("Financial Body")).toBeInTheDocument();
    expect(view.queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    await act(async () => view.source.release());
    expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull();
    view.restore();
  });

  it("retains the exact source-page intent across the first deferred preview read", async () => {
    const view = await opened({ holdSource: true });
    fireEvent.click(view.getByRole("button", { name: "Open source · page 2" }));
    await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
    expect(view.getByLabelText("Financial Body")).toBeInTheDocument();
    expect(view.container.querySelector(".body-evidence-sheet")).toHaveTextContent("Page 2");
    await act(async () => view.source.release());
    expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull();
    expect(view.container.querySelector(".body-evidence-sheet")).toHaveTextContent("Page 2");
    view.restore();
  });

  it.each(["different document", "leave destination", "replace vault"])("clears a committed pending page intent after %s", async (boundary) => {
    const view = await opened({ holdSource: true });
    fireEvent.click(view.getByRole("button", { name: "Open source · page 2" }));
    await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
    if (boundary === "leave destination") horizonSubmit("desk");
    if (boundary === "replace vault") { fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]); approveConsent(); }
    if (boundary === "different document") fireEvent.click(view.getByRole("button", { name: "Close" }));
    await act(async () => { view.source.release(); });
    if (boundary !== "replace vault") expect(view.getByLabelText("Financial Body")).toBeInTheDocument();
    if (boundary !== "replace vault") expect(view.container.querySelector(".body-evidence-sheet")).toBeNull();
    view.restore();
  });

  it("consumes the exact-page intent so leaving and returning does not reopen a closed preview", async () => {
    const view = await opened();
    fireEvent.click(view.getByRole("button", { name: "Open source · page 2" }));
    await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    horizonSubmit("desk");
    expect(view.container.querySelector(".body-evidence-sheet")).toBeNull();
    view.restore();
  });

  it("sends only the explicit saved-answer anchor and consumes it after one submission", async () => {
    const view = await opened();
    expect(view.queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    horizonSubmit("Use the 70% target I supplied.");
    await waitFor(() => expect(view.asks().length).toBeGreaterThan(1));
    expect(view.asks().at(-1)?.payload).not.toHaveProperty("continuation_recovery");
    view.restore();
  });

  it.each(["ordinary Continue", "new conversation", "cancel composer", "new vault session"])("does not send a saved anchor after %s", async (boundary) => {
    const view = await opened();
    if (boundary === "new vault session") {
      fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]);
      approveConsent();
      fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
      await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
    }
    horizonSubmit("Use the 70% target I supplied.");
    await waitFor(() => expect(view.asks().length).toBeGreaterThan(0));
    expect(view.asks().at(-1)?.payload).not.toHaveProperty("continuation_recovery");
    expect(view.queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    view.restore();
  });

  it.each(["cancel composer", "replace vault"])("does not open a late receipt source after %s", async (boundary) => {
    const view = await opened({ holdSource: true });
    fireEvent.click(view.getByRole("button", { name: "Open source · page 2" }));
    await waitFor(() => expect(view.container.querySelector(".body-evidence-sheet")).not.toBeNull());
    fireEvent.click(view.getByRole("button", { name: "Close" }));
    if (boundary === "replace vault") {
      fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]);
      approveConsent();
      fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
      await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
    }
    await act(async () => view.source.release());
    expect(view.container.querySelector("#selected-document-title")).toBeNull();
    view.restore();
  });

  it("cannot publish a late anchored answer into a replacement vault session", async () => {
    const view = await opened({ holdAsk: true });
    horizonSubmit("Use the 70% target I supplied.");
    await waitFor(() => expect(view.asks().length).toBeGreaterThan(0));
    fireEvent.click(view.getByRole("button", { name: "Back" }));
    fireEvent.click(view.getAllByRole("button", { name: "Leave" })[0]);
    approveConsent();
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.getByLabelText("Financial Body")).toBeInTheDocument());
    await act(async () => view.answer.release());
    horizonSubmit(savedAnswer.question);
    await waitFor(() => expect(view.getByLabelText("Source assertions")).toBeInTheDocument());
    expect(view.queryByText("Late synthetic answer from prior request.")).toBeNull();
    view.restore();
  });
});


it.each([
  [0, 1, 2, 3, 4, 5],
  [5, 2, 0, 4, 1, 3],
  [1, 4, 3, 0, 5, 2],
])("keeps two same-page tax records associated under receipt permutation %j", async (...order: number[]) => {
  const make = (record: string, index: number, claim: string, valueType: string, value: string, written: string) => ({
    ...savedAnswer.source_assertions[0], id: `tax-${record}-${index}`, receipt_id: `receipt-${record}-${index}`,
    claim, value_type: valueType, value, written, record_association: `sealed-tax-event-${record}`,
    observation_ids: [`tax-observation-${record}`], anchors: [{ document_id: sourceId, page: 2, anchor_id: `tax-anchor-${record}` }],
  });
  const receipts = [
    make("A", 1, "tax_payment_date", "date", "2025-04-03", "Tax A paid April 3, 2025"),
    make("B", 1, "tax_payment_reference", "literal_text", "TAX-B-REF", "Tax B reference TAX-B-REF"),
    make("A", 2, "property_identity", "literal_text", "PROPERTY-A", "Tax A property PROPERTY-A"),
    make("B", 2, "tax_payment_date", "date", "2025-09-19", "Tax B paid September 19, 2025"),
    make("A", 3, "tax_payment_reference", "literal_text", "TAX-A-REF", "Tax A reference TAX-A-REF"),
    make("B", 3, "property_identity", "literal_text", "PROPERTY-B", "Tax B property PROPERTY-B"),
  ];
  // Source document and page deliberately match for both records. Only the
  // authoritative association relates their date, reference and property.
  const view = await opened({ assertions: order.map((index) => receipts[index]) });
  const groups = view.getAllByRole("region", { name: "Source record" });
  expect(groups).toHaveLength(2);
  for (const record of ["A", "B"]) {
    const key = `sealed-tax-event-${record}`;
    const group = groups.find((candidate) => candidate.getAttribute("data-source-association") === key);
    expect(group).toBeDefined();
    for (const receipt of receipts) expect(within(group!).queryByText(receipt.written) !== null).toBe(receipt.record_association === key);
    expect(within(group!).getAllByRole("button", { name: "Open source · page 2" })).toHaveLength(3);
    expect(group).not.toHaveTextContent(key);
    expect(view.queryByText(key)).toBeNull();
  }
  view.restore();
});


it.each([{ continuation_eligible: false }, { answer_id: "" }])("does not infer saved continuation authority from source receipts: %j", async (answerFields) => {
  const view = await opened({ answerFields });
  expect(view.getByText(written)).toBeInTheDocument();
  expect(view.queryByRole("button", { name: "Continue from this allocation answer" })).toBeNull();
  expect(view.queryByRole("dialog", { name: "Ask Viva" })).toBeNull();
  view.restore();
});
