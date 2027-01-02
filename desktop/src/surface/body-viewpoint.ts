import { financialBodyQuestion } from "./body-questions";
import { ratioPercent } from "./ratio";
import type {
  AskActionState,
  BodyConnectionView,
  BodyNodeView,
  ConversationData,
  EvidenceLink,
  FeatureResult,
  FinancialBodyData,
  NumericalFigure,
  NumericalReceipt,
  OverviewData,
  TurnView,
} from "./types";

export const UNSEEN_CLUSTER_ID = "unseen:cluster";

export type BodyViewpointKind = "absence" | "equity" | "membrane" | "dependency" | "strain" | "net_worth" | "reading";

export type BodyViewpoint = {
  kind: BodyViewpointKind;
  litIds: readonly string[];
  litMembranes: readonly string[];
  litThreads: boolean;
  expandUnseen: boolean;
  anchorId: string;
};

export type BodyAnswerFigure = { id: string; written: string; what: string; source: EvidenceLink | null; numerical?: NumericalFigure; receipts?: readonly NumericalReceipt[]; question?: string };

export type BodyAnswerCopy = {
  locked: string;
  support: string;
  explanation: string;
  sources: readonly EvidenceLink[];
  figures: readonly BodyAnswerFigure[];
  assertions: readonly { id: string; written: string; association: string; associationLabel: string; documentId: string; page: number; claim: string }[];
  premises: readonly { written: string }[];
  reasons: readonly { id: string; written: string }[];
  figureMissing: boolean;
};

export type BodyEvidenceFocus = { nodeId: string; link: EvidenceLink; figure: string; page: number; figureId?: string };

function fold(text: string): string {
  return text.toLowerCase().replace(new RegExp("[^\\w\\s]+", "g"), " ").replace(new RegExp("\\s+", "g"), " ").trim();
}

function readyBody(result: FeatureResult<FinancialBodyData>): FinancialBodyData | null {
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : null;
}

function readyOverview(result: FeatureResult<OverviewData>): OverviewData | null {
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : null;
}

export function netWorthQuestion(question: string): boolean {
  const asked = fold(question);
  return asked.includes("net worth");
}

export function viewpointKind(question: string, outcomeTag = ""): BodyViewpointKind | null {
  if (outcomeTag === "financial_body_absence") return "absence";
  if (outcomeTag === "financial_body_equity") return "equity";
  if (outcomeTag === "financial_body_membrane") return "membrane";
  if (outcomeTag === "financial_body_dependency") return "dependency";
  if (outcomeTag === "financial_body_strain") return "strain";
  const asked = fold(question);
  if (!asked) return null;
  if (asked.includes("missing") || asked.includes("stale")) return "absence";
  if (asked.includes("equity") || asked.includes("nested inside")) return "equity";
  if (asked.includes("joint") || asked.includes("trust") || asked.includes("exposed individually")) return "membrane";
  if (asked.includes("paycheck") || asked.startsWith("what depends on")) return "dependency";
  if (asked.includes("strain") || asked.includes("utilization")) return "strain";
  if (netWorthQuestion(question)) return "net_worth";
  if (financialBodyQuestion(question)) return "reading";
  return "reading";
}

function liveNodes(data: FinancialBodyData): BodyNodeView[] {
  return data.nodes.filter((node) => node.kind !== "entity" && node.presence !== "declared_absent");
}

function ghosts(data: FinancialBodyData): BodyNodeView[] {
  return liveNodes(data).filter((node) => node.presence === "inferred_absent" && !node.id.startsWith("slot:") && !node.id.startsWith("silhouette:"));
}

function childrenOf(data: FinancialBodyData, parentId: string): BodyNodeView[] {
  return data.nodes.filter((node) => node.parentId === parentId && node.kind !== "entity");
}

function homeNode(data: FinancialBodyData): BodyNodeView | undefined {
  return data.nodes.find((node) => node.kind === "real_asset");
}

function membraneIds(data: FinancialBodyData, question: string): string[] {
  const asked = fold(question);
  const wanted = new Set<string>();
  if (asked.includes("individually") || asked.includes("individual")) wanted.add("individual");
  if (asked.includes("joint")) wanted.add("joint");
  if (asked.includes("trust")) wanted.add("trust");
  if (!wanted.size) {
    wanted.add("joint");
    wanted.add("trust");
  }
  return data.nodes.filter((node) => node.kind === "entity" && wanted.has(node.membrane)).map((node) => node.id);
}

