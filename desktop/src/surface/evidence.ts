import type { AccountView, CurrentPeriodSliceView, DocumentsData, DocumentDetailResolution, EvidenceLink, FeatureResult, FigureGrade, FigureMeasure, FigureView, ProofPresentation, SurfaceDocument, SurfaceSnapshot, TurnFigure, UnmeasuredAccount, NumericalFigure, NumericalReceipt } from "./types";

export type GradePresentation = { grade: FigureGrade; label: string; description: string };

// Compact presentation reads only the closed backend policy and the local
// preference. Grade and machine reason words are deliberately absent.
export function showCompactProof(proof: ProofPresentation, showVerificationDetails: boolean): boolean {
  return proof.emphasis === "required" || showVerificationDetails;
}

export function gradePresentation(value: string | undefined): GradePresentation {
  switch (value) {
    case "verified": return { grade: "verified", label: "Verified", description: "Confirmed by a person or a completed verification step." };
    case "corroborated": return { grade: "corroborated", label: "Corroborated", description: "Supported by more than one source or matching record." };
    case "unverified": return { grade: "unverified", label: "Not yet verified", description: "Present in the vault, but not yet confirmed." };
    case "conflicted": return { grade: "conflicted", label: "Conflicting evidence", description: "The available records disagree and need review." };
    case "not_applicable": return { grade: "not_applicable", label: "Not applicable", description: "Evidence grading does not apply to this activity figure." };
    default: return { grade: "unavailable", label: "Evidence status unavailable", description: "This read did not provide a recognized evidence grade." };
  }
}

export type FieldAvailability<T> = { state: "supplied"; value: T } | { state: "unavailable" };
export type FigurePrecision =
  | { state: "exact"; label: "Exact"; detail: "The product read supplied this figure as exact." }
  | { state: "rounded"; label: "Rounded"; detail: "The product read supplied this figure as rounded." }
  | { state: "bounded"; label: "Bounded range"; detail: "The product supplied lower and upper bounds rather than one exact amount." }
  | { state: "unrecognized"; label: "Exactness not recognized"; detail: "This read supplied an exactness value the preview does not recognize. The displayed figure is unchanged." }
  | { state: "unavailable"; label: "Exactness unavailable"; detail: "This read did not supply whether the displayed figure is exact or rounded." };
// `actionLabel` is what the control that opens this figure's evidence carries
// as its description, and `heading` is both what the drawer it opens is titled
// and what the control's own name continues with after the amount. Both are
// whole reviewed sentences where the read supplied them, and empty where it
// did not, in which case the composed forms below stand in.
export type EvidenceFigureView = Readonly<{ numericalQuestion?: string; numerical?: NumericalFigure; numericalReceipts?: readonly NumericalReceipt[]; receiptState?: "ready" | "unavailable" | "legacy"; id: string; label: string; actionLabel: string; heading: string; variant: "net-worth" | "account-balance" | "account-liability" | "account-unknown" | "activity-income" | "activity-spending" | "current-period" | "conversation"; display: string; measure: FigureMeasure | null; currency: FieldAvailability<string>; grade: GradePresentation; precision: FigurePrecision; asOf: FieldAvailability<string>; coverage: FieldAvailability<readonly string[]>; unmeasured: readonly UnmeasuredAccount[]; evidenceDates: FieldAvailability<readonly string[]>; recordIds: FieldAvailability<readonly string[]>; accountIds: FieldAvailability<readonly string[]>; provenance: FieldAvailability<string>; caveats: readonly string[]; evidenceLinks: readonly EvidenceLink[] }>;
export type EvidenceFigureResolution = { state: "ready"; figure: EvidenceFigureView } | { state: "missing" } | { state: "conflicted" };
export type EvidenceTargetResolution = { state: "ready"; document: SurfaceDocument } | { state: "missing_identity" } | { state: "documents_unavailable" } | { state: "pending" } | { state: "missing_document" } | { state: "conflicted_identity" };

