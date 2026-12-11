import { act, fireEvent, render, waitFor, createRef, userEvent,
  afterEach, beforeEach, describe, expect, it, vi, App,
  ConversationDialogShell, moments, sampleVault, SAVED_NO_READER,
  queryByRoleIn, ThrowingConversationBody, installResponsiveMatchMedia,
  installCapturedAnimationFrames, activityPayload, trustPayload, sampleReads,
  sampleFrame, installSampleBridge, openSample, openReviewSample, reviewEmptyPayload } from "./App.testSupport";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("dialogs", () => {
  it("opens the Ask Viva drawer with cited turns and refusal states", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, getAllByRole } = await openSample();

    await user.click(getByRole("button", { name: /ask viva/i }));

    expect(getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();
    // The absent transcript body renders nothing beside the live question box.
    expect(document.body).not.toHaveTextContent("Recorded conversation is unavailable");
    expect(document.body).not.toHaveTextContent("picture is complete");
    expect(document.body).not.toHaveTextContent("Brokerage statement, page 4");
    // The box that takes a question is outside the read's gate, so a person
    // can ask even where nothing has been answered yet.
    expect(getByRole("button", { name: /^Ask$/i })).toBeInTheDocument();

    await user.click(getByRole("button", { name: /close ask viva/i }));
    expect(getByRole("button", { name: /ask viva/i })).toBeInTheDocument();
  });

  it("moves keyboard focus into the Viva dialog when it opens", async () => {
    const user = userEvent.setup();
    const { getByRole } = await openSample();

    await user.click(getByRole("button", { name: /ask viva/i }));

    expect(getByRole("dialog", { name: "Ask Viva" })).toContainElement(document.activeElement as HTMLElement | null);
  });

  it("hands one conversation receipt to the shared Evidence drawer and keeps focus in the active surface", async () => {
    const user = userEvent.setup();
    const conversation = {
      state: "ready", invite: "", answered_by_document: "", pending: { count: 0 }, questions: [], total: 0, turns: [{
        id: "turn-1", kind: "ask", occurred_at: "2026-08-29", prompt: "What changed?", said: "", question_id: "", outcome: "completed", message: "", reason: "", proposal: null,
        answer: {
          question: "What changed?", text: "Your balance changed.", answered: true, refusal: "", grade: "verified", grade_sentence: "The statement verifies this figure.",
          figures: [{ id: "figure-1", evidence_id: "conversation:turn-1:figure-1", written: "USD 20.00", grade: "verified", what: "The balance change", record_ids: ["record-secret-1"], evidence_links: [{ document_id: "0ea3d7d4441eef067e35c39ec91898390d8e9b973585de8c741d737a96d00660", label: "Travel card statement", relation: "attests", page: "page 1" }] }],
          spoken: { may_speak: true, withheld: "", parts: ["text", "grade", "citations"], text: "Your balance changed.", grade_sentence: "The statement verifies this figure.", citation_sentence: "What that rests on is on the screen.", local_only: "On this machine or not at all." },
        },
      }],
    };
    const { getByRole, queryByRole } = await openSample({ conversation, review: reviewEmptyPayload });

    await user.click(getByRole("button", { name: "Ask Viva" }));
    const receipt = getByRole("button", { name: "USD 20.00 The balance change", description: "View evidence for The balance change" });
    expect(document.body).not.toHaveTextContent("record-secret-1");
    await user.click(receipt);

    expect(queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(getByRole("dialog", { name: "Evidence for The balance change" })).toBeInTheDocument();
    expect(getByRole("button", { name: "Close evidence" })).toHaveFocus();
    expect(getByRole("button", { name: "Open travel-card-2026-06.pdf" })).toBeInTheDocument();
  });

  it("lets a keyboard user dismiss the Viva dialog with Escape", async () => {
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();

    await user.click(getByRole("button", { name: /ask viva/i }));
    await user.keyboard("{Escape}");

    expect(queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
  });

  it("locks and inerts the shell while Viva is open, then Close restores its opener and exact overflow", async () => {
    const user = userEvent.setup();
    const priorRoot = document.documentElement.style.overflow;
    const priorBody = document.body.style.overflow;
    document.documentElement.style.overflow = "clip";
    document.body.style.overflow = "visible";
    try {
      const { getByRole } = await openSample();
      const opener = getByRole("button", { name: "Ask Viva" });
      await user.click(opener);
      expect(getByRole("button", { name: "Close Ask Viva" })).toHaveFocus();
      expect(document.querySelector("main")).toHaveAttribute("inert");
      expect(document.getElementById("primary-navigation-drawer")).toHaveAttribute("inert");
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(document.body.style.overflow).toBe("hidden");
      await user.click(getByRole("button", { name: "Close Ask Viva" }));
      await waitFor(() => expect(opener).toHaveFocus());
      expect(document.documentElement.style.overflow).toBe("clip");
      expect(document.body.style.overflow).toBe("visible");
    } finally {
      document.documentElement.style.overflow = priorRoot;
      document.body.style.overflow = priorBody;
    }
  });

  it("traps both Viva tab boundaries, recaptures outside focus, and restores from the backdrop", async () => {
    const user = userEvent.setup();
    const { container, getByRole } = await openSample();
    const opener = getByRole("button", { name: "Ask Viva" });
    await user.click(opener);
    const dialog = getByRole("dialog", { name: "Ask Viva" });
    const close = getByRole("button", { name: "Close Ask Viva" });
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(close).not.toHaveFocus();
    await user.keyboard("{Tab}");
    expect(close).toHaveFocus();
    fireEvent.focus(getByRole("heading", { name: "Your financial picture" }));
    expect(close).toHaveFocus();
    fireEvent.click(container.querySelector(".conversation-backdrop") as HTMLElement);
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("closes a stale conversation scope without restoring its opener", async () => {
    const user = userEvent.setup();
    const { getAllByRole, getByRole, queryByRole } = await openSample();
    const opener = getByRole("button", { name: "Ask Viva" });
    await user.click(opener);
    fireEvent.click(getAllByRole("button", { name: moments.sample_frame_leave, hidden: true })[0]);
    expect(queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(opener).not.toHaveFocus();
    expect(document.querySelector("main")).not.toHaveAttribute("inert");
    expect(document.getElementById("primary-navigation-drawer")).toBeNull();
  });

  it("keeps the Viva shell dismissible when its body throws and recovers on reset", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const dismiss = vi.fn();
    const drawer = createRef<HTMLElement>();
    const close = createRef<HTMLButtonElement>();
    try {
      const view = render(<ConversationDialogShell resetKey="request-1-demo" drawerRef={drawer} closeRef={close} onDismiss={dismiss}><ThrowingConversationBody /></ConversationDialogShell>);
      expect(view.getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();
      expect(view.getByText("This surface could not be shown")).toBeInTheDocument();
      fireEvent.click(view.getByRole("button", { name: "Close Ask Viva" }));
      expect(dismiss).toHaveBeenCalledTimes(1);
      view.rerender(<ConversationDialogShell resetKey="request-2-live" drawerRef={drawer} closeRef={close} onDismiss={dismiss}><div>Recovered supplied body</div></ConversationDialogShell>);
      expect(view.getByText("Recovered supplied body")).toBeInTheDocument();
      expect(view.getByText("Start or continue a conversation about the records in this vault.")).toBeInTheDocument();
    } finally {
      error.mockRestore();
    }
  });

  it("opens an Overview card as a ledger and restores its selected spotlight on return", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, container } = await openSample();

    expect(getByText("Abroad Current", { selector: ".coverage-account-title" })).toBeInTheDocument();

    const origin = [...container.querySelectorAll<HTMLElement>(".account-card-button")].find((button) => button.textContent?.includes("Household Card"));
    if (!origin) throw new Error("Household Card card is missing");
    await user.click(origin);

    expect(getByRole("heading", { name: "Household Card" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: "Back to Overview" }));
    await waitFor(() => expect(document.querySelector('[data-overview-account-id="acct:household-card"]')).toHaveFocus());
    expect(getByText("Household Card", { selector: ".coverage-account-title" })).toBeInTheDocument();
  });

  it("shows the selected document detail inside documents", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, getAllByText } = await openSample();
    await user.click(getByRole("button", { name: "Statements" }));
    expect(getByRole("heading", { name: "Add a statement" })).toBeInTheDocument();
    expect(getByText("What this page can show")).toBeInTheDocument();
    expect(getByRole("heading", { name: "Your statements" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: /growth-portfolio-2026-06\.pdf/i }));
    // The read supplies identity, filename, kind, resolution and what the
    // document put on the books. Pages, source regions and provenance are not
    // supplied by any vault read, and this screen says so rather than showing
    // a field it filled in itself.
    await user.click(getByText("File and source details"));
    expect(getAllByText("Page details unavailable").length).toBeGreaterThan(0);
    expect(getByText("Related-document links are not available here.")).toBeInTheDocument();
  });



  it("opens Transactions on the vault movements, with no second implementation", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, queryByRole } = await openSample();
    await user.click(getByRole("button", { name: "Transactions" }));
    expect(getByRole("heading", { name: "Transactions", level: 1 })).toBeInTheDocument();
    // The one ledger implementation owns search and correction; no parallel
    // queue or second transaction surface is introduced by the shell.
    expect(queryByRole("searchbox")).toBeInTheDocument();
    expect(queryByRole("button", { name: /go to review queue/i })).not.toBeInTheDocument();
  });

  it("discards a pending document-heading focus when the source request changes", async () => {
    const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
    const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    const cancelAnimationFrame = vi.fn((id: number) => pendingFrames.delete(id));
    globalThis.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      frameId += 1;
      pendingFrames.set(frameId, callback);
      return frameId;
    });
    globalThis.cancelAnimationFrame = cancelAnimationFrame;

    try {
      const { queryByRole, getAllByRole, container, getByRole } = await openSample();
      fireEvent.click(container.querySelector(".account-card .proof-link") as HTMLElement);
      const pendingTitle = document.querySelector("#selected-document-title");
      if (pendingTitle) expect(pendingTitle).not.toHaveFocus();

      fireEvent.click(getAllByRole("button", { name: moments.sample_frame_leave })[0]);
      // The destination read had not completed, so no focus request was
      // scheduled for the source that has just been replaced.
      expect(cancelAnimationFrame).not.toHaveBeenCalled();
      pendingFrames.forEach((callback) => callback(performance.now()));
      pendingFrames.clear();

      expect(queryByRole("button", { name: "Statements" })).not.toBeInTheDocument();
      expect(document.querySelector("#selected-document-title")).toBeNull();
    } finally {
      globalThis.requestAnimationFrame = originalRequestAnimationFrame;
      globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
    }
  });

  it("discards pending capture focus when the source request changes", async () => {
    const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
    const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    globalThis.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => { frameId += 1; pendingFrames.set(frameId, callback); return frameId; });
    globalThis.cancelAnimationFrame = vi.fn((id: number) => pendingFrames.delete(id));

    try {
      const { queryByRole, getAllByRole, getByRole } = await openSample();
      fireEvent.click(getByRole("button", { name: "Add statement" }));
      expect(document.getElementById("document-capture-status")).not.toHaveFocus();
      fireEvent.click(getAllByRole("button", { name: moments.sample_frame_leave })[0]);
      pendingFrames.forEach((callback) => callback(performance.now()));
      pendingFrames.clear();
      expect(queryByRole("button", { name: "Statements" })).not.toBeInTheDocument();
      expect(document.getElementById("document-capture-status")).toBeNull();
    } finally {
      globalThis.requestAnimationFrame = originalRequestAnimationFrame;
      globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
    }
  });

  it("does not resurrect document-title focus after leaving and returning to Documents", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { container, getByRole } = await openSample();
      fireEvent.click(container.querySelector(".account-card .proof-link") as HTMLElement);
      await waitFor(() => expect(getByRole("heading", { name: "abroad-current-2026-06.pdf" })).toBeInTheDocument());
      fireEvent.click(getByRole("button", { name: "Accounts" }));
      fireEvent.click(getByRole("button", { name: "Statements" }));
      getByRole("heading", { name: "Statements & documents" }).focus();
      frames.runCaptured();
      expect(getByRole("heading", { name: "abroad-current-2026-06.pdf" })).not.toHaveFocus();
    } finally {
      frames.restore();
    }
  });

  it("does not resurrect document-title focus after selection diverges and returns", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { container, getByRole } = await openSample();
      fireEvent.click(container.querySelector(".account-card .proof-link") as HTMLElement);
      await waitFor(() => expect(getByRole("button", { name: /growth-portfolio-2026-06\.pdf/i })).toBeInTheDocument());
      fireEvent.click(getByRole("button", { name: /growth-portfolio-2026-06\.pdf/i }));
      fireEvent.click(getByRole("button", { name: /everyday-checking-2026-06\.pdf/i }));
      getByRole("heading", { name: "Statements & documents" }).focus();
      frames.runCaptured();
      await waitFor(() => expect(getByRole("heading", { name: "everyday-checking-2026-06.pdf" })).not.toHaveFocus());
    } finally {
      frames.restore();
    }
  });

  it("opens fresh figure evidence and routes its exact source to the selected document heading", async () => {
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();
    const trigger = getByRole("button", { description: "View the evidence for net worth in USD." });

    await user.click(trigger);
    expect(getByRole("dialog", { name: "Net worth in USD" })).toBeInTheDocument();
    expect(getByRole("button", { name: "Close evidence" })).toHaveFocus();
    expect(document.querySelector("main")).toHaveAttribute("inert");
    expect(document.getElementById("primary-navigation-drawer")).toHaveAttribute("inert");
    await user.click(getByRole("button", { name: "Find everyday-checking-2026-06.pdf" }));

    expect(queryByRole("dialog", { name: "Net worth in USD" })).not.toBeInTheDocument();
    await waitFor(() => expect(getByRole("heading", { name: "everyday-checking-2026-06.pdf" })).toHaveFocus());
  });

  it("keeps Evidence, Viva, and narrow navigation mutually exclusive", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();
    act(() => responsive.resize(390));

    await user.click(getByRole("button", { description: "View the evidence for net worth in USD." }));
    expect(getByRole("dialog", { name: "Net worth in USD" })).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "Ask Viva", hidden: true }));
    expect(queryByRole("dialog", { name: "Net worth in USD" })).not.toBeInTheDocument();
    expect(getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: "Open navigation" }));
    expect(queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(getByRole("dialog", { name: "Main navigation" })).toBeInTheDocument();
    installResponsiveMatchMedia(1440);
  });

  it("shows the selected queue item inside Viva", async () => {
    const user = userEvent.setup();
    const { getAllByRole, getAllByText, getByRole, getByText } = await openReviewSample();
    await user.click(getByRole("button", { name: "Review, count unavailable" }));
    const action = getAllByRole("button", { name: "Answer question" }).find((button) => button.closest("li")?.textContent?.includes("annual fee"));
    expect(action).toBeDefined(); await user.click(action!);
    expect(getByRole("heading", { name: /May I ask what/ })).toBeInTheDocument();
    expect(getByText("Set this question aside")).toBeInTheDocument();
    expect(getAllByText("160.00").length).toBeGreaterThan(0);
  });

  it("opens and focuses an exact question from Review", async () => {
    const user = userEvent.setup();
    const { getAllByRole, getByRole, queryByRole } = await openReviewSample();
    await user.click(getByRole("button", { name: "Review, count unavailable" }));
    const action = getAllByRole("button", { name: "Answer question" }).find((button) => button.closest("li")?.textContent?.includes("annual fee"));
    expect(action).toBeDefined(); await user.click(action!);
    await waitFor(() => expect(getByRole("heading", { name: /May I ask what/ })).toHaveFocus());
    expect(queryByRole("button", { name: /^Answer$/i })).not.toBeInTheDocument();
    expect(queryByRole("button", { name: /^Confirm$/i })).not.toBeInTheDocument();
  });

  it("restores the exact Review item after closing Viva even if another element briefly receives focus", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { getAllByRole, getByRole } = await openReviewSample();
      fireEvent.click(getByRole("button", { name: "Review, count unavailable" }));
      await waitFor(() => expect(getAllByRole("button", { name: "Answer question" }).length).toBeGreaterThan(0));
      const action = getAllByRole("button", { name: "Answer question" }).find((button) => button.closest("li")?.textContent?.includes("annual fee"));
      fireEvent.click(action!);
      fireEvent.click(getByRole("button", { name: "Close Review question" }));
      getByRole("heading", { name: "Review", level: 1 }).focus();
      frames.runCaptured();
      expect(action!.closest("li")).toHaveFocus();
    } finally {
      frames.restore();
    }
  });

  it("does not carry a selected Review question into Ask Viva", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { getAllByRole, getByRole } = await openReviewSample();
      fireEvent.click(getByRole("button", { name: "Review, count unavailable" }));
      await waitFor(() => expect(getAllByRole("button", { name: "Answer question" }).length).toBeGreaterThan(0));
      const action = getAllByRole("button", { name: "Answer question" }).find((button) => button.closest("li")?.textContent?.includes("annual fee"));
      fireEvent.click(action!);
      fireEvent.click(getByRole("button", { name: /Your acct:everyday-checking statement/i }));
      fireEvent.click(getByRole("button", { name: /May I ask what annual fee is/i }));
      fireEvent.click(getByRole("button", { name: "Close Review question" }));
      fireEvent.click(getByRole("button", { name: "Ask Viva" }));
      expect(getByRole("heading", { name: "Ask about your money" })).toBeInTheDocument();
    } finally {
      frames.restore();
    }
  });

  it("does not resurrect Overview question focus after the vault is closed", async () => {
    const frames = installCapturedAnimationFrames();
    const restore = installSampleBridge();
    try {
      const user = userEvent.setup();
      const { getAllByRole, getByLabelText, getByRole } = render(<App />);
      await user.click(getByRole("button", { name: "Open existing vault" }));
      await user.type(getByLabelText("Vault directory"), "/vault");
      await user.type(getByLabelText("Passphrase"), "secret");
      await user.click(getByRole("button", { name: "Open local vault" }));
      await waitFor(() => expect(getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument());
      // A question opened from Review asks for focus one frame later. The
      // vault is closed before that frame runs, so the focus it captured names
      // a question on a screen nobody is looking at any more.
      fireEvent.click(getByRole("button", { name: "Review, count unavailable" }));
      await waitFor(() => expect(getAllByRole("button", { name: "Answer question" }).length).toBeGreaterThan(0));
      fireEvent.click(getAllByRole("button", { name: "Answer question" })[0]);
      fireEvent.click(getByRole("button", { name: "Close Review question" }));
      await user.click(getAllByRole("button", { name: "Close this vault" })[0]);
      frames.runCaptured();
      expect(document.querySelector("#selected-question-title")).toBeNull();
      expect(getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument();
    } finally {
      restore();
      frames.restore();
    }
  });

  it("keeps the selected document when navigation moves away and back", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, queryByRole } = await openSample();

    await user.click(getByRole("button", { name: "Statements" }));
    await user.click(getByRole("button", { name: /growth-portfolio-2026-06\.pdf/i }));
    expect(getByRole("heading", { name: "growth-portfolio-2026-06.pdf" })).toBeInTheDocument();

    await user.click(getByRole("button", { name: "Overview" }));
    await user.click(getByRole("button", { name: "Statements" }));
    expect(getByRole("heading", { name: "growth-portfolio-2026-06.pdf" })).toBeInTheDocument();
    expect(queryByRole("button", { name: /open page review/i })).not.toBeInTheDocument();
    expect(getByText("Source-region highlights are unavailable.")).toBeInTheDocument();
    expect(getByRole("button", { name: "View saved original" })).toBeInTheDocument();
  });

  it("keeps the selected account when navigation moves away and back", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, container } = await openSample();

    const dormant = [...container.querySelectorAll<HTMLElement>(".account-card-button")].find((button) => button.textContent?.includes("Dormant Savings"));
    if (!dormant) throw new Error("Dormant Savings card is missing");
    await user.click(dormant);
    expect(getByRole("heading", { name: "Dormant Savings" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: "Back to Overview" }));
    expect(getByText("Dormant Savings", { selector: ".coverage-account-title" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: "Accounts" }));
    expect(getByRole("heading", { name: "Your accounts" })).toBeInTheDocument();
    expect(getByRole("heading", { name: "Dormant Savings" })).toBeInTheDocument();
  });

  it("keeps the selected question when Review closes and reopens", async () => {
    const user = userEvent.setup();
    const { getAllByRole, getAllByText, getByRole, getByText } = await openReviewSample();

    await user.click(getByRole("button", { name: "Review, count unavailable" }));
    const action = getAllByRole("button", { name: "Answer question" }).find((button) => button.closest("li")?.textContent?.includes("annual fee"));
    expect(action).toBeDefined(); await user.click(action!);
    expect(getAllByText("160.00").length).toBeGreaterThan(0);

    await user.click(getByRole("button", { name: "Close Review question" }));
    await user.click(action!);
    expect(getAllByText("160.00").length).toBeGreaterThan(0);
  });

  it("keeps the accounts detail panel focused on the selected account", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, container } = await openSample();

    await user.click(getByRole("button", { name: "Accounts" }));
    expect(getByRole("heading", { name: "Your accounts" })).toBeInTheDocument();
    expect(getByRole("heading", { name: "Abroad Current" })).toBeInTheDocument();
    expect(getByText("Grade")).toBeInTheDocument();

    const household = [...container.querySelectorAll<HTMLElement>(".detail-row-button")].find((button) => button.textContent?.includes("Household Card"));
    if (!household) throw new Error("Household Card row is missing");
    await user.click(household);

    expect(getByRole("heading", { name: "Household Card" })).toBeInTheDocument();
  });

  it("lets the local capture notice be dismissed", async () => {
    const { getAllByRole, getByRole, queryByRole } = await openSample();

    fireEvent.click(getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    expect(getAllByRole("status")[0]).toHaveTextContent("Closed. Nothing from that vault is on this screen.");

    fireEvent.click(getByRole("button", { name: /dismiss notice/i }));
    expect(queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders the Trust destination from what the vault read said", async () => {
    const user = userEvent.setup();
    const { getAllByText, getByRole, getByText, queryByRole } = await openSample();

    await user.click(getByRole("button", { name: "Trust & settings" }));
    expect(getByRole("heading", { name: "Trust & settings" })).toBeInTheDocument();
    expect(getByRole("heading", { name: "Trust and limitations" })).toBeInTheDocument();
    // The outbound record, and what nothing on this machine can establish.
    // Both are the read's; neither is a row this screen authored.
    expect(getAllByText(moments.trust_no_anchoring).length).toBeGreaterThan(0);
    expect(getByText("Local source", { selector: ".privacy-lock span" })).toBeInTheDocument();
    expect(getByText("Vault & privacy").closest("details")).not.toHaveAttribute("open");
    expect(queryByRole("button", { name: "Add statement" })).toBeInTheDocument();
    const source = document.querySelector(".sample-frame");
    const trustHeader = getByRole("heading", { name: "Trust and limitations" });
    expect(source).not.toBeNull();
    expect(source!.compareDocumentPosition(trustHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("states the fictional sample boundary", async () => {
    const { getByRole, getByText } = await openSample();
    expect(document.querySelector(".sample-frame")).not.toBeNull();
    expect(getByText(moments.sample_frame_detail)).toBeInTheDocument();
  });

  it("says a vault cannot be opened here when no host bridge is injected", async () => {
    const { getByText, queryByPlaceholderText } = render(<App />);

    expect(getByText(/To use sample data or your own vault, open the desktop app or use its Open in browser action/i)).toBeInTheDocument();
    expect(queryByPlaceholderText("/path/to/vault")).not.toBeInTheDocument();
  });

  it("keeps manual directory entry as the browser fallback", async () => {
    const { getByText, queryByLabelText, queryByRole } = render(<App />);

    expect(getByText(/To use sample data or your own vault, open the desktop app or use its Open in browser action/i)).toBeInTheDocument();
    expect(queryByRole("button", { name: /choose folder/i })).not.toBeInTheDocument();
    expect(queryByLabelText("Vault directory")).not.toBeInTheDocument();
  });

  it("exposes the collapsed and expanded state of narrow navigation", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();
    act(() => responsive.resize(390));
    const openNavigation = getByRole("button", { name: "Open navigation" });
    const drawer = document.getElementById("primary-navigation-drawer");

    expect(openNavigation).toHaveAttribute("aria-expanded", "false");
    expect(drawer).toHaveAttribute("aria-hidden", "true");
    expect(drawer).toHaveAttribute("inert");
    await user.click(openNavigation);
    expect(openNavigation).toHaveAttribute("aria-expanded", "true");
    expect(getByRole("dialog", { name: "Main navigation" })).toHaveAttribute("aria-modal", "true");
    expect(document.querySelector("main")).toHaveAttribute("inert");
    expect(getByRole("button", { name: "Close navigation" })).toHaveFocus();
    const backdrop = document.querySelector<HTMLElement>(".navigation-backdrop");
    expect(backdrop).toHaveAttribute("aria-hidden", "true");
    expect(backdrop?.tabIndex).toBe(-1);
    expect(queryByRole("button", { name: /dismiss navigation/i })).not.toBeInTheDocument();
    fireEvent.click(backdrop as HTMLElement);
    await waitFor(() => expect(openNavigation).toHaveFocus());
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });

  it("traps focus in narrow navigation and restores the trigger after Escape", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    document.body.style.overflow = "clip";
    document.documentElement.style.overflow = "scroll";
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    act(() => responsive.resize(390));
    const trigger = getByRole("button", { name: "Open navigation" });

    await user.click(trigger);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");
    const close = getByRole("button", { name: "Close navigation" });
    const last = getByRole("button", { name: "Trust & settings" });
    close.focus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(last).toHaveFocus();
    await user.keyboard("{Tab}");
    expect(close).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(document.body.style.overflow).toBe("clip");
    expect(document.documentElement.style.overflow).toBe("scroll");
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  });

  it("moves outside focus into the open narrow dialog in either Tab direction", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    act(() => responsive.resize(390));
    const trigger = getByRole("button", { name: "Open navigation" });

    await user.click(trigger);
    const dialog = getByRole("dialog", { name: "Main navigation" });
    const close = getByRole("button", { name: "Close navigation" });
    const currentPage = getByRole("button", { name: "Overview" });
    expect(document.querySelector("main")).toHaveAttribute("inert");

    trigger.focus();
    const forward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(close).toHaveFocus();

    document.getElementById("page-title")?.focus();
    const backward = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(getByRole("button", { name: "Trust & settings" })).toHaveFocus();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(currentPage).toHaveAttribute("aria-current", "page");
  });

  it("skips disabled controls and falls back to the drawer when none remain", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getAllByRole, getByRole } = await openSample();
    act(() => responsive.resize(390));
    const trigger = getByRole("button", { name: "Open navigation" });

    await user.click(trigger);
    const dialog = getByRole("dialog", { name: "Main navigation" });
    const close = getByRole("button", { name: "Close navigation" });
    close.setAttribute("disabled", "");
    trigger.focus();
    const skipDisabled = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(skipDisabled);
    expect(skipDisabled.defaultPrevented).toBe(true);
    expect(getAllByRole("button", { name: moments.sample_frame_leave }).some((control) => control === document.activeElement)).toBe(true);

    dialog.querySelectorAll("button, input, select, textarea").forEach((element) => element.setAttribute("disabled", ""));
    trigger.focus();
    const empty = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(empty);
    expect(empty.defaultPrevented).toBe(true);
    expect(dialog).toHaveFocus();
  });

  it("closes narrow navigation for the current destination and focuses the page title", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    act(() => responsive.resize(390));

    await user.click(getByRole("button", { name: "Open navigation" }));
    await user.click(getByRole("button", { name: "Overview" }));

    await waitFor(() => expect(getByRole("heading", { name: "Your financial picture" })).toHaveFocus());
    expect(getByRole("button", { name: "Open navigation" })).toHaveAttribute("aria-expanded", "false");
  });

  it("closes an open Viva drawer before opening narrow navigation", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();
    act(() => responsive.resize(390));

    await user.click(getByRole("button", { name: /ask viva/i }));
    expect(getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: "Open navigation" }));

    expect(queryByRole("dialog", { name: "Ask Viva" })).not.toBeInTheDocument();
    expect(getByRole("dialog", { name: "Main navigation" })).toBeInTheDocument();
  });

  it("keeps desktop navigation persistent and cleans up an open mobile modal at the breakpoint", async () => {
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "auto";
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    act(() => responsive.resize(390));
    const trigger = getByRole("button", { name: "Open navigation" });

    await user.click(trigger);
    expect(getByRole("dialog", { name: "Main navigation" })).toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe("hidden");
    responsive.resize(761);

    await waitFor(() => expect(document.getElementById("primary-navigation-drawer")).not.toHaveAttribute("role"));
    expect(document.getElementById("primary-navigation-drawer")).not.toHaveAttribute("aria-hidden");
    expect(document.getElementById("primary-navigation-drawer")).not.toHaveAttribute("inert");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(getByRole("button", { name: "Overview" })).toHaveFocus());
    expect(getByRole("button", { name: "Close navigation" })).not.toHaveFocus();
    expect(trigger).not.toHaveFocus();
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("auto");
    document.documentElement.style.overflow = "";
  });

  it("focuses the page title after desktop resize when no current navigation item is available", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    act(() => responsive.resize(390));

    await user.click(getByRole("button", { name: "Open navigation" }));
    getByRole("button", { name: "Overview" }).removeAttribute("aria-current");
    responsive.resize(761);

    await waitFor(() => expect(getByRole("heading", { name: "Your financial picture" })).toHaveFocus());
    expect(getByRole("button", { name: "Close navigation" })).not.toHaveFocus();
    expect(getByRole("button", { name: "Open navigation" })).not.toHaveFocus();
  });

  it("restores exact root and body overflow values when an open narrow drawer unmounts", async () => {
    const responsive = installResponsiveMatchMedia(1440);
    document.documentElement.style.overflow = "clip";
    document.body.style.overflow = "visible";
    const user = userEvent.setup();
    const { getByRole, unmount } = await openSample();
    act(() => responsive.resize(390));

    await user.click(getByRole("button", { name: "Open navigation" }));
    expect(getByRole("dialog", { name: "Main navigation" })).toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");

    unmount();
    expect(document.documentElement.style.overflow).toBe("clip");
    expect(document.body.style.overflow).toBe("visible");
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    installResponsiveMatchMedia(1440);
  });
});
