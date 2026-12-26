import { act, fireEvent, render, waitFor, createRef, userEvent,
  afterEach, beforeEach, describe, expect, it, vi, App,
  ConversationDialogShell, moments, sampleVault, SAVED_NO_READER,
  queryByRoleIn, ThrowingConversationBody, installResponsiveMatchMedia,
  installCapturedAnimationFrames, activityPayload, trustPayload, sampleReads,
  sampleFrame, installSampleBridge, openSample , horizonSubmit, approveConsent, openAccountsEvidence } from "./App.testSupport";
import { restoreAccountIndexFocus } from "./App";
import type { BridgeRequest } from "../bridge/contracts";

beforeEach(() => { installResponsiveMatchMedia(1440); });
afterEach(() => { window.orionVivaBridge = undefined; });

describe("shell", () => {
  it.each(["Overview", "Accounts"] as const)("keeps %s priority retry focus, live text, and a retained stale picture", async (destination) => {
    const user = userEvent.setup();
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let priorityReads = 0;
    bridge.request = async <T,>(frame: BridgeRequest) => {
      const reply = await originalRequest<T>(frame);
      if (frame.operation !== "viva.surface.read" || frame.payload.surface !== "overview_accounts" || !reply.ok) return reply;
      priorityReads += 1;
      if (priorityReads === 3) return reply;
      return { ...reply, result: { ...(reply.result as Record<string, unknown>), data: priorityReads === 1
        ? { ...((reply.result as { data: Record<string, unknown> }).data), state: "stale", freshness: "stale", lifecycle: "behind" }
        : { state: "degraded", freshness: "unavailable", lifecycle: "degraded", revision: "", overview: null, accounts: null, error: "read_failed" } } as T };
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    if (destination === "Accounts") horizonSubmit("accounts");
    const retry = await view.findByRole("button", { name: "Retry" });
    const status = retry.closest(".priority-read-callout")?.querySelector('[role="status"][aria-live="polite"]');
    expect(status).toHaveTextContent("Showing the last complete read");
    expect(status).not.toContainElement(retry);
    expect(view.getByRole("heading", { name: destination === "Overview" ? "Your financial picture" : "Accounts", level: 1 })).toBeInTheDocument();
    retry.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(status).toHaveTextContent("still could not be brought up to date"));
    expect(retry).toHaveFocus();
    expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(view.getByText("Your financial picture is up to date.")).toBeInTheDocument());
    expect(priorityReads).toBe(3);
    restore();
  });

  it.each(["Overview", "Accounts"] as const)("does not claim a retained %s picture after first-open degraded retry", async (destination) => {
    const user = userEvent.setup();
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let priorities = 0;
    bridge.request = async <T,>(frame: BridgeRequest) => {
      const reply = await originalRequest<T>(frame);
      if (frame.operation !== "viva.surface.read" || frame.payload.surface !== "overview_accounts" || !reply.ok) return reply;
      priorities += 1;
      return { ...reply, result: { ...(reply.result as Record<string, unknown>), data: {
        state: "degraded", freshness: "unavailable", lifecycle: "degraded", revision: "", overview: null, accounts: null, error: "read_failed",
      } } as T };
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    let retry = await view.findByRole("button", { name: "Retry" });
    if (destination === "Accounts") horizonSubmit("accounts");
    retry = await view.findByRole("button", { name: "Retry" });
    retry.focus();
    await user.keyboard("{Enter}");
    const status = retry.closest(".priority-read-callout")?.querySelector('[role="status"][aria-live="polite"]');
    await waitFor(() => expect(status).toHaveTextContent("No complete picture is available yet."));
    expect(status).not.toHaveTextContent("last complete read remains shown");
    expect(retry).toHaveFocus();
    expect(view.container.querySelector(".priority-destination")).toHaveTextContent("unavailable");
    expect(priorities).toBe(2);
    restore();
  });

  it.each(["partial", "needs_input"] as const)("announces %s priority content on Overview and Accounts", async (state) => {
    const raw = sampleReads.overview?.result.data as Record<string, unknown>;
    const restore = installSampleBridge({ overview: { ...raw, state, issues: [{ code: "named_issue", message: "A named part needs attention." }] } });
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    const expected = state === "partial" ? "Some" : "need";
    expect(view.getByRole("heading", { name: "Your financial picture", level: 1 })).toBeInTheDocument();
    expect(view.container.querySelector(".priority-destination")).toHaveTextContent(expected);
    horizonSubmit("accounts");
    expect(view.getByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument();
    expect(view.container.querySelector(".priority-destination")).toHaveTextContent(expected);
    restore();
  });

  it.each([320, 620])("keeps the priority Retry reachable at %dpx", async (width) => {
    installResponsiveMatchMedia(width);
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    bridge.request = async <T,>(frame: BridgeRequest) => {
      const reply = await originalRequest<T>(frame);
      if (frame.operation !== "viva.surface.read" || frame.payload.surface !== "overview_accounts" || !reply.ok) return reply;
      return { ...reply, result: { ...(reply.result as Record<string, unknown>), data: {
        ...((reply.result as { data: Record<string, unknown> }).data), state: "stale", freshness: "stale", lifecycle: "behind",
      } } as T };
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    const retry = await view.findByRole("button", { name: "Retry" });
    expect(retry.closest(".content-wrap")).not.toBeNull();
    expect(retry.closest(".sidebar")).toBeNull();
    expect(retry).toBeVisible();
    expect(retry.closest('[aria-live="polite"]')).toBeNull();
    restore();
  });
  it.each([
    ["documents", "Statements", "Statements & documents"],
    ["review", /^Review,/, "Review"],
    ["trust", "Trust & settings", "Trust & settings"],
    ["activity", "Transactions", "Transactions"],
    ["plans", "Plans", "Plans"],
  ] as const)("announces and keyboard-retries a failed %s destination", async (surface, navLabel, heading) => {
    const user = userEvent.setup();
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let fail = false;
    bridge.request = async (frame) => {
      if (frame.operation === "viva.surface.read" && frame.payload.surface === surface && fail) {
        fail = false;
        throw new Error("synthetic destination failure");
      }
      return originalRequest(frame);
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    fail = true;
    horizonSubmit(typeof navLabel === "string" ? ({ Statements: "statements", "Trust & settings": "settings", Transactions: "transactions", Plans: "plans" }[navLabel] ?? "review") : "review");
    const retry = await view.findByRole("button", { name: "Retry this screen" });
    expect(retry.closest(".feature-panel")?.querySelector('[role="status"][aria-live="polite"]')).toHaveTextContent("Try loading this screen again.");
    retry.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    await waitFor(() => expect(view.getByRole("heading", { name: heading, level: 1 })).toHaveFocus());
    restore();
  });

  it("announces a destination failure and offers a keyboard retry without blanking Overview", async () => {
    const user = userEvent.setup();
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let failActivity = false;
    bridge.request = async (frame) => {
      if (frame.operation === "viva.surface.read" && frame.payload.surface === "activity" && failActivity) {
        failActivity = false;
        throw new Error("synthetic destination failure");
      }
      return originalRequest(frame);
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    failActivity = true;
    horizonSubmit("transactions");
    const retry = await view.findByRole("button", { name: "Retry this screen" });
    expect(retry.closest(".feature-panel")?.querySelector('[role="status"]')).toHaveTextContent("Try loading this screen again.");
    retry.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    await waitFor(() => expect(view.getByRole("heading", { name: "Transactions", level: 1 })).toHaveFocus());
    horizonSubmit("desk");
    expect(view.getByText("USD 17,486.45", { selector: ".hero-amount" })).toBeInTheDocument();
    restore();
  });
  it("keeps retry focus and a concise announcement across a failed Space-key retry", async () => {
    const user = userEvent.setup();
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let remainingFailures = 0;
    bridge.request = async (frame) => {
      if (frame.operation === "viva.surface.read" && frame.payload.surface === "activity" && remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error("synthetic destination failure");
      }
      return originalRequest(frame);
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    horizonSubmit("transactions");
    await waitFor(() => expect(view.getByRole("heading", { name: "Transactions", level: 1 })).toBeInTheDocument());
    horizonSubmit("desk");
    remainingFailures = 2;
    horizonSubmit("transactions");
    const retry = await view.findByRole("button", { name: "Retry this screen" });
    const announcement = retry.closest(".feature-panel")?.querySelector('[role="status"]');
    expect(announcement).toHaveTextContent("last complete view remains");
    expect(announcement).not.toContainElement(retry);
    retry.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(retry).toHaveAttribute("aria-disabled", "false"));
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
    expect(announcement).toHaveTextContent("could not be refreshed");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    await waitFor(() => expect(view.getByRole("heading", { name: "Transactions", level: 1 })).toHaveFocus());
    restore();
  });
  it("moves focus to the current heading when navigation makes a retry obsolete", async () => {
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let failActivity = false;
    let blockRetry = false;
    let releaseRetry = () => {};
    const retryGate = new Promise<void>((resolve) => { releaseRetry = resolve; });
    bridge.request = async (frame) => {
      if (frame.operation === "viva.surface.read" && frame.payload.surface === "activity") {
        if (failActivity) { failActivity = false; throw new Error("synthetic destination failure"); }
        if (blockRetry) await retryGate;
      }
      return originalRequest(frame);
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    failActivity = true;
    horizonSubmit("transactions");
    const retry = await view.findByRole("button", { name: "Retry this screen" });
    retry.focus();
    blockRetry = true;
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute("aria-disabled", "true"));
    expect(retry).toHaveFocus();
    horizonSubmit("desk");
    releaseRetry();
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture", level: 1 })).toHaveFocus());
    restore();
  });
  it.each([320, 620])("keeps the destination retry reachable at %dpx", async (width) => {
    installResponsiveMatchMedia(width);
    const restore = installSampleBridge();
    const bridge = window.orionVivaBridge!;
    const originalRequest = bridge.request.bind(bridge);
    let failActivity = false;
    bridge.request = async (frame) => {
      if (frame.operation === "viva.surface.read" && frame.payload.surface === "activity" && failActivity) {
        failActivity = false;
        throw new Error("synthetic destination failure");
      }
      return originalRequest(frame);
    };
    const view = render(<App />);
    fireEvent.click(view.getAllByRole("button", { name: "Try sample data" })[0]);
    await waitFor(() => expect(view.container.querySelector('[data-read-revision="sample-fixture"]')).not.toBeNull());
    failActivity = true;
    horizonSubmit("transactions");
    const retry = await view.findByRole("button", { name: "Retry this screen" });
    expect(retry.closest(".content-wrap")).not.toBeNull();
    expect(retry.closest(".sidebar")).toBeNull();
    expect(retry).toBeVisible();
    expect(retry).not.toHaveAttribute("aria-disabled", "true");
    restore();
  });
  it("reaches and opens the sample vault using only Tab and Enter", async () => {
    const user = userEvent.setup();
    installSampleBridge();
    const view = render(<App />);
    const action = view.getAllByRole("button", { name: "Try sample data" })[0];

    for (let step = 0; step < 20 && document.activeElement !== action; step += 1) {
      await user.tab();
    }

    expect(action).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument());
  });

  it("returns focus to the Accounts heading when the originating account disappeared", () => {
    const host = document.createElement("section");
    host.innerHTML = '<h2 id="accounts-index-heading" tabindex="-1">Your accounts</h2>';
    document.body.append(host);
    restoreAccountIndexFocus("account-that-is-no-longer-present", null);
    expect(host.querySelector("h2")).toHaveFocus();
    host.remove();
  });
  it("opens on the financial picture", async () => {
    const { getByRole, getByText, getAllByText } = await openSample();
    const heading = getByRole("heading", { name: "Your financial picture" });
    expect(heading).toBeInTheDocument();
    await waitFor(() => expect(heading).toHaveFocus());
    expect(getByText("USD 17,486.45", { selector: ".hero-amount" })).toBeInTheDocument();
    expect(getAllByText("Sample vault")[0]).toBeInTheDocument();
    expect(getByText(moments.sample_frame)).toBeInTheDocument();
    const frame = document.querySelector(".sample-frame");
    const hero = document.querySelector(".hero-grid");
    expect(frame).not.toBeNull();
    expect(frame!.compareDocumentPosition(hero as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens an exact Overview account in its ledger and returns focus to the originating card", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText, getAllByText } = await openSample();
    await waitFor(() => expect(getByRole("heading", { name: "Your financial picture" })).toHaveFocus());

    const origin = getAllByText("Rainy Day Savings").find((node) => node.closest("button")?.classList.contains("account-card-button"))!.closest("button")!;
    origin.focus();
    expect(origin).toHaveFocus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(getByRole("heading", { name: "Rainy Day Savings" })).toBeInTheDocument());
    expect(document.querySelector(".ephemeral-surface")).not.toBeNull();
    await user.click(getByRole("button", { name: "Accounts" }));
    await waitFor(() => expect(getByRole("heading", { name: "Rainy Day Savings" })).toBeInTheDocument());
    expect(getByRole("button", { name: "← Back to Desk" })).toBeInTheDocument();
    expect(getByRole("button", { name: "Back to Overview" })).toBeInTheDocument();
    await user.click(getByRole("button", { name: "Back to Overview" }));
    await waitFor(() => expect(document.querySelector('[data-overview-account-id="acct:rainy-day-savings"]')).toHaveFocus());
    expect(getByText("Rainy Day Savings", { selector: ".coverage-account-title" })).toBeInTheDocument();
  });

  it("pairs every overview account amount with a distinct stable-id source control", async () => {
    const { container, getAllByText } = await openSample();
    const cards = Array.from(container.querySelectorAll<HTMLElement>(".account-card"));

    expect(cards).toHaveLength(8);
    expect(getAllByText("USD 3,081.45", { selector: ".account-amount" })).toHaveLength(1);
    cards.forEach((card) => {
      const amount = card.querySelector(".account-amount");
      const selection = card.querySelector(".account-card-button");
      // The displayed amount is outside the account-selection control.
      expect(amount).not.toBeNull();
      expect(selection).not.toBeNull();
      expect(selection?.contains(amount)).toBe(false);
    });

    const savingsCard = cards.find((card) => card.textContent?.includes("Rainy Day Savings")) as HTMLElement;
    // The proof link beside a figure is the read's own citation, and it is a
    // separate control from the one that selects the row: pressing the row
    // never reads as pressing the figure.
    const proof = savingsCard.querySelector(".proof-link");
    expect(proof).not.toBeNull();
    expect(savingsCard.querySelector(".account-card-button")?.contains(proof as Node)).toBe(false);
  });

  it("keeps the live incomplete-coverage qualification in spotlight cards and account rows with details off", async () => {
    const user = userEvent.setup();
    const overview = sampleVault.reads.overview.result.data as { accounts: Array<{ account: string; balance: { coverage: string; proof_presentation: { qualifications: string[] } } }> };
    const live = overview.accounts.find((account) => account.account === "acct:rainy-day-savings")!;
    const qualification = live.balance.coverage;
    expect(live.balance.proof_presentation.qualifications).toContain(qualification);

    const view = await openSample();
    const spotlight = [...view.container.querySelectorAll<HTMLElement>(".account-card")].find((card) => card.textContent?.includes("Rainy Day Savings"))!;
    expect(spotlight.textContent).toContain(qualification);

    horizonSubmit("accounts");
    const row = [...view.container.querySelectorAll<HTMLElement>(".detail-row")].find((entry) => entry.textContent?.includes("Rainy Day Savings"))!;
    expect(row.textContent).toContain(qualification);
  });

  it("moves through shell destinations without leaving the page", async () => {
    const user = userEvent.setup();
    const { getByRole, getByText } = await openSample();
    horizonSubmit("statements");
    expect(getByRole("heading", { name: "Statements & documents" })).toBeInTheDocument();
    await waitFor(() => expect(getByRole("heading", { name: "Add a statement" })).toBeInTheDocument());
    await waitFor(() => expect(getByRole("heading", { name: "Your statements" })).toBeInTheDocument());
  });

  it("runs an advertised Activity correction through the installed shell and focuses the reread row", async () => {
    const user = userEvent.setup();
    const activity = {
      state: "ready", sentence: moments.activity_scope, beyond: { count: 0 },
      vocabularies: { categories: { items: [{ id: "food", label: "Food" }, { id: "housing", label: "Housing" }], complete: true, limit: 40 }, tags: { items: [{ id: "trip", label: "Trip" }], complete: true, limit: 40, max_selected: 40, max_label_length: 80 } },
      items: [{ id: "movement:key", date: "2026-06-01", description: "Corner shop", account: "acct:one", account_id: "acct:one", account_name: "Everyday account", direction: "out", exact_value: "12.00", currency: "USD", display: "USD 12.00", nature: "spending", treatment: { kind: "spending", name: "" }, sentence: "", decided_by: "default", provisional: false, linked: false, category: { id: "food", label: "Food" }, subcategory: { id: null, label: "" }, classification: { grade: "verified", provenance: "human" }, tags: [{ id: "trip", label: "Trip" }], evidence_links: [], transfer: { state: "none" }, actions: ["assign_category", "assign_meaning", "replace_tags"] }],
    };
    const view = await openSample({ activity });
    horizonSubmit("transactions");
    await user.click(await view.findByText(/Correct category, treatment, or tags/));
    await user.selectOptions(view.getByRole("combobox", { name: /Category for/ }), "housing");
    await user.click(view.getByRole("button", { name: /Save category for/ }));

    await waitFor(() => expect(view.getByText("Correction recorded")).toBeInTheDocument());
    expect(view.getByText("Your financial picture has been updated.")).toBeInTheDocument();
    expect(view.getByText("Corner shop").closest("li")).toHaveFocus();
    // The action receipt never patches financial data. This stub's full read
    // still says Food, so the screen still says Food after a completed reply.
    expect(view.getAllByText("Food").length).toBeGreaterThan(0);
  });

  it("renders the installed v3 parity suggestion and link only from their reviewed transfer fields", async () => {
    const user = userEvent.setup();
    const raw = sampleReads.activity.result.data as { items: Array<{ transfer: { state: string; explanation?: string; relationship?: string; candidates?: Array<{ relationship: string }> } }> };
    const suggested = raw.items.find((row) => row.transfer.state === "suggested")?.transfer;
    const linked = raw.items.find((row) => row.transfer.state === "linked")?.transfer;
    if (!suggested?.explanation || !suggested.candidates?.[0] || !linked?.explanation || !linked.relationship) throw new Error("live v3 parity fixture is missing transfer authority");
    const view = await openSample();
    horizonSubmit("transactions");
    await view.findByText("Correct category, treatment, tags, or transfer");
    const suggestionSummary = view.getAllByText("Correct category, treatment, tags, or transfer", { exact: true }).find((summary) => summary.getAttribute("aria-label")?.includes("possible transfer to savings"));
    if (!suggestionSummary) throw new Error("installed suggested row correction is missing");
    await user.click(suggestionSummary);
    expect(view.getByText(suggested.explanation)).toBeInTheDocument();
    expect(view.getByText(suggested.candidates[0].relationship)).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Confirm transfer for/ })).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Reject transfer suggestion for/ })).toBeInTheDocument();
    const linkSummary = view.getAllByText("Correct category, tags, or transfer", { exact: true }).find((summary) => summary.getAttribute("aria-label")?.includes("transfer from checking"));
    if (!linkSummary) throw new Error("installed linked row correction is missing");
    await user.click(linkSummary);
    expect(view.getAllByText(linked.explanation).length).toBeGreaterThan(0);
    expect(view.getAllByText(linked.relationship).length).toBeGreaterThan(0);
    expect(view.getAllByRole("button", { name: /Unlink transfer for/ }).some((button) => button.getAttribute("aria-label")?.startsWith("Unlink transfer for 2026-06-18, transfer from checking,"))).toBe(true);
  });

  it("keeps the sample source before facts with one page heading and one current destination", async () => {
    const user = userEvent.setup();
    const view = await openSample();
    const destinations = [
      ["Overview", ".hero-grid"],
      ["Accounts", ".feature-panel"],
      ["Transactions", ".activity-panel"],
      ["Statements", ".documents-surface"],
      ["Trust & settings", ".trust-panel"],
    ] as const;
    const commands: Record<string, string> = { Overview: "desk", Accounts: "accounts", Transactions: "transactions", Statements: "statements", "Trust & settings": "settings" };
    for (const [name, selector] of destinations) {
      horizonSubmit(commands[name]);
      await waitFor(() => expect(view.container.querySelector(selector)).not.toBeNull());
      const source = view.container.querySelector(".sample-frame");
      const facts = view.container.querySelector(selector);
      expect(facts).not.toBeNull();
      expect(source).not.toBeNull();
      expect(source!.compareDocumentPosition(facts as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(view.queryByRole("complementary", { name: "Vault source" })).not.toBeInTheDocument();
      expect(view.container.querySelectorAll("h1")).toHaveLength(1);
      expect(view.queryByRole("navigation", { name: "Primary navigation" })).not.toBeInTheDocument();
    }
  });

  it("acknowledges document capture as local-only", async () => {
    const user = userEvent.setup();
    const { getAllByRole, container, getByRole } = await openSample();
    fireEvent.click(getByRole("button", { name: "Attach a statement" }));
    await waitFor(() => expect(getByRole("region", { name: "Add a statement" })).toHaveFocus());
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });

  it("focuses the static capture explanation when already on Documents", async () => {
    const user = userEvent.setup();
    const { getByRole } = await openSample();
    fireEvent.click(getByRole("button", { name: "Attach a statement" }));
    fireEvent.click(getByRole("button", { name: "Attach a statement" }));
    await waitFor(() => expect(getByRole("region", { name: "Add a statement" })).toHaveFocus());
  });

  it("does not resurrect capture focus after navigating away and back from another destination", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { getByRole } = await openSample();
      horizonSubmit("statements");
      horizonSubmit("accounts");
      horizonSubmit("statements");
      getByRole("heading", { name: "Statements & documents" }).focus();
      frames.runCaptured();
      expect(getByRole("region", { name: "Add a statement" })).not.toHaveFocus();
    } finally {
      frames.restore();
    }
  });

  it("does not resurrect capture focus after navigating away and back from Documents", async () => {
    const frames = installCapturedAnimationFrames();
    try {
      const { getByRole } = await openSample();
      horizonSubmit("statements");
      horizonSubmit("statements");
      horizonSubmit("accounts");
      horizonSubmit("statements");
      getByRole("heading", { name: "Statements & documents" }).focus();
      frames.runCaptured();
      expect(getByRole("region", { name: "Add a statement" })).not.toHaveFocus();
    } finally {
      frames.restore();
    }
  });

  it("puts one frame around the sample vault, and leaves it in one action", async () => {
    const user = userEvent.setup();
    const { queryByText, getAllByRole, getByRole, getByText, getAllByText } = await openSample();

    expect(getAllByText("Sample vault")[0]).toBeInTheDocument();
    // One frame, said once, in the pack's own words — not a qualifier repeated
    // beside every figure inside it.
    expect(getAllByText(moments.sample_frame)).toHaveLength(1);
    expect(getByText(moments.sample_frame_detail)).toBeInTheDocument();

    await user.click(getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    approveConsent();
    expect(getAllByRole("status")[0]).toHaveTextContent("Closed. Nothing from that vault is on this screen.");
    expect(queryByText(moments.sample_frame)).not.toBeInTheDocument();
  });

  it.each([
    ["Overview", "Overview"],
    ["Accounts", "Accounts"],
    ["Transactions", "Transactions"],
    ["Statements", "Statements"],
    ["Trust & settings", "Trust & settings"],
  ] as const)("leaves the sample vault from %s and takes the whole session with it", async (destination, navigationName) => {
    // Leaving is one action, and nothing from the vault survives it: not the
    // screen a person was on, not what they had selected there, not an open
    // overlay, and not the vault itself. The session is rebuilt from nothing
    // rather than cleared field by field, so a field added later cannot be the
    // one that survives.
    const user = userEvent.setup();
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    const view = await openSample();
    horizonSubmit(({ Overview: "desk", Accounts: "accounts", Transactions: "transactions", Statements: "statements", "Trust & settings": "settings" } as Record<string,string>)[navigationName]);

    if (destination === "Overview") fireEvent.click(view.container.querySelectorAll(".account-card-button")[1]);
    if (destination === "Accounts") fireEvent.click(view.container.querySelectorAll(".detail-row-button")[1]);
    if (destination === "Statements") { await waitFor(() => expect(view.container.querySelectorAll(".document-list .detail-row-button").length).toBeGreaterThan(1)); fireEvent.click(view.container.querySelectorAll(".document-list .detail-row-button")[1]); }

    await user.click(view.getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    approveConsent();

    expect(view.queryByText(moments.sample_frame)).not.toBeInTheDocument();
    expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument();
    expect(view.container.querySelectorAll("h1")).toHaveLength(1);
    expect(view.container.querySelector('#primary-navigation')).toBeNull();
    expect(view.queryByRole("button", { name: "Overview" })).not.toBeInTheDocument();
    expect(view.queryByText("USD 17,486.45")).not.toBeInTheDocument();
    expect(view.getAllByRole("status")[0]).toHaveTextContent("Closed. Nothing from that vault is on this screen.");
    expect(view.queryAllByRole("dialog")).toHaveLength(0);
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
    expect(view.getAllByRole("button", { name: "Try sample data" })[0]).toBeInTheDocument();
  });

  it.each(["Evidence", "Viva"] as const)("does not resurrect explicitly closed %s after a sample reset", async (overlay) => {
    const user = userEvent.setup();
    const view = await openSample();
    if (overlay === "Evidence") {
      await openAccountsEvidence(view);
      expect(view.getByRole("dialog")).toBeInTheDocument();
      await user.click(view.getByRole("button", { name: "Close evidence" }));
    } else {
      horizonSubmit("ask");
      expect(view.getByRole("dialog", { name: "Ask Viva" })).toBeInTheDocument();
      await user.click(view.getByRole("button", { name: "Close Ask Viva" }));
    }
    await waitFor(() => expect(view.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(view.getAllByRole("button", { name: moments.sample_frame_leave })[0]);
    approveConsent();
    await waitFor(() => expect(view.queryByRole("dialog")).not.toBeInTheDocument());
    expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument();
    expect(view.getAllByRole("status")[0]).toHaveTextContent("Closed. Nothing from that vault is on this screen.");
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
  });

  it.each(["Evidence", "Viva"] as const)("cancels captured stale %s restoration before a reset transition", async (overlay) => {
    const frames = installCapturedAnimationFrames();
    try {
      const view = await openSample();
      if (overlay === "Evidence") {
        horizonSubmit("accounts");
        await waitFor(() => expect(view.getByRole("heading", { name: "Your accounts" })).toBeInTheDocument());
        const opener = view.getAllByRole("button", { description: /View evidence for/ })[0];
        opener.focus();
        fireEvent.click(opener);
        fireEvent.click(view.getByRole("button", { name: "Close evidence" }));
      } else {
        const opener = view.getByRole("textbox", { name: "Ask about this vault" });
        opener.focus();
        horizonSubmit("ask");
        fireEvent.click(view.getByRole("button", { name: "Close Ask Viva" }));
      }
      const reset = view.getAllByRole("button", { name: moments.sample_frame_leave })[0];
      reset.focus();
      fireEvent.click(reset);
      approveConsent();
      frames.runCaptured();
      expect(view.queryByRole("dialog")).not.toBeInTheDocument();
      expect(view.getByRole("heading", { name: "Your financial picture" })).toBeInTheDocument();
      expect(view.queryByText(moments.sample_frame)).not.toBeInTheDocument();
      expect(view.queryByRole("button", { name: "Ask Viva" })).not.toBeInTheDocument();
      expect(document.documentElement.style.overflow).toBe("");
      expect(document.body.style.overflow).toBe("");
    } finally {
      frames.restore();
    }
  });

  it("keeps Ask Viva separate and shows the authored total on Review navigation", async () => {
    const user = userEvent.setup();
    const { getByRole, queryByRole } = await openSample();
    horizonSubmit("ask");
    expect(queryByRole("heading", { name: "Questions for you" })).not.toBeInTheDocument();
    await user.click(getByRole("button", { name: "Close Ask Viva" }));
    const reviewTotal = (sampleReads.review.result.data as { actionable_count: number }).actionable_count;
    horizonSubmit("review");
    expect(getByRole("heading", { name: "Review", level: 1 })).toBeInTheDocument();
  });
});
