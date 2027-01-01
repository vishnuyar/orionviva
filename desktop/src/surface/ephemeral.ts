import { financialBodyLead, financialBodyQuestion } from "./body-questions";
import { dateInMonth, monthLabel, periodOverlapsMonth } from "./spatial";
import type {
  AccountLedgerData,
  AccountView,
  ActivityData,
  AskActionState,
  ConversationData,
  EvidenceLink,
  FeatureResult,
  FigureView,
  MovementView,
  OverviewData,
  TurnView,
} from "./types";

export type EphemeralFocus =
  | { kind: "net_worth"; figureId: string }
  | { kind: "account"; accountId: string }
  | { kind: "group"; label: string }
  | { kind: "coverage"; accountId: string; month: string }
  | { kind: "answer"; question: string };

export type EphemeralInspect = "accounts" | "activity" | "documents";

export type EphemeralRow = { key: string; label: string; value: string; missing: boolean };

export type SynthesisPhase = "locking" | "explaining" | "settled";
export type ExplanationKind = "deterministic" | "model" | "";

export type EphemeralSynthesis = {
  phase: SynthesisPhase;
  progress: string;
  lockedLead: string;
  explanation: string;
  explanationKind: ExplanationKind;
  explanationLabel: string;
};

export type EphemeralEvidence = {
  title: string;
  figure: string;
  figureMissing: boolean;
  asOf: string;
  gradeLabel: string;
  status: string;
  accounts: readonly EphemeralRow[];
  accountsLabel?: string;
  entries: readonly EphemeralRow[];
  sources: readonly EvidenceLink[];
  notes: readonly string[];
  inspect: EphemeralInspect | null;
  inspectLabel: string;
  placement: "desk" | "horizon";
  synthesis?: EphemeralSynthesis | null;
};

const ENTRY_LIMIT = 6;
const MISSING_BALANCE = "Balance unavailable";
const MISSING_AS_OF = "As-of date unreported";

function accountName(account: AccountView): string {
  return account.name.trim() ? account.name : "Unnamed account";
}

function figureText(display: string): { figure: string; figureMissing: boolean } {
  return display.trim() ? { figure: display, figureMissing: false } : { figure: MISSING_BALANCE, figureMissing: true };
}

function asOfText(asOf: string): string {
  return asOf.trim() ? asOf : "";
}

function accountRow(account: AccountView): EphemeralRow {
  const shown = figureText(account.display);
  return { key: account.id, label: accountName(account), value: shown.figure, missing: shown.figureMissing };
}

function movementRow(movement: MovementView): EphemeralRow {
  const shown = figureText(movement.display);
  const label = [movement.date.trim(), movement.description.trim() || "No description was recorded for this movement."].filter(Boolean).join(" · ");
  return { key: movement.id, label, value: shown.figureMissing ? "Amount unavailable" : shown.figure, missing: shown.figureMissing };
}

function readyData<T>(result: FeatureResult<T>): T | null {
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : null;
}

function ledgerFor(accountId: string, ledger: FeatureResult<AccountLedgerData> | null): AccountLedgerData | null {
  const data = ledger ? readyData(ledger) : null;
  return data && data.account.id === accountId ? data : null;
}

function collectLinks(links: readonly EvidenceLink[], into: EvidenceLink[]): void {
  for (const link of links) {
    if (!link.targetDocumentId.trim()) continue;
    let seen = false;
    for (const held of into) {
      if (held.targetDocumentId === link.targetDocumentId && held.label === link.label && held.page === link.page) seen = true;
    }
    if (!seen) into.push(link);
  }
}

function takeEntries(rows: readonly EphemeralRow[], notes: string[]): EphemeralRow[] {
  const shown: EphemeralRow[] = [];
  for (const row of rows) {
    if (shown.length >= ENTRY_LIMIT) break;
    shown.push(row);
  }
  if (rows.length > shown.length) notes.push("More statement entries are in the full Transactions view.");
  return shown;
}

