import { documentsPageFixture } from "./documentsPage.testSupport";
import { act, fireEvent, render, waitFor, createRef, userEvent,
  afterEach, beforeEach, describe, expect, it, vi, App,
  ConversationDialogShell, moments, sampleVault, SAVED_NO_READER,
  queryByRoleIn, ThrowingConversationBody, installResponsiveMatchMedia,
  installCapturedAnimationFrames, activityPayload, reviewEmptyPayload, trustPayload, sampleReads,
  sampleFrame, installSampleBridge, openSample , horizonSubmit, approveConsent } from "./App.testSupport";

function documentQueueFixture(onSettled: () => void = () => undefined) {
  let selection = 0;
  let paths: string[] = [];
  let identifier = "";
  const outcome = (ordinal: number) => ({ ordinal, document_id: paths.length === 1 ? "c".repeat(64) : (ordinal === 0 ? "a" : "b").repeat(64), action: paths.length === 1 ? "parked" : ordinal === 0 ? "awaiting" : "posted", disposition: paths.length === 1 ? "never_read" : "read", reason: paths.length === 1 ? "no_model" : null });
  const snapshot = (settled: boolean) => ({ session_id: identifier, label: paths[0].split("/").at(-1), total: paths.length, completed: settled ? paths.length : 0, remaining: settled ? 0 : paths.length, state: settled ? "completed" : "pending", rows: paths.map((path, ordinal) => ({ ordinal, document_id: outcome(ordinal).document_id, filename: path.split("/").at(-1), status: settled ? outcome(ordinal).action : "pending", outcome: settled ? outcome(ordinal) : null })) });
  return (operation: string, payload: Record<string, unknown>) => {
    if (operation === "viva.documents.imports.read" && payload.list_sessions === true) return { sessions: [] };
    if (operation !== "viva.documents.upload_many") return undefined;
    if (Array.isArray(payload.queue_paths)) {
      paths = payload.queue_paths as string[];
      identifier = (++selection).toString(16).padStart(32, "0");
      return { ...snapshot(false), job_id: `capture-${selection}` };
    }
    if (payload.session_id === identifier && payload.resume === true) {
      onSettled();
      return { job_id: `chunk-${selection}`, rows: paths.map((_, ordinal) => outcome(ordinal)), session: snapshot(true) };
    }
    throw new Error("Unexpected import queue request");
  };
}

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("documents", () => {
  it("keeps the exact single-file selection and settles a multiple-file drop as one bounded chunk", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const operations: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    let captured = false;
    const queue = documentQueueFixture(() => { captured = true; });
    let listen: ((paths: readonly string[]) => void) | null = null;
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        operations.push({ operation, payload });
        if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        const queued = queue(operation, payload);
        if (queued !== undefined) return { protocol: "1.0", request_id: "queue", ok: true, result: queued as T };
        if (operation === "viva.documents.upload") {
          captured = true;
          return { protocol: "1.0", request_id: "upload", ok: true, result: { kind: "completed", message: SAVED_NO_READER, state: null, reason: null } as T };
        }
        const surface = payload.surface;
        if (surface === "jobs") return { protocol: "1.0", request_id: "jobs", ok: true, result: { surface, job_id: "job", data: { jobs: [] } } as T };
        const data = surface === "overview_accounts" ? { state: "ready", freshness: "current", lifecycle: "equal", revision: "g-one", overview: { as_of: "2026-08-18", accounts: [] }, accounts: { as_of: "2026-08-18", accounts: [] }, error: "" }
          : surface === "overview" ? { as_of: "2026-08-18", accounts: [] }
          : surface === "documents" ? (captured
            ? { documents: [{ id: "c".repeat(64), doc_type: "statement", filename: "quarter-close.pdf", resolved: false, raw_available: true, reading: "never_read" }], reading_sentence: SAVED_NO_READER }
            : { documents: [], reading_sentence: "" })
            : surface === "conversation" ? { turns: [], questions: [], total: 0, invite: "", answered_by_document: "" }
              : surface === "review" ? reviewEmptyPayload
                : surface === "trust" ? trustPayload
                : surface === "plans" ? { state: "ready", invitation: { title: "Make a plan", body: "Start when you are ready." }, goals: [], proposals: [] }
                  : activityPayload;
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
      pickDocumentPaths: async () => ["/chosen/first.pdf"],
      subscribeToDroppedPaths: async (handler: (paths: readonly string[]) => void) => { listen = handler; return () => { listen = null; }; },
    };

    try {
      const { container, getAllByText, getByLabelText, getByRole, getByText } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("textbox", { name: "Ask about this vault" })).toBeInTheDocument());
      horizonSubmit("statements");
      await waitFor(() => expect(getByText("Add a statement to begin, or open the sample vault to see a populated document index.")).toBeInTheDocument());

      operations.length = 0;
      await user.click(getByRole("button", { name: "Choose statement file" }));
      approveConsent();

      // The exact single selection is sealed, settled, then reread coherently.
      await waitFor(() => expect(container.querySelector(".document-library")).toHaveTextContent("quarter-close.pdf"));
      const selectedReads = operations.filter((frame) => (frame.payload.parameters as Record<string, unknown> | undefined)?.selected_document_id);
      expect(selectedReads).toHaveLength(1);
      expect(selectedReads[0].payload).toMatchObject({ surface: "documents", parameters: { contract_version: "documents-page-v1", selected_document_id: "c".repeat(64) } });
      const ordinaryReads = operations.filter((frame) => !selectedReads.includes(frame));
      expect(ordinaryReads.map((frame) => frame.operation)).toEqual(["viva.documents.upload_many", "viva.documents.upload_many", ...Array(9).fill("viva.surface.read")]);
      expect(operations[0].payload).toEqual({ queue_paths: ["/chosen/first.pdf"] });
      expect(operations[1].payload).toEqual({ session_id: "1".padStart(32, "0"), resume: true });
      expect(ordinaryReads.slice(2).map((frame) => frame.payload.surface).sort()).toEqual(["activity", "conversation", "documents", "jobs", "overview_accounts", "overview_accounts", "plans", "review", "trust"]);
      expect(getAllByText(/No document reader configured/, { selector: "p" })).toHaveLength(1);

      // A dropped path is the same request from the same screen: a path
      // crosses, and nothing about the file's contents does.
      operations.length = 0;
      expect(listen).not.toBeNull();
      await act(async () => { listen?.(["/dropped/second.pdf"]); });
      approveConsent();
      await waitFor(() => expect(operations.map((frame) => frame.operation)).toEqual(["viva.documents.upload_many", "viva.documents.upload_many", ...Array(9).fill("viva.surface.read")]));
      expect(operations[0].payload).toEqual({ queue_paths: ["/dropped/second.pdf"] });
      expect(operations[1].payload).toEqual({ session_id: "2".padStart(32, "0"), resume: true });

      operations.length = 0;
      await act(async () => { listen?.(["/dropped/third.pdf", "/dropped/fourth.pdf"]); });
      approveConsent();
      await waitFor(() => expect(getByText("Held: awaiting counterpart")).toBeInTheDocument());
      expect(operations.filter((frame) => frame.operation === "viva.documents.upload_many")).toEqual([
        { operation: "viva.documents.upload_many", payload: { queue_paths: ["/dropped/third.pdf", "/dropped/fourth.pdf"] } },
        { operation: "viva.documents.upload_many", payload: { session_id: "3".padStart(32, "0"), resume: true } },
      ]);
      expect(operations.filter((frame) => frame.operation === "viva.documents.upload")).toEqual([]);
      expect(getByText("Posted")).toBeInTheDocument();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("explains device-protected default-vault storage to the field and control", async () => {
    const previousBridge = window.orionVivaBridge;
    window.orionVivaBridge = { rememberVault: async () => undefined, request: async <T,>(frame: { requestId: string }) => ({ protocol: "1.0", request_id: frame.requestId, ok: true, result: {} as T }) };
    const consequence = "Keep your passphrase somewhere safe. You need it to open a copy of this vault on another device.";
    try {
      const { container, getByLabelText, getByRole, getByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      expect(getByText(consequence)).toBeInTheDocument();
      fireEvent.click(getByText("How your vault is protected"));
      expect(getByText(/this device protects the vaultphrase in macOS Keychain or Windows Credential Manager/)).toBeVisible();
      expect(getByLabelText("Passphrase")).toHaveAccessibleDescription(consequence);
      expect(getByRole("button", { name: "Open local vault" })).toHaveAccessibleDescription(consequence);
      // The nesting the capture stylesheet is written against.
      expect(container.querySelector(".vault-open-form .vault-passphrase-consequence")).not.toBeNull();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("says so when the file picker could not be opened, and stays quiet when it was closed with nothing chosen", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let picker: () => Promise<readonly string[]> = async () => [];
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        const surface = payload.surface;
        if (surface === "jobs") return { protocol: "1.0", request_id: "jobs", ok: true, result: { surface, job_id: "job", data: { jobs: [] } } as T };
        const data = surface === "overview" ? { as_of: "2026-08-18", accounts: [] } : surface === "documents" ? { documents: [], reading_sentence: "" } : { questions: [], total: 0, invite: "", answered_by_document: "" };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
      pickDocumentPaths: () => picker(),
    };

    try {
      const { getByLabelText, getByRole, getByText, queryByText } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("textbox", { name: "Ask about this vault" })).toBeInTheDocument());
      horizonSubmit("statements");

      // Closed with nothing chosen is a person changing their mind.
      await user.click(getByRole("button", { name: "Choose statement file" }));
      expect(queryByText("The file picker could not be opened, so nothing was chosen and nothing was added to this vault.")).not.toBeInTheDocument();

      // A picker that could not be opened is a control that did not work.
      picker = async () => { throw new Error("the dialog never opened"); };
      await user.click(getByRole("button", { name: "Choose statement file" }));
      await waitFor(() => expect(getByText("The file picker could not be opened, so nothing was chosen and nothing was added to this vault.")).toBeInTheDocument());
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("takes a person to the receipt when a file is dropped on another screen, and keeps it there afterwards", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let listen: ((paths: readonly string[]) => void) | null = null;
    const queue = documentQueueFixture();
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        const queued = queue(operation, payload);
        if (queued !== undefined) return { protocol: "1.0", request_id: "queue", ok: true, result: queued as T };
        const surface = payload.surface;
        if (surface === "jobs") return { protocol: "1.0", request_id: "jobs", ok: true, result: { surface, job_id: "job", data: { jobs: [] } } as T };
        const data = surface === "overview" ? { as_of: "2026-08-18", accounts: [] } : surface === "documents" ? { documents: [], reading_sentence: "" } : { questions: [], total: 0, invite: "", answered_by_document: "" };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
      subscribeToDroppedPaths: async (handler: (paths: readonly string[]) => void) => { listen = handler; return () => { listen = null; }; },
    };

    try {
      const { getAllByText, getByLabelText, getByRole } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("textbox", { name: "Ask about this vault" })).toBeInTheDocument());
      expect(getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument();

      // The drop lands while another screen is open. Something durable happens,
      // so the screen that can say what became of it is what the person sees.
      await act(async () => { listen?.(["/dropped/first.pdf"]); });
      approveConsent();
      await waitFor(() => expect(getByRole("heading", { name: "Statements & documents" })).toBeInTheDocument());
      await waitFor(() => expect(getAllByText(/No document reader configured/, { selector: "p" })).toHaveLength(1));

      // What was written is the session's, not the panel's: leaving the screen
      // and returning does not discard the receipt for it.
      horizonSubmit("desk");
      horizonSubmit("statements");
      expect(getAllByText(/No document reader configured/, { selector: "p" })).toHaveLength(1);
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("refuses a picker that hands back more than one document, and seals none of them", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const operations: string[] = [];
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        operations.push(operation);
        if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        const surface = payload.surface;
        if (surface === "jobs") return { protocol: "1.0", request_id: "jobs", ok: true, result: { surface, job_id: "job", data: { jobs: [] } } as T };
        const data = surface === "overview" ? { as_of: "2026-08-18", accounts: [] } : surface === "documents" ? { documents: [], reading_sentence: "" } : { questions: [], total: 0, invite: "", answered_by_document: "" };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
      // A shim that lost its cap. The refusal is at the door both gestures
      // pass through, so nothing is sealed here either.
      pickDocumentPaths: async () => ["/chosen/first.pdf", "/chosen/second.pdf"],
    };

    try {
      const { container, getByLabelText, getByRole } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("textbox", { name: "Ask about this vault" })).toBeInTheDocument());
      horizonSubmit("statements");

      operations.length = 0;
      await user.click(getByRole("button", { name: "Choose statement file" }));

      await waitFor(() => expect(container.querySelector(".notice")).toHaveTextContent("This takes one document at a time. Nothing was added."));
      expect(operations).toEqual([]);
      expect(container.querySelector(".notice")).toHaveAttribute("data-kind", "refused");
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("sends one vault-open request however many times the control is pressed", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const operations: string[] = [];
    let release: (() => void) | undefined;
    window.orionVivaBridge = {
      request: <T,>({ operation }: { requestId: string; operation: string }) => {
        operations.push(operation);
        return new Promise<{ protocol: string; request_id: string; ok: boolean; result: T }>((resolve) => {
          release = () => resolve({ protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T });
        });
      },
    };

    try {
      const { getByLabelText, getByRole } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");

      // The form that creates a vault, on a transport that answers one request
      // before it reads the next. Pressing again while it waits sends nothing.
      await user.click(getByRole("button", { name: "Open local vault" }));
      const waiting = getByRole("button", { name: "Opening vault..." });
      await user.click(waiting);
      await user.click(waiting);
      expect(operations.filter((operation) => operation !== "bridge.handshake")).toEqual(["bridge.open_vault"]);

      release?.();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("announces the move when a dropped file changes the screen from under a person", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let listen: ((paths: readonly string[]) => void) | null = null;
    const queue = documentQueueFixture();
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        const queued = queue(operation, payload);
        if (queued !== undefined) return { protocol: "1.0", request_id: "queue", ok: true, result: queued as T };
        const surface = payload.surface;
        if (surface === "jobs") return { protocol: "1.0", request_id: "jobs", ok: true, result: { surface, job_id: "job", data: { jobs: [] } } as T };
        const data = surface === "overview" ? { as_of: "2026-08-18", accounts: [] } : surface === "documents" ? { documents: [], reading_sentence: "" } : { questions: [], total: 0, invite: "", answered_by_document: "" };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
      subscribeToDroppedPaths: async (handler: (paths: readonly string[]) => void) => { listen = handler; return () => { listen = null; }; },
    };

    try {
      const { container, getByLabelText, getByRole } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("textbox", { name: "Ask about this vault" })).toBeInTheDocument());

      // A drawer is open, so the screen under it is inert and anything landing
      // there would be announced to nobody and painted behind the drawer.
      horizonSubmit("ask");
      expect(getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();

      await act(async () => { listen?.(["/dropped/first.pdf"]); });
      approveConsent();

      await waitFor(() => expect(container.querySelector("main")).not.toHaveAttribute("inert"));
      expect(queryByRoleIn(container, "dialog")).toBeNull();
      await waitFor(() => expect(document.getElementById("page-title")).toHaveTextContent("Statements & documents"));
      await waitFor(() => expect(document.getElementById("page-title")).toHaveFocus());
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });
});