function membraneMembers(data: FinancialBodyData, membraneIdsHeld: readonly string[]): string[] {
  const ids = new Set(membraneIdsHeld);
  const found: string[] = [];
  for (const node of liveNodes(data)) {
    let current: BodyNodeView | undefined = node;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (ids.has(current.id) || ids.has(current.parentId)) {
        found.push(node.id);
        break;
      }
      current = data.nodes.find((item) => item.id === current?.parentId);
    }
  }
  return found;
}

function dependencyStarts(data: FinancialBodyData, question: string): string[] {
  const asked = fold(question);
  if (asked.includes("paycheck") || asked.includes("wages")) {
    return data.nodes.filter((node) => node.kind === "inflow").map((node) => node.id);
  }
  const named = liveNodes(data).find((node) => asked.includes(fold(node.name)) || asked.includes(fold(node.name).split(" ").slice(-1)[0] || ""));
  if (named) return [named.id];
  if (asked.includes("checking")) {
    const checking = liveNodes(data).find((node) => fold(node.name).includes("checking") && node.presence !== "inferred_absent");
    if (checking) return [checking.id];
  }
  return data.nodes.filter((node) => node.kind === "inflow").map((node) => node.id);
}

function walkDependents(data: FinancialBodyData, starts: readonly string[]): string[] {
  const visible = new Set(liveNodes(data).map((node) => node.id));
  const outgoing = new Map<string, BodyConnectionView[]>();
  for (const edge of data.connections) {
    if (!visible.has(edge.fromId) || !visible.has(edge.toId)) continue;
    const held = outgoing.get(edge.fromId) ?? [];
    held.push(edge);
    outgoing.set(edge.fromId, held);
  }
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of outgoing.get(current) ?? []) {
      if (seen.has(edge.toId)) continue;
      seen.add(edge.toId);
      queue.push(edge.toId);
    }
  }
  return [...seen];
}

export function evidencePage(page: string): number {
  const trimmed = page.trim();
  const raw = trimmed.startsWith("page ") ? trimmed.slice(5).trim() : trimmed;
  if (!raw) return 1;
  let value = 0;
  for (const char of raw) {
    if (char < "0" || char > "9") return 1;
    value = value * 10 + (char.charCodeAt(0) - 48);
  }
  return value >= 1 && value <= 200 ? value : 1;
}

export function unseenLabel(count: number): string {
  return count === 1 ? "1 unseen account" : `${count} unseen accounts`;
}

export function collapseUnseen(data: FinancialBodyData, expanded: boolean): FinancialBodyData {
  const hidden = ghosts(data);
  if (!hidden.length || expanded) return data;
  return { ...data, nodes: data.nodes.filter((node) => node.presence !== "inferred_absent") };
}

export function unseenGhosts(data: FinancialBodyData): BodyNodeView[] {
  return ghosts(data);
}