function ledgerEntries(ledger: AccountLedgerData, month: string | null): EphemeralRow[] {
  const rows: EphemeralRow[] = [];
  for (const group of ledger.groups) {
    if (month && group.month !== month) continue;
    for (const movement of group.movements) {
      if (month && !dateInMonth(movement.date, month)) continue;
      rows.push(movementRow(movement));
    }
  }
  return rows;
}

function activityEntries(activity: ActivityData | null, accountId: string, month: string | null): EphemeralRow[] {
  if (!activity) return [];
  const rows: EphemeralRow[] = [];
  for (const movement of activity.movements) {
    if (movement.accountId !== accountId) continue;
    if (month && !dateInMonth(movement.date, month)) continue;
    rows.push(movementRow(movement));
  }
  return rows;
}

function inspectCopy(destination: EphemeralInspect): string {
  if (destination === "accounts") return "Accounts";
  if (destination === "activity") return "Transactions";
  return "Statements";
}

function emptyEvidence(title: string, placement: "desk" | "horizon"): EphemeralEvidence {
  return {
    title, figure: "", figureMissing: true, asOf: "", gradeLabel: "", status: "",
    accounts: [], entries: [], sources: [], notes: [], inspect: null, inspectLabel: "", placement,
  };
}

export function netWorthEvidence(overview: OverviewData, figureId: string): EphemeralEvidence {
  let figure: FigureView | null = null;
  for (const candidate of overview.picture.figures) {
    if (candidate.id === figureId || `net-worth:${candidate.id}` === figureId) figure = candidate;
  }
  if (!figure) {
    const missing = emptyEvidence("Net worth", "desk");
    missing.notes = ["This net-worth figure is no longer in the current vault read."];
    missing.inspect = "accounts";
    missing.inspectLabel = inspectCopy("accounts");
    return missing;
  }
  const shown = figureText(figure.display);
  const accounts: EphemeralRow[] = [];
  const sources: EvidenceLink[] = [];
  collectLinks(figure.evidenceLinks, sources);
  for (const account of overview.accounts) {
    if (figure.currency.trim() && account.currency.trim() && account.currency !== figure.currency) continue;
    accounts.push(accountRow(account));
    collectLinks(account.evidenceLinks, sources);
  }
  const notes: string[] = [];
  for (const sentence of figure.coverage) if (sentence.trim()) notes.push(sentence);
  for (const caveat of figure.caveats) if (caveat.trim()) notes.push(caveat);
  for (const left of overview.picture.unplaced) if (left.sentence.trim()) notes.push(left.sentence);
  for (const kept of overview.picture.withheld) {
    if (kept.currency === figure.currency && kept.sentence.trim()) notes.push(kept.sentence);
  }
  if (!accounts.length) notes.push("No contributing accounts were in this vault read.");
  return {
    title: "Net worth",
    figure: shown.figureMissing ? "Net worth unavailable" : shown.figure,
    figureMissing: shown.figureMissing,
    asOf: asOfText(figure.asOf),
    gradeLabel: figure.gradeLabel,
    status: figure.gradeDescription,
    accounts, entries: [], sources, notes,
    inspect: "accounts", inspectLabel: inspectCopy("accounts"), placement: "desk",
  };
}

export function groupEvidence(overview: OverviewData, label: string, members: readonly AccountView[]): EphemeralEvidence {
  const accounts: EphemeralRow[] = [];
  const sources: EvidenceLink[] = [];
  const notes: string[] = [];
  let missing = false;
  for (const account of members) {
    accounts.push(accountRow(account));
    collectLinks(account.evidenceLinks, sources);
    if (!account.display.trim() || account.grade === "unavailable") missing = true;
    if (account.asOf.trim() && overview.picture.readOn.trim() && account.asOf !== overview.picture.readOn) {
      notes.push(`${accountName(account)} is as of ${account.asOf}.`);
    }
  }
  if (!accounts.length) notes.push("No accounts in this group were in the current vault read.");
  if (missing) notes.push("A missing balance in this group stays unreported.");
  return {
    title: label, figure: "", figureMissing: false, asOf: overview.picture.readOn, gradeLabel: "",
    status: missing ? "Some balances in this group were not supplied." : "",
    accounts, entries: [], sources, notes,
    inspect: "accounts", inspectLabel: inspectCopy("accounts"), placement: "desk",
  };
}