const missingAmount = "Amount unavailable from this preview read.";
function field(value: string | null | undefined): FieldAvailability<string> { return value && value.trim() ? { state: "supplied", value } : { state: "unavailable" }; }
function records(value: readonly string[] | undefined): FieldAvailability<readonly string[]> { return value?.length ? { state: "supplied", value } : { state: "unavailable" }; }
// One sentence carried on its own becomes a list of one, so a figure whose
// scope is said in one line and one whose scope takes five are read the same
// way and neither is joined into a paragraph.
function lines(value: string | null | undefined): FieldAvailability<readonly string[]> { return value && value.trim() ? { state: "supplied", value: [value] } : { state: "unavailable" }; }
function heardLines(existing: readonly string[], extra: readonly string[]): readonly string[] {
  const seen = new Set(existing);
  const out = [...existing];
  for (const line of extra) {
    if (!line.trim() || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}
function financialGrade(grade: FigureGrade, label: string, description: string): GradePresentation {
  const fallback = gradePresentation(grade);
  return { ...fallback, label: label.trim() ? label : fallback.label, description: description.trim() ? description : fallback.description };
}
export function figurePrecision(value: string | null | undefined): FigurePrecision {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "exact") return { state: "exact", label: "Exact", detail: "The product read supplied this figure as exact." };
  if (normalized === "rounded") return { state: "rounded", label: "Rounded", detail: "The product read supplied this figure as rounded." };
  if (normalized === "bounded") return { state: "bounded", label: "Bounded range", detail: "The product supplied lower and upper bounds rather than one exact amount." };
  if (normalized) return { state: "unrecognized", label: "Exactness not recognized", detail: "This read supplied an exactness value the preview does not recognize. The displayed figure is unchanged." };
  return { state: "unavailable", label: "Exactness unavailable", detail: "This read did not supply whether the displayed figure is exact or rounded." };
}
export function netWorthEvidenceFigure(figure: FigureView): EvidenceFigureView { return { id: `net-worth:${figure.id}`, label: "Net worth", actionLabel: figure.evidenceLabel ?? "", heading: figure.evidenceHeading ?? "", variant: "net-worth", display: figure.display || missingAmount, measure: figure.measure, currency: field(figure.currency), grade: financialGrade(figure.grade, figure.gradeLabel, figure.gradeDescription), precision: figurePrecision(figure.exactness), asOf: field(figure.asOf), coverage: records(figure.coverage), unmeasured: figure.unmeasured ?? [], evidenceDates: { state: "unavailable" }, recordIds: records(figure.recordIds), accountIds: { state: "unavailable" }, provenance: { state: "unavailable" }, caveats: heardLines(figure.caveats, figure.proofPresentation.emphasis === "required" ? figure.proofPresentation.qualifications : []), evidenceLinks: figure.evidenceLinks }; }
export function accountEvidenceFigure(account: AccountView): EvidenceFigureView { const base = account.name.trim() ? account.name : "Account name unavailable"; const label = account.measure === "balance" ? `${base} balance` : account.measure === "owed" ? `${base} amount owed` : base; const quiet = account.proofPresentation.emphasis === "required" ? account.proofPresentation.qualifications : []; return { id: `account:${account.id}`, label, actionLabel: "", heading: "", variant: account.measure === "balance" ? "account-balance" : account.measure === "owed" ? "account-liability" : "account-unknown", display: account.display || missingAmount, measure: account.measure, currency: field(account.currency), grade: financialGrade(account.grade, account.gradeLabel, account.gradeDescription), precision: figurePrecision(account.exactness), asOf: field(account.asOf), coverage: lines(account.coverage), unmeasured: [], evidenceDates: { state: "unavailable" }, recordIds: records(account.recordIds), accountIds: records([account.id]), provenance: field(account.provenance), caveats: heardLines(account.caveats ?? [], quiet), evidenceLinks: account.evidenceLinks }; }
export function currentPeriodEvidenceFigure(slice: CurrentPeriodSliceView): EvidenceFigureView { return { id: slice.id, label: slice.evidenceHeading, actionLabel: slice.evidenceLabel, heading: slice.evidenceHeading, variant: "current-period", display: slice.amountDisplay || missingAmount, measure: null, currency: field(slice.currency), grade: financialGrade(slice.grade, slice.gradeLabel, slice.gradeDescription), precision: figurePrecision("bounded"), asOf: field(slice.horizonEnd), coverage: records([slice.coverage, ...slice.assumptions]), unmeasured: [], evidenceDates: records(slice.evidenceDates), recordIds: records(slice.recordIds), accountIds: records(slice.accountIds), provenance: { state: "unavailable" }, caveats: slice.caveats, evidenceLinks: slice.evidenceLinks }; }
function measurementDate(figure: TurnFigure): FieldAvailability<string> {
  if (!["verified", "corroborated", "unverified", "conflicted"].includes(figure.grade)
      || !figure.recordIds.some((identity) => identity.trim())) return { state: "unavailable" };
  const value = figure.dated;
  if (!value || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) return { state: "unavailable" };
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? { state: "supplied", value } : { state: "unavailable" };
}

function receiptDocumentLinks(figure: TurnFigure): EvidenceLink[] {
  const links = [...figure.evidenceLinks];
  if (figure.receiptState !== "ready") return links;
  for (const receipt of figure.numericalReceipts ?? []) for (const source of receipt.sourceRecords) {
    if (source.documentId && !links.some((link) => link.targetDocumentId === source.documentId)) links.push({ targetDocumentId: source.documentId, label: "Saved original", relation: "attests", page: "" });
  }
  return links;
}
export function conversationEvidenceFigure(figure: TurnFigure): EvidenceFigureView { return { numericalQuestion: figure.numericalQuestion, numerical: figure.numerical, numericalReceipts: figure.numericalReceipts, receiptState: figure.receiptState, id: figure.evidenceId, label: figure.what.trim() || "Conversation figure", actionLabel: "", heading: "", variant: "conversation", display: figure.written || missingAmount, measure: null, currency: field(figure.numerical?.currency), grade: figure.receiptState === "unavailable" && !figure.numerical ? gradePresentation(undefined) : figure.numerical && ["activity", "hypothetical"].includes(figure.numerical.kind) ? { grade: "not_applicable", label: "No bank evidence grade", description: figure.numerical.kind === "hypothetical" ? "This is hypothetical. It rests on the stated assumptions, not a bank evidence grade." : "This is local activity. It carries no bank evidence grade." } : gradePresentation(figure.grade), precision: figurePrecision(undefined), asOf: figure.numerical ? field(figure.numerical.dated) : measurementDate(figure), coverage: { state: "unavailable" }, unmeasured: [], evidenceDates: { state: "unavailable" }, recordIds: figure.numerical ? records(figure.recordIds) : { state: "unavailable" }, accountIds: { state: "unavailable" }, provenance: { state: "unavailable" }, caveats: figure.numericalReceipts?.flatMap((receipt) => receipt.caveats) ?? [], evidenceLinks: receiptDocumentLinks(figure) }; }
function dataOf<T>(result: FeatureResult<T>): T | null { return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : null; }
export function resolveEvidenceFigure(snapshot: SurfaceSnapshot, figureId: string): EvidenceFigureResolution {
  // Two kinds of figure open a drawer: the picture's own, and an account's.
  // A movement used to be a third, resolved off a shape only the fixture
  // demo produced; the live read composes movements as sentences with no
  // grade and no coverage, which is not a figure and has no drawer.
  const overview = dataOf(snapshot.overview); const candidates: EvidenceFigureView[] = [];
  for (const figure of overview?.picture.figures ?? []) candidates.push(netWorthEvidenceFigure(figure));
  for (const account of overview?.accounts ?? []) candidates.push(accountEvidenceFigure(account));
  for (const slice of overview?.currentPeriod?.slices ?? []) candidates.push(currentPeriodEvidenceFigure(slice));
  const conversation = dataOf(snapshot.conversation);
  for (const turn of conversation?.turns ?? []) for (const figure of turn.answer?.figures ?? []) {
    if (figure.evidenceId) candidates.push(conversationEvidenceFigure(figure));
  }
  const matches = candidates.filter((candidate) => candidate.id === figureId);
  if (!matches.length) return { state: "missing" };
  if (matches.length > 1) return { state: "conflicted" };
  return { state: "ready", figure: matches[0] };
}
export function resolveEvidenceTarget(result: FeatureResult<DocumentsData>, targetDocumentId: string, independentDetail?: DocumentDetailResolution): EvidenceTargetResolution {
  if (independentDetail?.id === targetDocumentId) {
    if (independentDetail.state === "ready" && independentDetail.document?.id === targetDocumentId) return { state: "ready", document: independentDetail.document };
    if (independentDetail.state === "missing") return { state: "missing_document" };
    if (independentDetail.state === "conflicted_identity") return { state: "conflicted_identity" };
    if (independentDetail.state === "pending") return { state: "pending" };
  }
  if (!targetDocumentId.trim()) return { state: "missing_identity" };
  const data = dataOf(result); if (!data) return { state: "documents_unavailable" };
  if (data.contractVersion === "documents-page-v1") {
    const detail = data.selectedDocument;
    if (detail?.id === targetDocumentId) {
      if (detail.state === "ready" && detail.document?.id === targetDocumentId) return { state: "ready", document: detail.document };
      if (detail.state === "missing") return { state: "missing_document" };
      if (detail.state === "conflicted_identity") return { state: "conflicted_identity" };
      if (detail.state === "unavailable") return { state: "documents_unavailable" };
    }
  }
  const matches = data.documents.filter((document) => document.id === targetDocumentId);
  if (!matches.length) return { state: data.contractVersion === "documents-page-v1" ? "pending" : "missing_document" };
  if (matches.length > 1 || matches[0]?.identityConflict) return { state: "conflicted_identity" };
  return data.contractVersion === "documents-page-v1" || matches[0]?.detailRequiresLookup ? { state: "pending" } : { state: "ready", document: matches[0] };
}

export function documentById(documents: SurfaceDocument[], id: string): SurfaceDocument | undefined {
  return documents.find((document) => document.id === id);
}
