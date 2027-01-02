import { paperSheets, type PaperSheet } from "../../surface/body-paper";
import type { BodyOrbPlace } from "../../surface/body-layout";
import type { BodyConnectionView, FeatureResult, FinancialBodyData, MovementView, ReviewData, SurfaceDocument } from "../../surface/types";
import { BodyFlowWhispers } from "./BodyFlowWhispers";
import { BodyReviewWhisper } from "./BodyReviewWhisper";
import { IntakePaper } from "./IntakePaper";
import { PaperRing } from "./PaperRing";

export type BodyZoom = "documents" | "transactions" | "review" | null;

export type BodyIntake = {
  importing: boolean;
  parked: boolean;
  filename: string;
  nodeId: string;
};

export type BodyReadError = {
  sentence: string;
  retrying: boolean;
  onRetry: () => void;
  retryRef?: { current: HTMLButtonElement | null };
} | null;

function documentsOf(result: FeatureResult<{ documents: SurfaceDocument[] }> | null): SurfaceDocument[] {
  if (!result) return [];
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data.documents : [];
}

function movementsOf(result: FeatureResult<{ movements: readonly MovementView[] }> | null): readonly MovementView[] {
  if (!result) return [];
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data.movements : [];
}

function reviewItems(result: FeatureResult<ReviewData> | null) {
  if (!result) return [];
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data.groups.flatMap((group) => group.items) : [];
}

export function reviewOrganId(review: FeatureResult<ReviewData> | null, body: FinancialBodyData | null): string {
  const item = reviewItems(review)[0];
  if (!item || !body) return "";
  const account = item.binding.refs.account || item.context.account;
  if (account && body.nodes.some((node) => node.id === account)) return account;
  const named = body.nodes.find((node) => node.name === item.context.account || node.name === account);
  if (named) return named.id;
  const docId = item.binding.refs.documentId || item.binding.refs.document;
  const byDoc = body.nodes.find((node) => node.figure?.docId && docId && (node.figure.docId === docId || docId.startsWith(node.figure.docId) || node.figure.docId.startsWith(docId)));
  return byDoc?.id ?? "";
}

export function BodyCanvasLayer({
  zoom, documents, activity, review, body, orbs, connections, intake, documentsFailed, documentsRetrying, documentsLoading, error, onOpenSheet, onRetryDocuments, onOpenReview,
}: {
  zoom: BodyZoom;
  documents: FeatureResult<{ documents: SurfaceDocument[] }> | null;
  activity: FeatureResult<{ movements: readonly MovementView[] }> | null;
  review: FeatureResult<ReviewData> | null;
  body: FinancialBodyData | null;
  orbs: readonly BodyOrbPlace[];
  connections: readonly BodyConnectionView[];
  intake: BodyIntake | null;
  documentsFailed: boolean;
  documentsRetrying: boolean;
  documentsLoading?: boolean;
  error: BodyReadError;
  onOpenSheet: (sheet: PaperSheet) => void;
  onRetryDocuments?: () => void;
  onOpenReview?: (questionId: string, itemId: string) => void;
}) {
  const sheets = paperSheets(documentsOf(documents), body);
  const intakeOrb = intake?.nodeId ? orbs.find((orb) => orb.id === intake.nodeId) : orbs.find((orb) => orb.id !== "unseen:cluster") ?? orbs[0];
  const intakeLeft = intakeOrb ? Math.min(intakeOrb.x + intakeOrb.diameter / 2 + 12, 980) : 24;
  const intakeTop = intakeOrb ? Math.max(intakeOrb.y - 36, 8) : 24;
  const items = reviewItems(review);
  const showIntake = Boolean(intake && (intake.importing || zoom !== "documents"));
  return <>
    {zoom === "documents" || documentsFailed ? <PaperRing sheets={sheets} failed={documentsFailed} retrying={documentsRetrying} loading={documentsLoading} onOpen={onOpenSheet} onRetry={onRetryDocuments} /> : null}
    {zoom === "transactions" ? <BodyFlowWhispers movements={movementsOf(activity)} connections={connections} orbs={orbs} /> : null}
    {zoom === "review" ? <div className="body-review-list" aria-label={`${items.length} actionable review ${items.length === 1 ? "item" : "items"}`}>{items.map((item, index) => {
      const organId = item.binding.refs.account || "";
      const named = body?.nodes.find((node) => node.id === organId || node.name === item.context.account);
      const fallbackId = reviewOrganId(review, body);
      const organ = named ? orbs.find((orb) => orb.id === named.id) ?? null : (fallbackId ? orbs.find((orb) => orb.id === fallbackId) ?? null : null);
      const shifted = organ ? { ...organ, y: organ.y + index * 18 } : null;
      return <BodyReviewWhisper key={item.id} question={item.label || item.reason} actionLabel={item.actionLabel || "Answer question"} orb={shifted} itemId={item.id} onOpen={() => onOpenReview?.(item.binding.questionId, item.id)} />;
    })}</div> : null}
    {showIntake && intake ? <IntakePaper importing={intake.importing} parked={intake.parked} filename={intake.filename} left={intakeLeft} top={intakeTop} /> : null}
    {error && zoom !== "documents" ? <div className="body-read-error" role="status"><p>{error.sentence}</p><button ref={error.retryRef} type="button" className="text-button" aria-disabled={error.retrying} onClick={() => { if (!error.retrying) error.onRetry(); }}>{error.retrying ? "Retrying…" : "Retry"}</button></div> : null}
  </>;
}