export function accountEvidence(
  overview: OverviewData,
  accountId: string,
  ledger: FeatureResult<AccountLedgerData> | null,
  activity: FeatureResult<ActivityData>,
): EphemeralEvidence {
  let account: AccountView | null = null;
  for (const candidate of overview.accounts) if (candidate.id === accountId) account = candidate;
  if (!account) {
    const missing = emptyEvidence("Account", "desk");
    missing.notes = ["This account is no longer in the current vault read."];
    missing.inspect = "accounts";
    missing.inspectLabel = inspectCopy("accounts");
    return missing;
  }
  const shown = figureText(account.display);
  const held = ledgerFor(accountId, ledger);
  const notes: string[] = [];
  if (account.coverage?.trim()) notes.push(account.coverage);
  if (account.provenance?.trim()) notes.push(account.provenance);
  if (account.note?.trim()) notes.push(account.note);
  const sources: EvidenceLink[] = [];
  collectLinks(account.evidenceLinks, sources);
  let entries = held ? ledgerEntries(held, null) : activityEntries(readyData(activity), accountId, null);
  if (held) {
    for (const source of held.sources) {
      collectLinks([{ targetDocumentId: source.documentId, label: source.filename, relation: "attests", page: "" }], sources);
    }
    if (held.reconciliation.balance !== "reconciled") notes.push(`Balance lineage: ${held.reconciliation.balance.replaceAll("_", " ")}.`);
    else notes.push("Balance lineage: reconciled.");
  } else if (ledger && ledger.state !== "ready" && ledger.state !== "partial" && ledger.state !== "needs_input") {
    notes.push("Statement entries for this account were not in this ledger read.");
  }
  if (!entries.length) notes.push("No statement entries were in this read.");
  entries = takeEntries(entries, notes);
  const ledgerBalance = held?.account.balance;
  const figure = ledgerBalance?.state === "available" ? figureText(ledgerBalance.display) : shown;
  const asOf = ledgerBalance?.state === "available" ? asOfText(ledgerBalance.asOf) : asOfText(account.asOf);
  return {
    title: accountName(account),
    figure: figure.figure,
    figureMissing: figure.figureMissing,
    asOf,
    gradeLabel: account.gradeLabel,
    status: account.gradeDescription,
    accounts: [accountRow(account)],
    entries, sources, notes,
    inspect: "accounts", inspectLabel: inspectCopy("accounts"), placement: "desk",
  };
}

export function coverageEvidence(
  overview: OverviewData,
  accountId: string,
  month: string,
  ledger: FeatureResult<AccountLedgerData> | null,
  activity: FeatureResult<ActivityData>,
): EphemeralEvidence {
  const base = accountEvidence(overview, accountId, ledger, activity);
  const held = ledgerFor(accountId, ledger);
  const notes: string[] = [];
  const sources: EvidenceLink[] = [];
  collectLinks(base.sources, sources);
  let covered = false;
  if (held) {
    for (const run of held.coverage.runs) {
      if (!periodOverlapsMonth(run.from, run.to, month)) continue;
      covered = true;
      notes.push(`Covered ${run.from} to ${run.to}.`);
    }
    for (const source of held.sources) {
      if (!source.period || !periodOverlapsMonth(source.period.from, source.period.to, month)) continue;
      collectLinks([{ targetDocumentId: source.documentId, label: source.filename, relation: "attests", page: "" }], sources);
    }
  }
  if (!covered) notes.push("This month is not covered by a statement in the current ledger read.");
  let entries = held ? ledgerEntries(held, month) : activityEntries(readyData(activity), accountId, month);
  if (!entries.length) notes.push("No statement entries for this month were in this read.");
  entries = takeEntries(entries, notes);
  return {
    ...base,
    title: `${base.title} · ${monthLabel(month)}`,
    entries, sources, notes,
    inspect: "documents", inspectLabel: inspectCopy("documents"), placement: "desk",
  };
}

