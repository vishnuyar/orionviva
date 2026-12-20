import { documentsPageFixture } from "./documentsPage.testSupport";
import { act, fireEvent, render, waitFor, createRef, userEvent,
  afterEach, beforeEach, describe, expect, it, vi, App,
  ConversationDialogShell, moments, sampleVault, SAVED_NO_READER,
  queryByRoleIn, ThrowingConversationBody, installResponsiveMatchMedia,
  installCapturedAnimationFrames, activityPayload, reviewEmptyPayload, reviewBoundQuestion, reviewQuestionPayload, trustPayload, sampleReads,
  sampleFrame, installSampleBridge, openSample } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

const priorityEnvelope = (overview: unknown, revision = "vault-fixture") => ({
  state: "ready", freshness: "current", lifecycle: "equal", revision,
  overview, accounts: overview, error: "",
});

describe("vault", () => {
  it("restores from welcome without opening another vault or remembering a credential", async () => {
    const calls: string[] = [];
    const rememberVault = vi.fn();
    window.orionVivaBridge = {
      rememberVault,
      request: async <T,>(request: { operation: string }) => {
        calls.push(request.operation);
        return { protocol: "2.1", request_id: "recovery", ok: true, result: { kind: "completed", message: "Synthetic backup restored.", reason: "", state: {} } as T };
      },
      pickDocumentPaths: async () => ["/synthetic/copy.orionvault"],
      pickVaultDirectory: async () => "/synthetic/restored",
    };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Restore a backup" }));
    fireEvent.click(view.getByRole("button", { name: "Choose backup file" }));
    await waitFor(() => expect(view.getByLabelText("Backup file")).toHaveValue("/synthetic/copy.orionvault"));
    fireEvent.click(view.getByRole("button", { name: "Choose restore folder" }));
    await waitFor(() => expect(view.getByLabelText("Empty destination folder")).toHaveValue("/synthetic/restored"));
    fireEvent.change(view.getByLabelText("Backup passphrase"), { target: { value: "synthetic phrase" } });
    fireEvent.submit(view.getByRole("button", { name: "Restore backup" }).closest("form")!);
    await waitFor(() => expect(view.getByText("Synthetic backup restored.")).toBeVisible());
    expect(calls.filter((operation) => operation !== "bridge.handshake")).toEqual(["viva.vault.restore"]);
    expect(rememberVault).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Open restored vault" }));
    expect(view.getByLabelText("Vault directory")).toHaveValue("/synthetic/restored");
    expect(view.getByRole("radio", { name: "Open an existing vault" })).toBeChecked();
    expect(view.getByLabelText("Passphrase")).toHaveValue("");
    expect(calls.filter((operation) => operation !== "bridge.handshake")).toEqual(["viva.vault.restore"]);
  });
  it("starts with welcome choices and reveals creation fields only after an explicit choice", () => {
    const request = vi.fn();
    window.orionVivaBridge = { request: async <T,>(frame: { operation: string }) => { request(frame); return { protocol: "2.0", request_id: "req", ok: true, result: {} as T }; } };
    const view = render(<App />);
    expect(view.getByRole("heading", { name: "Your financial picture", level: 1 })).toBeVisible();
    expect(view.getByRole("button", { name: "Try sample data" })).toBeVisible();
    expect(view.queryByRole("button", { name: "Open the five-year life" })).toBeNull();
    expect(view.getByRole("button", { name: "Open existing vault" })).toBeVisible();
    expect(view.queryByLabelText("Vault directory")).not.toBeInTheDocument();
    expect(view.queryByLabelText("Passphrase")).not.toBeInTheDocument();
    expect(view.queryByRole("navigation")).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Set up my vault" }));
    expect(view.getByRole("radio", { name: "Make a new vault in that folder" })).toBeChecked();
    expect(view.getByLabelText("Passphrase")).toHaveAttribute("autocomplete", "new-password");
    expect(view.getByRole("button", { name: "Make and open vault" })).toBeVisible();
    expect(request.mock.calls.every((call) => call[0]?.operation === "bridge.handshake")).toBe(true);
  });

  it("announces pending host close and focuses the heading after access ends", async () => {
    installSampleBridge();
    let finish!: () => void;
    const close = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    window.orionVivaBridge!.closeVault = close;
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Try sample data" }));
    await waitFor(() => expect(view.getByText(moments.sample_frame)).toBeInTheDocument());
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    fireEvent.click(view.getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    const closing = view.getAllByRole("button", { name: "Closing vault…" })[0];
    expect(closing).toHaveAttribute("aria-disabled", "true");
    expect(closing).toHaveAccessibleDescription("Closing vault… Wait for OrionViva to end access.");
    fireEvent.click(closing);
    expect(close).toHaveBeenCalledOnce();
    await act(async () => finish());
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture" })).toHaveFocus());
    expect(view.queryByText("Vault open")).not.toBeInTheDocument();
  });

  it("lets the keyboard choose creation explicitly without opening anything", async () => {
    const user = userEvent.setup();
    const request = vi.fn();
    window.orionVivaBridge = { request: async <T,>(frame: { operation: string }) => { request(frame); return { protocol: "2.0", request_id: "req", ok: true, result: {} as T }; } };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
    const existing = view.getByRole("radio", { name: "Open an existing vault" });
    expect(existing).toBeChecked();
    existing.focus();
    await user.keyboard("{ArrowDown}");
    expect(view.getByRole("radio", { name: "Make a new vault in that folder" })).toBeChecked();
    expect(view.getByLabelText("Passphrase")).toHaveAttribute("autocomplete", "new-password");
    expect(view.getByRole("button", { name: "Make and open vault" })).toBeVisible();
    await user.keyboard("{ArrowUp}");
    expect(existing).toBeChecked();
    expect(view.getByLabelText("Passphrase")).toHaveAttribute("autocomplete", "current-password");
    expect(request.mock.calls.every((call) => call[0]?.operation === "bridge.handshake")).toBe(true);
  });

  it("announces an automatic-open timeout and restores the manual recovery control", async () => {
    vi.useFakeTimers();
    window.orionVivaBridge = {
      openRememberedVault: () => new Promise(() => undefined),
      request: async () => { throw new Error("not reached"); },
    };
    const view = render(<App />);
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(2_001); });
      expect(view.getByRole("status")).toHaveTextContent("Automatic opening stopped answering");
      const manual = view.getByRole("button", { name: "Open local vault" });
      expect(manual).not.toHaveAttribute("aria-disabled", "true");
      expect(view.getByLabelText("Passphrase")).toBeEnabled();
      expect(view.getByLabelText("Passphrase")).toHaveFocus();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
  it("keeps local and remembered vault opens mutually exclusive", async () => {
    const user = userEvent.setup();
    let finishRememberedCheck: (result: { state: "absent" }) => void = () => {};
    const rememberedCheck = new Promise<{ state: "absent" }>((resolve) => {
      finishRememberedCheck = resolve;
    });
    window.orionVivaBridge = {
      openRememberedVault: async () => rememberedCheck,
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        }
        const data = payload.surface === "overview"
          ? { accounts: [] }
          : payload.surface === "documents"
            ? { documents: [] }
            : payload.surface === "review"
              ? reviewEmptyPayload
              : payload.surface === "trust"
                ? trustPayload
                : payload.surface === "activity"
                  ? activityPayload
                  : { questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };

    const { getByLabelText, getByRole, queryByLabelText } = render(<App />);
    const existingChoice = getByRole("button", { name: "Open existing vault" });
    expect(existingChoice).toHaveAttribute("aria-disabled", "true");
    await user.click(existingChoice);
    expect(queryByLabelText("Vault directory")).not.toBeInTheDocument();
    await act(async () => { finishRememberedCheck({ state: "absent" }); });
    await user.click(existingChoice);
    await user.type(getByLabelText("Vault directory"), "/explicit/vault");
    await user.type(getByLabelText("Passphrase"), "secret");
    await user.click(getByRole("button", { name: "Open local vault" }));
    await waitFor(() => expect(getByRole("button", { name: "Close this vault" })).toBeVisible());
    expect(getByRole("button", { name: "Close this vault" })).toBeVisible();
  });

  it("prefills the selected directory when the remembered vault is locked", async () => {
    window.orionVivaBridge = {
      request: async <T,>() => ({ protocol: "2.0", request_id: "req", ok: true, result: {} as T }),
      openRememberedVault: async () => ({ state: "locked", directory: "/remembered/locked-vault" }),
    };

    const { getByLabelText, getByText } = render(<App />);

    await waitFor(() => expect(getByLabelText("Vault directory")).toHaveValue("/remembered/locked-vault"));
    expect(getByText(/remembered vault is still selected/i)).toBeInTheDocument();
    expect(getByLabelText("Passphrase")).toHaveValue("");
  });

  it("asks the native host to choose a vault directory and copies the selection into the manual field", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const pickVaultDirectory = vi.fn(async () => "/chosen/local-vault");
    window.orionVivaBridge = {
      request: async <T,>() => ({ protocol: "1.0", request_id: "req", ok: true, result: {} as T }),
      pickVaultDirectory,
    };

    try {
      const { getByLabelText, getByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));

      await user.click(getByRole("button", { name: /choose folder/i }));

      expect(pickVaultDirectory).toHaveBeenCalledTimes(1);
      expect(getByLabelText("Vault directory")).toHaveValue("/chosen/local-vault");
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("treats a cancelled native picker as a no-op and keeps the manual path", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const pickVaultDirectory = vi.fn(async () => null);
    window.orionVivaBridge = {
      request: async <T,>() => ({ protocol: "1.0", request_id: "req", ok: true, result: {} as T }),
      pickVaultDirectory,
    };

    try {
      const { getByLabelText, getByRole, queryByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/manual/vault");

      await user.click(getByRole("button", { name: /choose folder/i }));

      expect(pickVaultDirectory).toHaveBeenCalledTimes(1);
      expect(getByLabelText("Vault directory")).toHaveValue("/manual/vault");
      expect(queryByRole("status")).toBeNull();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("keeps picker failures bounded and leaves manual entry available", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const hostFailure = "dialog failed while reading /private/vault";
    window.orionVivaBridge = {
      request: async <T,>() => ({ protocol: "1.0", request_id: "req", ok: true, result: {} as T }),
      pickVaultDirectory: async () => { throw new Error(hostFailure); },
    };

    try {
      const { getAllByRole, getByLabelText, getByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/manual/vault");

      await user.click(getByRole("button", { name: /choose folder/i }));

      expect(getAllByRole("status")[0]).toHaveTextContent(/folder picker could not be opened/i);
      expect(getAllByRole("status")[0]).not.toHaveTextContent(hostFailure);
      expect(getByLabelText("Vault directory")).toHaveValue("/manual/vault");
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("opens a local vault through the injected host bridge", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => ({
        protocol: "1.0",
        request_id: "req",
        ok: true,
        result: (operation === "bridge.open_vault"
          ? { state: "opened" }
          : { surface: payload.surface, job_id: "job-1", data: payload.surface === "overview" ? { accounts: [], as_of: "August 1, 2026" } : payload.surface === "documents" ? { documents: [] } : payload.surface === "trust" ? trustPayload : payload.surface === "activity" ? activityPayload : { questions: [], total: 0 } }) as T,
      }),
    };

    try {
      const { getAllByText, getByLabelText, getByRole, getByText, queryByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      await waitFor(() => expect(getByText("Private vault")).toBeInTheDocument());
      expect(getByText("Opened on this device")).toBeInTheDocument();
      expect(getByRole("button", { name: "Close this vault" })).toBeVisible();
      expect(getByRole("button", { name: "Close this vault" })).toBeEnabled();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("hides the sample surface as soon as a private vault opens, while live reads are still pending", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let releaseReads: () => void = () => {};
    const readsCanFinish = new Promise<void>((resolve) => {
      releaseReads = resolve;
    });
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        await readsCanFinish;
        const overview = { accounts: [] };
        const data = payload.surface === "overview_accounts"
          ? priorityEnvelope(overview, "pending-release")
          : payload.surface === "overview"
          ? { accounts: [] }
          : payload.surface === "documents"
            ? { documents: [] }
            : payload.surface === "review"
              ? reviewEmptyPayload
            : payload.surface === "trust"
              ? trustPayload
              : payload.surface === "activity"
                ? activityPayload
              : { questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };

    try {
      const { getByLabelText, getByRole, getByText, queryByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      expect(getByText("Private vault")).toBeInTheDocument();
      expect(getByText("Loading Overview and Accounts from this vault…", { selector: ".empty-state span" })).toBeInTheDocument();
      expect(queryByText("USD 17,486.45")).not.toBeInTheDocument();
      expect(queryByText("Everyday Checking")).not.toBeInTheDocument();
      releaseReads();
      await waitFor(() => expect(getByText("No accounts yet", { selector: "strong" })).toBeInTheDocument());
      expect(queryByText("Loading Overview and Accounts from this vault…", { selector: ".empty-state span" })).not.toBeInTheDocument();
    } finally {
      releaseReads();
      window.orionVivaBridge = previousBridge;
    }
  });

  it("keeps navigation operable while the priority read settles", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let releaseReads: () => void = () => {};
    const readsCanFinish = new Promise<void>((resolve) => {
      releaseReads = resolve;
    });
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        await readsCanFinish;
        const overview = { accounts: [{ account: "late-private", name: "Late private account", balance: { amount: "999.99", grade: "verified" } }] };
        const data = payload.surface === "overview_accounts"
          ? priorityEnvelope(overview, "replacement-release")
          : payload.surface === "overview"
          ? overview
          : payload.surface === "documents"
            ? { documents: [{ id: "late-private-document", doc_type: "statement" }] }
            : { questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };

    try {
      const { getAllByText, getAllByRole, getByLabelText, getByRole, getByText, queryByRole, queryByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      expect(getByText("Loading Overview and Accounts from this vault…", { selector: ".empty-state span" })).toBeInTheDocument();
      await user.click(getByRole("button", { name: "Statements" }));
      expect(getByRole("heading", { name: "Statements & documents" })).toBeInTheDocument();
      expect(queryByText("Late private account")).not.toBeInTheDocument();
      releaseReads();
      await user.click(getByRole("button", { name: "Overview" }));
      await waitFor(() => expect(getAllByText("Late private account").length).toBeGreaterThan(0));
      await user.click(getAllByRole("button", { name: "Close this vault" })[0]);
      expect(getByRole("heading", { name: "Your financial picture", level: 1 })).toBeInTheDocument();
      expect(queryByRole("button", { name: "Overview" })).not.toBeInTheDocument();
      expect(queryByText("late-private-document")).not.toBeInTheDocument();
    } finally {
      releaseReads();
      window.orionVivaBridge = previousBridge;
    }
  });

  it("renders combined live surfaces, and closing takes every one of them away", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        const surface = payload.surface;
        const overview = { as_of: "2026-08-18", accounts: [{ account: "live-account", name: "Private checking", kind: "deposit", currency: "USD", balance: { amount: "101.25", grade: "conflicted", dated: "2026-08-18" } }] };
        const data = surface === "overview_accounts"
          ? priorityEnvelope(overview, "combined-live")
          : surface === "overview"
          ? overview
          : surface === "documents"
            ? { documents: [{ id: "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd", doc_type: "statement", resolved: false, raw_available: true }] }
            : surface === "conversation"
              ? { turns: [], questions: [reviewBoundQuestion({ id: "live-question", kind: "identity", text: "Is this your account?", why: "Account identity is unresolved." })], total: 1, tail: { count: 0, amount: "0" }, pending: { count: 0 }, invite: "Write an answer", answered_by_document: "A document answers this" }
              : surface === "review" ? reviewQuestionPayload([{ id: "live-question", text: "Is this your account?", why: "Account identity is unresolved." }])
              : surface === "trust" ? trustPayload : activityPayload;
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface, job_id: "job", data: surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
    };

    try {
      const { getAllByRole, getByLabelText, getByRole, getByText, getAllByText, queryByRole, queryByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      // Twice on the screen: the account card and the selected-account panel. A
      // figure carries its subject in text a reader hears and a screen does not
      // show, and this counts what is shown.
      await waitFor(() => expect(getAllByText("Private checking", { ignore: "script, style, .figure-invitation" })).toHaveLength(2));
      expect(getByText("Private vault")).toBeInTheDocument();
      expect(getByText("Opened on this device")).toBeInTheDocument();
      expect(queryByText("Private vault · Opened on this device")).not.toBeInTheDocument();
      expect(queryByRole("complementary", { name: "Vault source" })).not.toBeInTheDocument();
      expect(getByText("The surfaces below are read from this vault. Features that are not connected stay hidden or say so.")).toBeInTheDocument();
      expect(getAllByText("Conflicting evidence").length).toBeGreaterThan(0);
      expect(queryByText("101.25")).not.toBeInTheDocument();
      expect(getAllByText("Amount unavailable from this preview read.").length).toBeGreaterThan(0);
      expect(queryByText("USD 17,486.45")).not.toBeInTheDocument();
      expect(queryByText(/silverline-checking/i)).not.toBeInTheDocument();
      expect(queryByText("Every figure carries its date, scope, and evidence. Uncertainty stays visible.")).not.toBeInTheDocument();
      expect(queryByText("Document capture is not connected for this vault.")).not.toBeInTheDocument();
      expect(queryByRole("button", { name: /add document/i })).not.toBeInTheDocument();

      await user.click(getByRole("button", { name: "Accounts" }));
      expect(queryByText("101.25")).not.toBeInTheDocument();
      expect(getAllByText("Amount unavailable from this preview read.").length).toBeGreaterThan(0);
      await user.click(getByRole("button", { name: "Overview" }));

      await user.click(getByRole("button", { name: /ask viva/i }));
      expect(getByRole("button", { name: /^Ask$/i })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("Recorded conversation is unavailable");
      expect(queryByText("What changed this month?")).not.toBeInTheDocument();
      await user.click(getByRole("button", { name: /close ask viva/i }));

      await user.click(getByRole("button", { name: "Statements" }));
      expect(getByRole("heading", { name: "statement" })).toBeInTheDocument();
      expect(getAllByText(/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd/).length).toBeGreaterThan(0);
      expect(queryByText("Capture queue")).not.toBeInTheDocument();
      expect(queryByRole("button", { name: /choose a/i })).not.toBeInTheDocument();
      expect(queryByText("Document capture unavailable")).not.toBeInTheDocument();

      await user.click(getByRole("button", { name: /^Review, 1 actionable item$/i }));
      await user.click(getByRole("button", { name: "Answer question" }));
      expect(getByRole("heading", { name: "Is this your account?" })).toBeInTheDocument();
      expect(queryByRole("textbox", { name: "Your answer" })).not.toBeInTheDocument();
      expect(getByRole("button", { name: "Set aside for now" })).toBeInTheDocument();
      expect(getByText("Open Statements for document details; source documents cannot be opened from this question.")).toBeInTheDocument();
      // The read supplies an invitation to answer in a sentence. Nothing here
      // can take one, so a real vault's invitation is never put to a person.
      expect(queryByText("Write an answer")).not.toBeInTheDocument();
      expect(queryByText(/invites an answer in a sentence/)).not.toBeInTheDocument();
      await user.click(getByRole("button", { name: /close review question/i }));

      await user.click(getAllByRole("button", { name: "Close this vault" })[0]);
      expect(getByRole("heading", { name: "Your financial picture", level: 1 })).toBeInTheDocument();
      expect(queryByRole("button", { name: "Overview" })).not.toBeInTheDocument();
      expect(queryByText("Private checking")).not.toBeInTheDocument();
      expect(queryByText("dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd")).not.toBeInTheDocument();
      expect(queryByText("Is this your account?")).not.toBeInTheDocument();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("renders a complete backend canonical account display byte-for-byte", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const canonicalDisplay = "Canonical backend display — USD 202.50";
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        const overview = { accounts: [{ account: "complete-account", name: "Complete account", balance: { amount: "202.50", display: canonicalDisplay, measure: "balance", currency: "USD", dated: "2026-08-18", coverage: "Statement period ending 2026-08-18", provenance: "document live-doc, page 7", grade: "verified" } }] };
        const data = payload.surface === "overview_accounts"
          ? priorityEnvelope(overview, "canonical-display")
          : payload.surface === "overview"
          ? overview
          : payload.surface === "documents" ? { documents: [] } : payload.surface === "trust" ? trustPayload : payload.surface === "activity" ? activityPayload : { questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };

    try {
      const { getByLabelText, getByRole, getAllByText, queryByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      await waitFor(() => expect(getAllByText(canonicalDisplay).length).toBeGreaterThan(0));
      expect(queryByText("202.50")).not.toBeInTheDocument();
      await user.click(getByRole("button", { name: "Accounts" }));
      expect(getAllByText(canonicalDisplay).length).toBeGreaterThan(0);
      expect(queryByText("202.50")).not.toBeInTheDocument();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("renders an explicit empty state for every private-vault destination", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const pickBackupSavePath = vi.fn(async () => "/synthetic/backup.orionvault");
    const pickDocumentPaths = vi.fn(async () => ["/synthetic/restore.orionvault"]);
    const pickVaultDirectory = vi.fn(async () => "/synthetic/restored");
    window.orionVivaBridge = { pickBackupSavePath, pickDocumentPaths, pickVaultDirectory,
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        const overview = { accounts: [] };
        const data = payload.surface === "overview_accounts"
          ? priorityEnvelope(overview, "empty-private")
          : payload.surface === "overview"
          ? { accounts: [] }
          : payload.surface === "documents"
            ? { documents: [] }
            : payload.surface === "review"
              ? reviewEmptyPayload
            : payload.surface === "trust"
              ? trustPayload
              : payload.surface === "activity"
                ? activityPayload
              : { turns: [], questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data: payload.surface === "documents" ? documentsPageFixture(data, (payload.parameters as Record<string, string>)?.selected_document_id) : data } as T };
      },
    };

    try {
      const { getAllByRole, getAllByText, getByLabelText, getByRole, getByText, queryByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      await waitFor(() => expect(getByText("No accounts yet", { selector: "strong" })).toBeInTheDocument());
      expect(getByRole("heading", { name: "Start with a statement" })).toBeVisible();
      await user.click(getByRole("button", { name: "Go to statements" }));
      expect(getByRole("heading", { level: 1, name: "Statements & documents" })).toBeVisible();
      await user.click(getByRole("button", { name: "Overview" }));
      expect(getByText("Local source", { selector: ".privacy-lock span" })).toBeInTheDocument();
      expect(getByText("Vault & privacy").closest("details")).not.toHaveAttribute("open");
      expect(getAllByRole("button", { name: "Open the sample vault" })[0]).toBeInTheDocument();
      await user.click(getByRole("button", { name: "Accounts" }));
      expect(getByText("No accounts yet", { selector: "strong" })).toBeInTheDocument();
      expect(getAllByRole("button", { name: "Open the sample vault" })[0]).toBeInTheDocument();
      await user.click(getByRole("button", { name: "Statements" }));
      expect(getByText("No statements or documents yet", { selector: "strong" })).toBeInTheDocument();
      expect(getAllByRole("button", { name: "Open the sample vault" })[0]).toBeInTheDocument();
      await user.click(getByRole("button", { name: "Review, count unavailable" }));
      expect(getByText("Nothing to review", { selector: "strong" })).toBeInTheDocument();
      await user.click(getByRole("button", { name: "Transactions" }));
      // Transactions is a read. A vault that knows of nothing moving says so,
      // which is not the same as nothing having moved.
      expect(getAllByText(moments.activity_empty).length).toBeGreaterThan(0);
      await user.click(getByRole("button", { name: "Trust & settings" }));
      // Trust is a read, and a vault that has sent nothing says so with the
      // same prominence as one that has. That emptiness is the record.
      expect(getAllByText(moments.outbound_none).length).toBeGreaterThan(0);
      await user.click(getByRole("button", { name: "Choose backup location" }));
      await user.click(getByRole("button", { name: "Choose backup file" }));
      await user.click(getByRole("button", { name: "Choose restore folder" }));
      expect(getByLabelText("Write the copy to")).toHaveValue("/synthetic/backup.orionvault");
      expect(getByLabelText("Bring back the copy at")).toHaveValue("/synthetic/restore.orionvault");
      expect(getByLabelText("Into the empty folder")).toHaveValue("/synthetic/restored");
      expect(pickBackupSavePath).toHaveBeenCalledTimes(1);
      expect(pickDocumentPaths).toHaveBeenCalledTimes(1);
      expect(pickVaultDirectory).toHaveBeenCalledTimes(1);
      await user.click(getByRole("button", { name: "Accounts" }));
      await user.click(getAllByRole("button", { name: "Close this vault" })[0]);
      expect(getByRole("heading", { name: "Your financial picture", level: 1 })).toBeInTheDocument();
      expect(queryByRole("button", { name: "Overview" })).not.toBeInTheDocument();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("reports a partial private-vault read without discarding successful surfaces", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { requestId: string; operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") {
          return { protocol: "1.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        }
        if (payload.surface === "documents") {
          throw new Error("private path must stay bounded");
        }
        const overview = { accounts: [{ account: "kept-account", name: "Kept account", balance: { amount: "1", grade: "unverified" } }] };
        const data = payload.surface === "overview_accounts"
          ? priorityEnvelope(overview, "partial-secondary")
          : payload.surface === "overview"
          ? overview
          : { questions: [], total: 0 };
        return { protocol: "1.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };

    try {
      const { getAllByRole, getByLabelText, getByRole, getByText, getAllByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      expect(getAllByText("Kept account", { ignore: "script, style, .figure-invitation" })).toHaveLength(2);
      await user.click(getByRole("button", { name: "Statements" }));
      expect(await waitFor(() => getByText("The documents section could not be read. The private vault is still open."))).toBeInTheDocument();
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("validates the vault-open form before calling the host", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const operations: string[] = [];
    window.orionVivaBridge = {
      request: async <T,>(frame: { operation: string }) => {
        operations.push(frame.operation);
        return { protocol: "1.0", request_id: "req", ok: true, result: { state: "opened" } as T };
      },
    };

    try {
      const { getByRole, getByText } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.click(getByRole("button", { name: "Open local vault" }));

      expect(getByText("Enter a vault directory and passphrase to open a local vault.")).toBeInTheDocument();
      expect(operations.filter((operation) => operation !== "bridge.handshake")).toEqual([]);
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("shows an opening state while the host request is pending", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    let resolveRequest: (() => void) | undefined;
    window.orionVivaBridge = {
      request: <T,>() => new Promise<{ protocol: string; request_id: string; ok: boolean; result: T }>((resolve) => {
        resolveRequest = () => resolve({
          protocol: "1.0",
          request_id: "req",
          ok: true,
          result: {} as T,
        });
      }),
    };

    try {
      const { getByLabelText, getByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));

      const control = getByRole("button", { name: "Opening vault..." });
      expect(control).not.toHaveAttribute("disabled");
      expect(control).toHaveAttribute("aria-disabled", "true");
      // The submit control references the passphrase consequence and pending explanation.
      // Fuller protection details remain expandable.
      expect(control).toHaveAccessibleDescription("Keep your passphrase somewhere safe. You need it to open a copy of this vault on another device. Your vault is answering the last request. Pressing again does nothing until it has.");
      resolveRequest?.();
      // Destination reads begin only after authentication completes and do not lock the
      // shell or the vault controls while they settle.
      await waitFor(() => expect(getByRole("button", { name: "Open local vault" })).not.toHaveAttribute("aria-disabled", "true"));
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("shows a bounded open error and clears the passphrase", async () => {
    const user = userEvent.setup();
    const previousBridge = window.orionVivaBridge;
    const secret = "correct horse battery staple";
    window.orionVivaBridge = {
      request: async <T,>() => ({
        protocol: "1.0",
        request_id: "req",
        ok: false,
        error: { code: "vault_open_failed", message: "internal details must not reach the UI" },
      } as { protocol: string; request_id: string; ok: boolean; error: { code: string; message: string }; result?: T }),
    };

    try {
      const { getAllByRole, getByLabelText, getByRole } = render(<App />);
      fireEvent.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), secret);
      await user.click(getByRole("button", { name: "Open local vault" }));

      expect(getAllByRole("status")[0]).toHaveTextContent("The local vault could not be opened.");
      expect(getAllByRole("status")[0]).not.toHaveTextContent(secret);
      expect(getByLabelText("Passphrase")).toHaveValue("");
    } finally {
      window.orionVivaBridge = previousBridge;
    }
  });

  it("scopes priority loading and keeps wide navigation operable with one live owner", async () => {
    const user = userEvent.setup();
    let releasePriority: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => { releasePriority = resolve; });
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        if (payload.surface === "overview_accounts") await waiting;
        const overview = { accounts: [] };
        const data = payload.surface === "overview_accounts" ? priorityEnvelope(overview, "scoped") : payload.surface === "documents" ? { documents: [] } : payload.surface === "review" ? reviewEmptyPayload : payload.surface === "trust" ? trustPayload : payload.surface === "activity" ? activityPayload : { turns: [], questions: [], total: 0 };
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
    await user.type(view.getByLabelText("Vault directory"), "/vault");
    await user.type(view.getByLabelText("Passphrase"), "secret");
    await user.click(view.getByRole("button", { name: "Open local vault" }));
    const busy = view.container.querySelector('[aria-busy="true"]');
    expect(busy).toHaveClass("priority-destination");
    expect(view.getAllByRole("status")).toHaveLength(1);
    await user.click(view.getByRole("button", { name: "Statements" }));
    expect(view.getByRole("heading", { name: "Statements & documents" })).toBeInTheDocument();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
    releasePriority?.();
  });

  it("makes retry idempotent, retains stale data on failure, and focuses the heading after success", async () => {
    const user = userEvent.setup();
    const retryReplies: Array<(value: unknown) => void> = [];
    let priorityCalls = 0;
    const staleOverview = { accounts: [{ account: "stale", name: "Last complete account", balance: { amount: "1", grade: "verified" } }] };
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        if (payload.surface === "overview_accounts") {
          priorityCalls += 1;
          if (priorityCalls === 1) return { protocol: "2.0", request_id: "stale", ok: true, result: { surface: "overview_accounts", job_id: "job", data: { ...priorityEnvelope(staleOverview, "old"), state: "stale", freshness: "stale", lifecycle: "stale" } } as T };
          const result = await new Promise<unknown>((resolve) => retryReplies.push(resolve));
          return { protocol: "2.0", request_id: "retry", ok: true, result: { surface: "overview_accounts", job_id: "job", data: result } as T };
        }
        const data = payload.surface === "documents" ? { documents: [] } : payload.surface === "review" ? reviewEmptyPayload : payload.surface === "trust" ? trustPayload : payload.surface === "activity" ? activityPayload : { turns: [], questions: [], total: 0 };
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
    await user.type(view.getByLabelText("Vault directory"), "/vault");
    await user.type(view.getByLabelText("Passphrase"), "secret");
    await user.click(view.getByRole("button", { name: "Open local vault" }));
    const retry = await view.findByRole("button", { name: "Retry" });
    expect(view.getAllByText("Last complete account").length).toBeGreaterThan(0);
    retry.focus();
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(priorityCalls).toBe(2);
    expect(view.getByRole("button", { name: "Retrying…" })).toHaveAttribute("aria-disabled", "true");
    expect(view.getAllByText("Last complete account").length).toBeGreaterThan(0);
    await act(async () => retryReplies.shift()?.({ state: "degraded", freshness: "unavailable", lifecycle: "degraded", revision: "", overview: null, accounts: null, error: "read_store_unavailable" }));
    await waitFor(() => expect(view.getByText(/still could not be brought up to date/i)).toBeInTheDocument());
    expect(view.getAllByText("Last complete account").length).toBeGreaterThan(0);
    expect(view.getByRole("button", { name: "Retry" })).toHaveFocus();
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    await act(async () => retryReplies.shift()?.(priorityEnvelope({ accounts: [] }, "new")));
    await waitFor(() => expect(view.getByText("Your financial picture is up to date.")).toBeInTheDocument());
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture" })).toHaveFocus());
  });

  it.each([
    { width: 1440, layout: "wide" },
    { width: 600, layout: "narrow" },
  ] as const)("keeps the user-selected destination and focus when a priority retry finishes in the $layout layout", async ({ width, layout }) => {
    installResponsiveMatchMedia(width);
    const user = userEvent.setup();
    let resolveRetry: ((value: unknown) => void) | undefined;
    let priorityCalls = 0;
    const staleOverview = { accounts: [{ account: "stale", name: "Last complete account", balance: { amount: "1", grade: "verified" } }] };
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        if (payload.surface === "overview_accounts") {
          priorityCalls += 1;
          if (priorityCalls === 1) return { protocol: "2.0", request_id: "stale", ok: true, result: { surface: "overview_accounts", job_id: "job", data: { ...priorityEnvelope(staleOverview, "old"), state: "stale", freshness: "stale", lifecycle: "stale" } } as T };
          const result = await new Promise<unknown>((resolve) => { resolveRetry = resolve; });
          return { protocol: "2.0", request_id: "retry", ok: true, result: { surface: "overview_accounts", job_id: "job", data: result } as T };
        }
        const data = payload.surface === "documents" ? { documents: [] } : payload.surface === "review" ? reviewEmptyPayload : payload.surface === "trust" ? trustPayload : payload.surface === "activity" ? activityPayload : { turns: [], questions: [], total: 0 };
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data } as T };
      },
    };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
    await user.type(view.getByLabelText("Vault directory"), "/vault");
    await user.type(view.getByLabelText("Passphrase"), "secret");
    await user.click(view.getByRole("button", { name: "Open local vault" }));
    await user.click(await view.findByRole("button", { name: "Retry" }));
    expect(view.getByRole("button", { name: "Retrying…" })).toHaveAttribute("aria-disabled", "true");

    if (layout === "narrow") await user.click(view.getByRole("button", { name: "Open navigation" }));
    const statementsNavigation = view.getByRole("button", { name: "Statements" });
    await user.click(statementsNavigation);
    const statementsHeading = view.getByRole("heading", { name: "Statements & documents" });
    if (layout === "narrow") await waitFor(() => expect(statementsHeading).toHaveFocus());
    else expect(statementsNavigation).toHaveFocus();

    await act(async () => resolveRetry?.(priorityEnvelope({ accounts: [{ account: "fresh", name: "Late replacement account" }] }, "new")));
    await waitFor(() => expect(view.getByRole("heading", { name: "Statements & documents" })).toBeInTheDocument());
    expect(view.queryByText("Last complete account")).toBeNull();
    expect(view.queryByText("Late replacement account")).toBeNull();
    if (layout === "narrow") expect(statementsHeading).toHaveFocus();
    else expect(statementsNavigation).toHaveFocus();
  });

  it("moves narrow navigation focus to the selected priority heading while it loads", async () => {
    installResponsiveMatchMedia(600);
    const user = userEvent.setup();
    const waiting = new Promise<void>(() => undefined);
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened", priority_reads: ["overview_accounts"] } as T };
        if (payload.surface === "overview_accounts") await waiting;
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "job", data: {} } as T };
      },
    };
    const view = render(<App />);
    fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
    await user.type(view.getByLabelText("Vault directory"), "/vault");
    await user.type(view.getByLabelText("Passphrase"), "secret");
    await user.click(view.getByRole("button", { name: "Open local vault" }));
    await user.click(view.getByRole("button", { name: "Open navigation" }));
    await user.click(view.getByRole("button", { name: "Accounts" }));
    await waitFor(() => expect(view.getByRole("heading", { name: "Accounts" })).toHaveFocus());
    expect(view.getByText("Loading Overview and Accounts from this vault…")).toBeInTheDocument();
  });
});

describe("automatic publication recovery", () => {
  it("recovers the selected Review screen without moving navigation focus", async () => {
    vi.useFakeTimers();
    let priorityCalls = 0;
    let reviewCalls = 0;
    const surfaces: unknown[] = [];
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        surfaces.push(payload.surface);
        let data: unknown = { turns: [], questions: [], total: 0 };
        if (payload.surface === "overview_accounts") {
          priorityCalls += 1;
          data = { ...priorityEnvelope({ accounts: [] }), ...(priorityCalls === 1 ? { state: "stale", freshness: "stale", lifecycle: "stale" } : {}) };
        } else if (payload.surface === "review") {
          reviewCalls += 1;
          data = reviewCalls === 1 ? { state: "failed", reason: "read_store_unavailable" } : reviewEmptyPayload;
        }
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "synthetic", data } as T };
      },
    };
    const view = render(<App />);
    try {
      fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
      fireEvent.change(view.getByLabelText("Vault directory"), { target: { value: "/synthetic" } });
      fireEvent.change(view.getByLabelText("Passphrase"), { target: { value: "synthetic" } });
      await act(async () => { fireEvent.click(view.getByRole("button", { name: "Open local vault" })); });
      const navigation = view.getByRole("button", { name: /Review, count unavailable/ });
      navigation.focus();
      await act(async () => { fireEvent.click(navigation); });
      expect(view.getByRole("button", { name: "Retry this screen" })).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(250); });
      expect(view.queryByRole("button", { name: "Retry this screen" })).toBeNull();
      expect(view.getByRole("heading", { name: "Review", level: 1 })).toBeInTheDocument();
      expect(navigation).toHaveFocus();
      expect(reviewCalls).toBe(2);
      expect(surfaces).not.toContain("trust");
      expect(surfaces).not.toContain("documents");
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});

describe("focused automatic publication recovery", () => {
  it("restores the Review heading when automatic recovery removes focused Retry", async () => {
    vi.useFakeTimers();
    let priorityCalls = 0;
    let reviewCalls = 0;
    const surfaces: unknown[] = [];
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        surfaces.push(payload.surface);
        let data: unknown = { turns: [], questions: [], total: 0 };
        if (payload.surface === "overview_accounts") {
          priorityCalls += 1;
          data = { ...priorityEnvelope({ accounts: [] }), ...(priorityCalls === 1 ? { state: "stale", freshness: "stale", lifecycle: "stale" } : {}) };
        } else if (payload.surface === "review") {
          reviewCalls += 1;
          data = reviewCalls === 1 ? { state: "failed", reason: "read_store_unavailable" } : reviewEmptyPayload;
        }
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "synthetic", data } as T };
      },
    };
    const view = render(<App />);
    try {
      fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
      fireEvent.change(view.getByLabelText("Vault directory"), { target: { value: "/synthetic" } });
      fireEvent.change(view.getByLabelText("Passphrase"), { target: { value: "synthetic" } });
      await act(async () => { fireEvent.click(view.getByRole("button", { name: "Open local vault" })); });
      const navigation = view.getByRole("button", { name: /Review, count unavailable/ });
      navigation.focus();
      await act(async () => { fireEvent.click(navigation); });
      expect(view.getByRole("button", { name: "Retry this screen" })).toBeInTheDocument();
      view.getByRole("button", { name: "Retry this screen" }).focus();
      await act(async () => { await vi.advanceTimersByTimeAsync(250); });
      expect(view.queryByRole("button", { name: "Retry this screen" })).toBeNull();
      expect(view.getByRole("heading", { name: "Review", level: 1 })).toBeInTheDocument();
      expect(view.getByRole("heading", { name: "Review", level: 1 })).toHaveFocus();
      expect(reviewCalls).toBe(2);
      expect(surfaces).not.toContain("trust");
      expect(surfaces).not.toContain("documents");
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});

describe("guarded destination recovery focus", () => {
  it.each([
    [1440, "success"], [600, "success"],
    [1440, "moved"], [600, "moved"],
    [1440, "failed"], [600, "failed"],
    [1440, "navigation"], [600, "navigation"],
    [1440, "close"], [600, "close"],
    [1440, "replace"], [600, "replace"],
    [1440, "dialog"], [600, "dialog"],
    [1440, "explicit"], [600, "explicit"],
    [1440, "explicit-moved"], [600, "explicit-moved"],
    [1440, "explicit-navigation"], [600, "explicit-navigation"],
    [1440, "blurred"], [600, "blurred"],
    [1440, "dialog-return"], [600, "dialog-return"],
  ] as const)("preserves focus at width %i through %s", async (width, scenario) => {
    vi.useFakeTimers();
    installResponsiveMatchMedia(width);
    let priorityCalls = 0;
    let reviewCalls = 0;
    let finish!: (value: unknown) => void;
    const pending = new Promise<unknown>((resolve) => { finish = resolve; });
    window.orionVivaBridge = {
      request: async <T,>({ operation, payload }: { operation: string; payload: Record<string, unknown> }) => {
        if (operation === "bridge.open_vault") return { protocol: "2.0", request_id: "open", ok: true, result: { state: "opened" } as T };
        let data: unknown = { turns: [], questions: [], total: 0 };
        if (payload.surface === "overview_accounts") {
          priorityCalls += 1;
          data = { ...priorityEnvelope({ accounts: [] }), ...(priorityCalls === 1 ? { state: "stale", freshness: "stale", lifecycle: "stale" } : {}) };
        } else if (payload.surface === "review") {
          reviewCalls += 1;
          data = reviewCalls === 1 ? { state: "failed", reason: "read_store_unavailable" } : reviewCalls === 2 ? await pending : reviewEmptyPayload;
        } else if (payload.surface === "documents") data = { documents: [] };
        return { protocol: "2.0", request_id: "read", ok: true, result: { surface: payload.surface, job_id: "synthetic", data } as T };
      },
    };
    const view = render(<App />);
    const openNavigation = async () => {
      if (width === 600) await act(async () => { fireEvent.click(view.getByRole("button", { name: "Open navigation" })); });
    };
    try {
      fireEvent.click(view.getByRole("button", { name: "Open existing vault" }));
      fireEvent.change(view.getByLabelText("Vault directory"), { target: { value: "/synthetic" } });
      fireEvent.change(view.getByLabelText("Passphrase"), { target: { value: "synthetic" } });
      await act(async () => { fireEvent.click(view.getByRole("button", { name: "Open local vault" })); });
      await openNavigation();
      await act(async () => { fireEvent.click(view.getByRole("button", { name: /Review, count unavailable/ })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(20); });
      const retry = view.getByRole("button", { name: "Retry this screen" });
      retry.focus();
      if (scenario === "explicit" || scenario === "explicit-moved" || scenario === "explicit-navigation") await act(async () => { fireEvent.click(retry); });
      else await act(async () => { await vi.advanceTimersByTimeAsync(250); });
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute("aria-disabled", "true");
      let preserved: Element | null = null;
      if (scenario === "moved" || scenario === "explicit-moved") {
        const target = width === 600 ? view.getByRole("button", { name: "Open navigation" }) : view.getByRole("button", { name: "Statements" });
        target.focus();
        preserved = target;
      } else if (scenario === "blurred") {
        retry.blur();
        preserved = document.activeElement;
      } else if (scenario === "navigation" || scenario === "explicit-navigation") {
        await openNavigation();
        await act(async () => { fireEvent.click(view.getByRole("button", { name: "Statements" })); });
        await act(async () => { await vi.advanceTimersByTimeAsync(20); });
        const heading = view.getByRole("heading", { name: "Statements & documents", level: 1 });
        expect(heading).toHaveFocus();
        const target = width === 600 ? view.getByRole("button", { name: "Open navigation" }) : view.getByRole("button", { name: "Statements" });
        target.focus();
        preserved = target;
      } else if (scenario === "close" || scenario === "replace") {
        await openNavigation();
        if (scenario === "close") {
          await act(async () => { fireEvent.click(view.getByRole("button", { name: "Close this vault" })); });
        } else {
          fireEvent.change(view.getByLabelText("Vault directory"), { target: { value: "/replacement" } });
          fireEvent.change(view.getByLabelText("Passphrase"), { target: { value: "synthetic" } });
          await act(async () => { fireEvent.click(view.getByRole("button", { name: "Open local vault" })); });
        }
        await act(async () => { await vi.advanceTimersByTimeAsync(20); });
        const heading = view.getByRole("heading", { level: 1 });
        heading.focus();
        preserved = heading;
      } else if (scenario === "dialog" || scenario === "dialog-return") {
        await act(async () => { fireEvent.click(view.getByRole("button", { name: "Ask Viva" })); });
        await act(async () => { await vi.advanceTimersByTimeAsync(20); });
        preserved = document.activeElement;
        expect(view.getByRole("dialog")).toContainElement(preserved as HTMLElement);
        if (scenario === "dialog-return") {
          await act(async () => { fireEvent.click(view.getByRole("button", { name: "Close Ask Viva" })); });
          await act(async () => { await vi.advanceTimersByTimeAsync(20); });
          const target = width === 600 ? view.getByRole("button", { name: "Open navigation" }) : view.getByRole("button", { name: "Statements" });
          target.focus();
          preserved = target;
        }
      }
      await act(async () => { finish(scenario === "failed" ? { state: "failed", reason: "read_store_unavailable" } : reviewEmptyPayload); });
      if (scenario === "success" || scenario === "explicit") {
        const heading = view.getByRole("heading", { name: "Review", level: 1 });
        expect(heading).toHaveFocus();
        expect(view.queryByRole("button", { name: "Retry this screen" })).toBeNull();
        const target = width === 600 ? view.getByRole("button", { name: "Open navigation" }) : view.getByRole("button", { name: "Statements" });
        target.focus();
        await act(async () => { await vi.advanceTimersByTimeAsync(50); });
        expect(target).toHaveFocus();
      } else if (scenario === "failed") {
        expect(retry).toHaveFocus();
        expect(retry).toHaveAttribute("aria-disabled", "false");
      } else expect(document.activeElement).toBe(preserved);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});

describe("five-year sample welcome entry",()=>{
 it("hides the five-year sample until the handshake reports a bundled snapshot",async()=>{
  const restore=installSampleBridge();const base=window.orionVivaBridge!;const operations:string[]=[];
  window.orionVivaBridge={...base,request:async<T,>(frame:{requestId:string;operation:string;payload:Record<string,unknown>})=>{operations.push(frame.operation);return base.request<T>(frame);}};
  try{
   const view=render(<App/>);
   expect(view.getByRole("button",{name:"Try sample data"})).toBeVisible();
   await waitFor(()=>expect(operations).toContain("bridge.handshake"));
   expect(view.queryByRole("button",{name:"Open the five-year life"})).toBeNull();
  }finally{restore();}
 });
 it("offers the five-year sample when the handshake reports a bundled snapshot",async()=>{
  const restore=installSampleBridge();const base=window.orionVivaBridge!;const payloads:Record<string,unknown>[]=[];
  window.orionVivaBridge={...base,request:async<T,>(frame:{requestId:string;operation:string;payload:Record<string,unknown>})=>{
   if(frame.operation==="bridge.handshake")return {protocol:"2.0",request_id:frame.requestId,ok:true,result:{protocol:"2.1",transport:"json-lines",revision:"sample-build",prepared_sample:"bundled"} as T};
   if(frame.operation==="bridge.sample.prepare"||frame.operation==="bridge.open_demo_vault")payloads.push(frame.payload);
   return base.request<T>(frame);
  }};
  try{
   const view=render(<App/>);
   const action=await view.findByRole("button",{name:"Open the five-year life"});
   fireEvent.click(action);
   await waitFor(()=>expect(payloads.some((payload)=>payload.sample_version==="five-year-life-v1")).toBe(true));
  }finally{restore();}
 });
});

describe("five-year sample preparation entry",()=>{
 const complete={state:"ready",sample_version:"five-year-life-v1",completed_documents:794,total_documents:794,posted_documents:793,held_documents:1,phase:"ready",message:"Ready fixture"};
 it("shows genuine supplied progress, waits for readiness, and reopens through the ordinary entry",async()=>{
  const restore=installSampleBridge();const base=window.orionVivaBridge!;const operations:string[]=[];let prepared=false;let releaseStatus:((value:unknown)=>void)|undefined;
  window.orionVivaBridge={...base,request:async<T,>(frame:{requestId:string;operation:string;payload:Record<string,unknown>})=>{
   operations.push(frame.operation);
   if(frame.operation==="bridge.sample.prepare")return {protocol:"2.0",request_id:frame.requestId,ok:true,result:(prepared?complete:{...complete,state:"preparing",completed_documents:17,posted_documents:16,held_documents:1,phase:"capturing"}) as T};
   if(frame.operation==="bridge.sample.status"){const value=await new Promise((resolve)=>{releaseStatus=resolve;});return {protocol:"2.0",request_id:frame.requestId,ok:true,result:value as T};}
   return base.request<T>(frame);
  }};
  try{
   const view=render(<App/>);fireEvent.click(view.getByRole("button",{name:"Try sample data"}));
   await waitFor(()=>expect(view.getByRole("status")).toHaveTextContent("17 of 794 documents processed · 16 posted · 1 held."));
   expect(view.getByRole("status")).toHaveTextContent("Preparing Alex Morgan’s five-year sample");expect(operations).not.toContain("bridge.open_demo_vault");
   await waitFor(()=>expect(releaseStatus).toBeTypeOf("function"),{timeout:2500});prepared=true;await act(async()=>releaseStatus!(complete));
   await waitFor(()=>expect(view.getAllByRole("button",{name:sampleFrame.leave})[0]).toBeInTheDocument());
   expect(operations.indexOf("bridge.open_demo_vault")).toBeGreaterThan(operations.indexOf("bridge.sample.status"));
   fireEvent.click(view.getAllByRole("button",{name:sampleFrame.leave})[0]);await waitFor(()=>expect(view.getByRole("button",{name:"Try sample data"})).toBeInTheDocument());
   fireEvent.click(view.getByRole("button",{name:"Try sample data"}));await waitFor(()=>expect(view.getAllByRole("button",{name:sampleFrame.leave})[0]).toBeInTheDocument());
   expect(operations.filter((operation)=>operation==="bridge.sample.prepare")).toHaveLength(2);expect(operations.filter((operation)=>operation==="bridge.sample.status")).toHaveLength(1);expect(operations.filter((operation)=>operation==="bridge.open_demo_vault")).toHaveLength(2);
  }finally{restore();}
 });
 it("keeps incomplete preparation outside the financial shell",async()=>{
  const restore=installSampleBridge();const base=window.orionVivaBridge!;const operations:string[]=[];
  window.orionVivaBridge={...base,request:async<T,>(frame:{requestId:string;operation:string;payload:Record<string,unknown>})=>{operations.push(frame.operation);if(frame.operation==="bridge.sample.prepare")return {protocol:"2.0",request_id:frame.requestId,ok:true,result:{...complete,state:"failed",completed_documents:17,posted_documents:16,held_documents:1,phase:"failed",message:"Failure fixture"} as T};return base.request<T>(frame);}};
  try{const view=render(<App/>);fireEvent.click(view.getByRole("button",{name:"Try sample data"}));await waitFor(()=>expect(view.getByText("The six-month sample is not ready. Preparation could not be completed. Try again to check it.")).toBeInTheDocument());expect(operations).not.toContain("bridge.open_demo_vault");expect(view.queryByRole("button",{name:sampleFrame.leave})).toBeNull();}finally{restore();}
 });
 it("does not poll or open from a preparation reply arriving after unmount",async()=>{
  const restore=installSampleBridge();const base=window.orionVivaBridge!;const operations:string[]=[];let resolvePreparation:((value:unknown)=>void)|undefined;
  window.orionVivaBridge={...base,request:async<T,>(frame:{requestId:string;operation:string;payload:Record<string,unknown>})=>{operations.push(frame.operation);if(frame.operation==="bridge.sample.prepare"){const value=await new Promise((resolve)=>{resolvePreparation=resolve;});return {protocol:"2.0",request_id:frame.requestId,ok:true,result:value as T};}return base.request<T>(frame);}};
  try{const view=render(<App/>);fireEvent.click(view.getByRole("button",{name:"Try sample data"}));await waitFor(()=>expect(resolvePreparation).toBeTypeOf("function"));view.unmount();await act(async()=>resolvePreparation!({...complete,state:"preparing",completed_documents:0,posted_documents:0,held_documents:0,phase:"validating"}));expect(operations.filter((operation)=>operation!=="bridge.handshake")).toEqual(["bridge.sample.prepare"]);}finally{restore();}
 });
});