export function resolveViewpoint(question: string, body: FeatureResult<FinancialBodyData>, outcomeTag = ""): BodyViewpoint | null {
  const kind = viewpointKind(question, outcomeTag);
  const data = readyBody(body);
  if (!kind || !data) return null;
  if (kind === "net_worth") {
    const lit = liveNodes(data).filter((node) => node.presence !== "inferred_absent").map((node) => node.id);
    return { kind, litIds: lit, litMembranes: data.roots, litThreads: false, expandUnseen: false, anchorId: "" };
  }
  if (kind === "absence") {
    const stale = liveNodes(data).filter((node) => node.presence === "present_stale").map((node) => node.id);
    const missing = ghosts(data).map((node) => node.id);
    return { kind, litIds: [...stale, ...missing, UNSEEN_CLUSTER_ID], litMembranes: [], litThreads: false, expandUnseen: true, anchorId: stale[0] || missing[0] || UNSEEN_CLUSTER_ID };
  }
  if (kind === "equity") {
    const home = homeNode(data);
    const nested = home ? childrenOf(data, home.id).map((node) => node.id) : [];
    const lit = home ? [home.id, ...nested] : [];
    return { kind, litIds: lit, litMembranes: [], litThreads: false, expandUnseen: false, anchorId: home?.id ?? "" };
  }
  if (kind === "membrane") {
    const membranes = membraneIds(data, question);
    return { kind, litIds: membraneMembers(data, membranes), litMembranes: membranes, litThreads: false, expandUnseen: false, anchorId: membranes[0] ?? "" };
  }
  if (kind === "dependency") {
    const starts = dependencyStarts(data, question);
    const lit = walkDependents(data, starts);
    return { kind, litIds: lit, litMembranes: [], litThreads: true, expandUnseen: lit.some((id) => ghosts(data).some((node) => node.id === id)), anchorId: starts[0] ?? "" };
  }
  if (kind === "strain") {
    const lit = liveNodes(data).filter((node) => node.vitality === "strain" || node.vitality === "watch").map((node) => node.id);
    return { kind, litIds: lit, litMembranes: [], litThreads: false, expandUnseen: false, anchorId: lit[0] ?? "" };
  }
  return { kind: "reading", litIds: liveNodes(data).filter((node) => node.presence !== "inferred_absent").map((node) => node.id), litMembranes: [], litThreads: false, expandUnseen: false, anchorId: "" };
}

function latestTurn(conversation: FeatureResult<ConversationData>, question: string): TurnView | null {
  if (conversation.state !== "ready" && conversation.state !== "partial" && conversation.state !== "needs_input") return null;
  for (let index = conversation.data.turns.length - 1; index >= 0; index -= 1) {
    const turn = conversation.data.turns[index];
    if (turn.kind === "answer" && turn.answer && turn.prompt === question) return turn.answer;
  }
  return null;
}

function firstSentences(text: string, limit: number): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(new RegExp("(?<=\\.)\\s+"));
  return parts.slice(0, limit).join(" ").trim();
}

function figureLinks(turn: TurnView | null): EvidenceLink[] {
  const links: EvidenceLink[] = [];
  if (!turn) return links;
  for (const figure of turn.figures) for (const link of figure.evidenceLinks) {
    if (!links.some((held) => held.targetDocumentId === link.targetDocumentId && held.label === link.label)) links.push(link);
  }
  return links;
}

function datedCopy(display: string, asOf: string, noun: string): string {
  if (!display.trim()) return "";
  const head = noun.trim() ? `${display} ${noun}` : display;
  return asOf.trim() ? `${head} as of ${asOf}.` : `${head}.`;
}

function answerFigures(turn: TurnView | null): BodyAnswerFigure[] {
  if (!turn) return [];
  return turn.figures.map((figure) => ({ id: figure.id, written: figure.written, what: figure.what, source: figure.evidenceLinks[0] ?? null, numerical: figure.numerical, receipts: figure.numericalReceipts, question: figure.numericalQuestion || turn.question }));
}

function answerAssertions(turn: TurnView | null): BodyAnswerCopy["assertions"] {
  if (!turn?.sourceAssertions) return [];
  return turn.sourceAssertions.map((item) => ({
    id: item.id,
    written: item.written,
    association: "recordAssociation" in item ? item.recordAssociation || "" : "",
    associationLabel: "associationLabel" in item && item.associationLabel ? item.associationLabel : "Source record",
    documentId: item.anchors[0]?.documentId ?? "",
    page: item.anchors[0]?.page ?? 1,
    claim: item.claim,
  }));
}

function answerPremises(turn: TurnView | null): BodyAnswerCopy["premises"] {
  return (turn?.targetPremises ?? []).map((item) => ({ written: item.written }));
}

function withTurn(copy: Omit<BodyAnswerCopy, "figures" | "assertions" | "premises" | "reasons"> & { reasons?: BodyAnswerCopy["reasons"] }, turn: TurnView | null): BodyAnswerCopy {
  return { ...copy, reasons: copy.reasons ?? [], figures: answerFigures(turn), assertions: answerAssertions(turn), premises: answerPremises(turn) };
}

function organWord(count: number): string {
  return count === 1 ? "1 organ" : `${count} organs`;
}