function latestAnswer(conversation: FeatureResult<ConversationData>, question: string): TurnView | null {
  const data = readyData(conversation);
  if (!data) return null;
  for (let index = data.turns.length - 1; index >= 0; index -= 1) {
    const turn = data.turns[index];
    if (turn.kind !== "ask" || !turn.answer) continue;
    if (!question.trim() || turn.prompt === question || turn.answer.question === question) return turn.answer;
  }
  return null;
}

function citedRow(figure: TurnView["figures"][number]): EphemeralRow {
  const shown = figureText(figure.written);
  const dated = figure.dated?.trim() ? ` · as of ${figure.dated}` : "";
  return {
    key: figure.id,
    label: `${figure.what.trim() || "Cited figure"}${dated}`,
    value: shown.figureMissing ? "Figure unavailable" : shown.figure,
    missing: shown.figureMissing,
  };
}

function lockVaultFacts(overview: FeatureResult<OverviewData>, turn: TurnView | null): {
  figure: string;
  figureMissing: boolean;
  asOf: string;
  gradeLabel: string;
  status: string;
  accounts: EphemeralRow[];
  sources: EvidenceLink[];
  notes: string[];
} {
  const picture = readyData(overview);
  const accounts: EphemeralRow[] = [];
  const sources: EvidenceLink[] = [];
  const notes: string[] = ["These figures come from this vault. They are not invented."];
  if (!picture) {
    notes.push("The live vault read is not ready yet.");
    return { figure: "", figureMissing: true, asOf: "", gradeLabel: "", status: "", accounts, sources, notes };
  }
  const lead = picture.picture.figures[0] ?? null;
  const shown = lead ? figureText(lead.display) : { figure: "", figureMissing: true };
  if (lead) collectLinks(lead.evidenceLinks, sources);
  for (const figure of picture.picture.figures) {
    collectLinks(figure.evidenceLinks, sources);
    if (figure === lead) continue;
    const row = figureText(figure.display);
    accounts.push({
      key: `net-worth:${figure.id}`,
      label: figure.currency.trim() ? `Net worth · ${figure.currency}` : "Net worth",
      value: row.figureMissing ? "Net worth unavailable" : row.figure,
      missing: row.figureMissing,
    });
  }
  for (const account of picture.accounts) {
    accounts.push(accountRow(account));
    collectLinks(account.evidenceLinks, sources);
    if (!account.asOf.trim()) notes.push(`${accountName(account)}: as-of date unreported.`);
  }
  if (turn) {
    for (const figure of turn.figures) {
      collectLinks(figure.evidenceLinks, sources);
      const row = citedRow(figure);
      let seen = false;
      if (lead && !row.missing && (row.value === figureText(lead.display).figure || lead.display.includes(row.value) || row.value.includes(lead.display))) seen = true;
      for (const held of accounts) if (!row.missing && (held.value === row.value || held.value.includes(row.value) || row.value.includes(held.value))) seen = true;
      if (!seen) accounts.push(row);
    }
  }
  if (!accounts.length) notes.push("No locked vault figures were in this read.");
  const asOf = asOfText(lead?.asOf ?? "") || asOfText(picture.picture.readOn);
  return {
    figure: lead ? (shown.figureMissing ? "Net worth unavailable" : shown.figure) : "",
    figureMissing: !lead || shown.figureMissing,
    asOf,
    gradeLabel: lead?.gradeLabel ?? "",
    status: lead?.gradeDescription ?? "",
    accounts, sources, notes,
  };
}

function explanationCopy(
  working: boolean,
  settled: Extract<AskActionState, { state: "settled" }> | null,
  turn: TurnView | null,
): string {
  if (working) return "";
  if (turn?.text.trim()) return turn.text.trim();
  if (settled && settled.result.state !== "settled") return "The vault did not return a settled answer.";
  if (settled?.result.state === "settled" && settled.result.outcome.kind === "refused") {
    return settled.result.outcome.message.trim() || turn?.refusal.trim() || "The vault refused this question.";
  }
  if (turn?.refusal.trim()) return turn.refusal.trim();
  return "No grounded answer was in this vault read.";
}

function explanationKind(working: boolean, modelConnected: boolean, turn: TurnView | null): ExplanationKind {
  if (working || !turn) return "";
  return modelConnected ? "model" : "deterministic";
}

function explanationLabel(kind: ExplanationKind): string {
  if (kind === "model") return "Model-explained from the locked facts.";
  if (kind === "deterministic") return "Deterministic answer from the locked facts.";
  return "";
}

function progressCopy(phase: SynthesisPhase): string {
  if (phase === "locking") return "Locking vault records…";
  if (phase === "explaining") return "Explaining from locked facts…";
  return "";
}

export function answerEvidence(
  question: string,
  ask: AskActionState,
  conversation: FeatureResult<ConversationData>,
  overview: FeatureResult<OverviewData>,
  phase: SynthesisPhase = "settled",
  modelConnected = false,
): EphemeralEvidence {
  const working = ask.state === "working" && ask.question === question;
  const settled = ask.state === "settled" && ask.question === question ? ask : null;
  const turn = settled?.turn ?? latestAnswer(conversation, question);
  const bodyAsk = financialBodyQuestion(question) || Boolean(turn?.outcomeTag.startsWith("financial_body"));
  const locked = bodyAsk ? lockViewpointFacts(working ? null : turn) : lockVaultFacts(overview, working ? null : turn);
  const pictureReady = readyData(overview) !== null;
  const resolved: SynthesisPhase = !working ? "settled" : (!pictureReady || phase === "locking" ? "locking" : "explaining");
  const kind = explanationKind(working, modelConnected, turn);
  const notes = [...locked.notes];
  if (turn?.gradeSentence.trim()) notes.push(turn.gradeSentence);
  if (turn) for (const missing of turn.missing) if (missing.question.trim()) notes.push(missing.question);
  return {
    title: question.trim() || "Question",
    figure: locked.figure,
    figureMissing: locked.figureMissing,
    asOf: locked.asOf,
    gradeLabel: locked.gradeLabel,
    status: locked.status,
    accounts: locked.accounts,
    accountsLabel: bodyAsk ? "This reading" : "Accounts",
    entries: [],
    sources: locked.sources,
    notes,
    inspect: null,
    inspectLabel: "",
    placement: "horizon",
    synthesis: {
      phase: resolved,
      progress: progressCopy(resolved),
      lockedLead: bodyAsk ? financialBodyLead(turn?.outcomeTag ?? "") : "Locked vault facts",
      explanation: explanationCopy(working, settled, turn),
      explanationKind: kind,
      explanationLabel: explanationLabel(kind),
    },
  };
}

function lockViewpointFacts(turn: TurnView | null): {
  figure: string;
  figureMissing: boolean;
  asOf: string;
  gradeLabel: string;
  status: string;
  accounts: EphemeralRow[];
  sources: EvidenceLink[];
  notes: string[];
} {
  const notes = ["These figures come from this vault. They are not invented."];
  if (!turn) {
    return { figure: "", figureMissing: true, asOf: "", gradeLabel: "", status: "", accounts: [], sources: [], notes };
  }
  const accounts: EphemeralRow[] = [];
  const sources: EvidenceLink[] = [];
  for (const figure of turn.figures) {
    collectLinks(figure.evidenceLinks, sources);
    accounts.push(citedRow(figure));
  }
  const lead = turn.figures[0] ?? null;
  const shown = lead ? figureText(lead.written) : { figure: "", figureMissing: true };
  if (!accounts.length) notes.push("No locked vault figures were in this read.");
  return {
    figure: lead ? (shown.figureMissing ? "Figure unavailable" : shown.figure) : "",
    figureMissing: !lead || shown.figureMissing,
    asOf: asOfText(lead?.dated ?? ""),
    gradeLabel: turn.grade,
    status: turn.gradeSentence,
    accounts, sources, notes,
  };
}

export function missingAsOfCopy(): string {
  return MISSING_AS_OF;
}