function dependentWord(count: number): string {
  return count === 1 ? "1 dependent" : `${count} dependents`;
}

function sharedAsOf(nodes: readonly BodyNodeView[], fallback: string): string {
  const dates = [...new Set(nodes.map((node) => node.figure?.asOf || "").filter((item) => item.trim()))];
  if (dates.length === 1) return dates[0];
  return dates.length ? "" : fallback;
}

function metricPhrase(name: string, value: string): string {
  if (name === "utilization") return `utilization ${ratioPercent(value)}`;
  if (name === "apr_drag") return `APR ${value}%`;
  if (name === "reserve_runway_months") return `reserve runway ${value} months`;
  if (name === "debt_service_ratio") return `debt service ${ratioPercent(value)}`;
  if (name === "equity_ratio") return `equity ratio ${ratioPercent(value)}`;
  return "";
}

export function strainReason(node: BodyNodeView): string {
  return (node.metrics ?? []).map((metric) => metricPhrase(metric.name, metric.value)).filter((item) => item.trim()).join(" · ");
}

function strainNodes(data: FinancialBodyData): BodyNodeView[] {
  return liveNodes(data).filter((node) => node.vitality === "strain" || node.vitality === "watch");
}

export function bodyAnswerCopy(
  question: string,
  ask: AskActionState,
  conversation: FeatureResult<ConversationData>,
  overview: FeatureResult<OverviewData>,
  body: FeatureResult<FinancialBodyData>,
): BodyAnswerCopy {
  const working = ask.state === "working" && ask.question === question;
  const settled = ask.state === "settled" && ask.question === question ? ask : null;
  const turn = settled?.turn ?? latestTurn(conversation, question);
  const data = readyBody(body);
  const picture = readyOverview(overview);
  const kind = viewpointKind(question, turn?.outcomeTag ?? "");
  const sources = figureLinks(turn);
  if (working && !turn) {
    return { locked: "", support: "", explanation: "", sources: [], figures: [], assertions: [], premises: [], reasons: [], figureMissing: true };
  }
  if (kind === "equity" && data) {
    const home = homeNode(data);
    const mortgage = home ? childrenOf(data, home.id).find((node) => node.role === "secured_obligation") : undefined;
    const equity = home?.rollup?.netEquityDisplay || turn?.figures[0]?.written || "";
    const asOf = home?.figure?.asOf || turn?.figures[0]?.dated || "";
    const locked = datedCopy(equity, asOf, "net equity") || "Net equity unreported.";
    const bits = [];
    if (home?.rollup?.grossAssetsDisplay) bits.push(`${home.rollup.grossAssetsDisplay} gross`);
    if (home?.rollup?.grossLiabilitiesDisplay) bits.push(`${home.rollup.grossLiabilitiesDisplay} mortgage`);
    else if (mortgage?.figure?.display) bits.push(`${mortgage.figure.display} mortgage`);
    return withTurn({
      locked,
      support: bits.join(" · "),
      explanation: firstSentences(turn?.text?.includes("Nested debt is counted once.") ? "Nested debt is counted once." : (turn?.text || "Nested debt is counted once."), 2),
      sources,
      figureMissing: !equity,
    }, turn);
  }
  if (kind === "net_worth") {
    const figures = picture?.picture.figures.filter((item) => item.measure === "net_worth") ?? [];
    const figure = figures.find((item) => item.currency === "USD") ?? figures[0] ?? picture?.picture.figures[0];
    const locked = figure?.display ? datedCopy(figure.display, figure.asOf || picture?.picture.readOn || "", "net worth") : (picture?.picture.withheld[0]?.sentence || "Net worth unreported.");
    return withTurn({
      locked,
      support: "",
      explanation: firstSentences(turn?.text || "", 2),
      sources: figure?.evidenceLinks ?? sources,
      figureMissing: !figure?.display,
    }, turn);
  }
  if (kind === "absence" && data) {
    const stale = liveNodes(data).filter((node) => node.presence === "present_stale");
    const missing = ghosts(data).filter((node) => !node.id.startsWith("ghost:") && !/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(node.name.trim()));
    const held = [...stale, ...missing];
    const locked = held.length
      ? `Missing or stale on ${organWord(held.length)}${data.readOn ? ` as of ${data.readOn}` : ""}.`
      : "No missing or stale figure.";
    const names = held.map((node) => node.figure?.display ? `${node.name} ${node.figure.display}` : `${node.name}, no statement`);
    return withTurn({
      locked,
      support: names.slice(0, 4).join(" · "),
      explanation: "Missing statements stay unstated.",
      sources,
      reasons: held.map((node) => ({ id: node.id, written: node.figure?.display ? `${node.name} · ${node.figure.display}${node.figure.asOf ? ` · ${node.figure.asOf}` : ""}` : `${node.name} · no statement` })),
      figureMissing: !held.length,
    }, turn);
  }
  if (kind === "strain" && data) {
    const lit = strainNodes(data);
    const strained = lit.filter((node) => node.vitality === "strain").length;
    const watched = lit.filter((node) => node.vitality === "watch").length;
    const asOf = sharedAsOf(lit, data.readOn);
    const locked = !lit.length
      ? "No strain or watch on this read."
      : strained && watched
        ? `Strain on ${organWord(strained)}, watch on ${organWord(watched)}${asOf ? ` as of ${asOf}` : ""}.`
        : watched
          ? `Watch on ${organWord(watched)}${asOf ? ` as of ${asOf}` : ""}.`
          : `Strain on ${organWord(strained)}${asOf ? ` as of ${asOf}` : ""}.`;
    return withTurn({
      locked,
      support: "",
      explanation: "Strain stays on the lit rings.",
      sources: [],
      reasons: lit.map((node) => ({ id: node.id, written: strainReason(node) ? `${node.name} · ${strainReason(node)}` : node.name })),
      figureMissing: !lit.length,
    }, turn);
  }
  if (kind === "membrane" && data) {
    const membranes = membraneIds(data, question);
    const members = membraneMembers(data, membranes).map((id) => data.nodes.find((node) => node.id === id)).filter((node): node is BodyNodeView => Boolean(node));
    const titles = data.nodes.filter((node) => membranes.includes(node.id)).map((node) => node.membrane === "individual" ? "Individual" : node.membrane === "joint" ? "Joint" : node.membrane === "trust" ? "Trust" : node.name);
    const asOf = sharedAsOf(members, data.readOn);
    const locked = titles.length ? `${titles.join(" and ")}${asOf ? ` as of ${asOf}` : ""}.` : "No legal membrane in this read.";
    return withTurn({
      locked,
      support: members.filter((node) => node.figure?.display).map((node) => `${node.name} ${node.figure!.display}`).slice(0, 4).join(" · "),
      explanation: "Legal membranes stay as drawn.",
      sources: [],
      reasons: members.filter((node) => node.figure?.display).map((node) => ({ id: node.id, written: `${node.name} · ${node.figure!.display}` })),
      figureMissing: !members.length,
    }, turn);
  }
  if (kind === "dependency" && data) {
    const starts = dependencyStarts(data, question);
    const lit = walkDependents(data, starts);
    const start = data.nodes.find((node) => node.id === starts[0]);
    const dependents = Math.max(lit.length - starts.length, 0);
    const locked = start
      ? `${start.name} · ${dependentWord(dependents)}${data.readOn ? ` as of ${data.readOn}` : ""}.`
      : "No paycheck flow in this read.";
    return withTurn({
      locked,
      support: "",
      explanation: "The lit threads are the dependents.",
      sources: [],
      reasons: lit.map((id) => data.nodes.find((node) => node.id === id)).filter((node): node is BodyNodeView => Boolean(node)).map((node) => ({ id: node.id, written: node.figure?.display ? `${node.name} · ${node.figure.display}` : node.name })),
      figureMissing: !start,
    }, turn);
  }
  const leadFigure = turn?.figures[0];
  const locked = leadFigure?.written
    ? datedCopy(leadFigure.written, leadFigure.dated || "", leadFigure.what || "locked figure")
    : firstSentences(turn?.text || "", 1);
  return withTurn({
    locked: locked || (working ? "" : "No locked vault figure in this read."),
    support: "",
    explanation: turn?.text?.trim() || "",
    sources,
    figureMissing: !leadFigure?.written,
  }, turn);
}
