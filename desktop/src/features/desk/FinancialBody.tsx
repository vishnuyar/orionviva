import { useEffect, useState } from "react";
import { anatomyBody, bodyHasLiveNodes, bodyNodeSlot, emptySilhouetteBody } from "../../surface/body-anatomy";
import { bodyFocusPath, bodyOrbIsCompact, bodyParentId, layoutFinancialBody, layoutSilhouettes, BODY_FIELD_HEIGHT, BODY_FIELD_WIDTH } from "../../surface/body-layout";
import { UNSEEN_CLUSTER_ID, strainReason, unseenGhosts, unseenLabel, type BodyAnswerCopy, type BodyEvidenceFocus, type BodyViewpoint } from "../../surface/body-viewpoint";
import type { PaperSheet } from "../../surface/body-paper";
import type { ActivityData, BodyNodeView, DocumentPreview, DocumentsData, EvidenceLink, FeatureResult, FinancialBodyData, ReviewData } from "../../surface/types";
import { BodyCanvasLayer, reviewOrganId, type BodyIntake, type BodyReadError, type BodyZoom } from "./BodyCanvasLayer";
import { BodyThreads } from "./BodyThreads";
import { EvidenceSheet } from "./EvidenceSheet";

function roleClass(role: BodyNodeView["role"]): string {
  if (role === "liquidity") return "body-role-liquidity";
  if (role === "growth" || role === "real_asset") return "body-role-growth";
  if (role === "secured_obligation") return "body-role-secured";
  if (role === "high_friction_drag") return "body-role-drag";
  if (role === "income_source") return "body-role-income";
  if (role === "protection") return "body-role-protection";
  return "body-role-membrane";
}

function vitalityClass(vitality: BodyNodeView["vitality"]): string {
  if (vitality === "strain") return "body-vitality-strain";
  if (vitality === "watch") return "body-vitality-watch";
  return "body-vitality-calm";
}

function clarityClass(node: BodyNodeView): string {
  if (node.presence === "present_stale") return "body-clarity-stale";
  if (node.presence === "inferred_absent") return "body-clarity-ghost";
  return "body-clarity-fresh";
}

function nodeLabel(node: BodyNodeView): string {
  if (node.presence === "inferred_absent") return node.inferredFrom ? `${spokenName(node.name)}. Inferred from ${node.inferredFrom}` : `${spokenName(node.name)}. Statement not in this vault`;
  if (node.figure?.display) return `${spokenName(node.name)}, ${node.figure.display}`;
  return spokenName(node.name);
}

function whisperLead(node: BodyNodeView): string {
  const bits = [spokenName(node.name)];
  if (node.figure?.display) bits.push(node.figure.display);
  else if (node.presence === "inferred_absent") bits.push(node.inferredFrom ? `Inferred from ${node.inferredFrom}` : "Statement not in this vault");
  if (node.figure?.asOf) bits.push(node.figure.asOf);
  else if (node.ageCue) bits.push(node.ageCue);
  return bits.join(" · ");
}

function whisperSupport(node: BodyNodeView): string {
  const nested = Boolean(node.rollup?.grossLiabilitiesDisplay || (node.kind === "real_asset" && node.rollup?.netEquityDisplay));
  if (!nested) return "";
  const bits: string[] = [];
  if (node.rollup?.grossAssetsDisplay) bits.push(`${node.rollup.grossAssetsDisplay} gross`);
  if (node.rollup?.grossLiabilitiesDisplay) bits.push(`${node.rollup.grossLiabilitiesDisplay} ${node.kind === "real_asset" ? "mortgage" : "nested"}`);
  if (node.rollup?.netEquityDisplay) bits.push(`Equity ${node.rollup.netEquityDisplay}`);
  return bits.join(" · ");
}

function internalCode(name: string): boolean {
  return /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(name.trim());
}

function visibleBody(data: FinancialBodyData): FinancialBodyData {
  const declared = data.nodes.filter((node) => node.presence === "inferred_absent" && !node.id.startsWith("ghost:"));
  const descriptions = new Set(declared.map((node) => node.inferredFrom).filter((item) => item.trim().length > 0));
  const hasMortgage = data.nodes.some((node) => node.role === "secured_obligation" && node.presence !== "inferred_absent");
  return {
    ...data,
    nodes: data.nodes.filter((node) => {
      if (internalCode(node.name)) return false;
      if (!node.id.startsWith("ghost:")) return true;
      if (descriptions.has(node.inferredFrom)) return false;
      if (hasMortgage && node.inferredFrom.toLowerCase().includes("mortgage")) return false;
      return true;
    }),
  };
}

function spokenName(name: string): string {
  const cleaned = name.replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || name;
}

function shortName(name: string): string {
  name = spokenName(name);
  if (name === "Primary residence") return "Home";
  if (name === "Harborline Checking") return "Checking";
  if (name === "Fieldstone Savings") return "Savings";
  if (name === "Lumenfield 401(k)") return "401(k)";
  if (name === "Stonepath mortgage") return "Mortgage";
  if (name === "Harborline Card") return "Card";
  if (name === "Northline HSA") return "HSA";
  if (name === "Ridgeline personal loan") return "Loan";
  if (name === "Lumenfield wages") return "Wages";
  if (name === "Household joint checking") return "Joint cash";
  if (name === "Trust reserve") return "Reserve";
  if (name.startsWith("Hearth Cover")) return "Cover";
  return name;
}

function membraneTitle(label: string): string {
  if (label === "individual") return "Individual";
  if (label === "joint") return "Joint";
  if (label === "trust") return "Trust";
  return label;
}

function claimLabel(claim: string): string {
  if (claim === "rollover_date") return "Rollover date";
  if (claim === "rollover_reference") return "Rollover reference";
  if (claim === "rollover_source_account") return "Source account";
  if (claim === "rollover_destination_account") return "Destination account";
  return claim;
}

function litClass(id: string, viewpoint: BodyViewpoint | null): string {
  if (!viewpoint) return "";
  return viewpoint.litIds.includes(id) || viewpoint.litMembranes.includes(id) ? "body-lit" : "body-recede";
}

export function FinancialBody({
  result, viewpoint = null, answer = null, explaining = false, evidence = null, preview = null,
  zoom = null, documents = null, activity = null, review = null, intake = null,
  documentsFailed = false, documentsRetrying = false, documentsLoading = false, error = null, consentOpen = false,
  onDismissViewpoint, onOpenSource, onEvidencePage, onCloseEvidence, onBackZoom, onOpenSheet, onRetryDocuments, onOpenReview,
}: {
  result: FeatureResult<FinancialBodyData>;
  viewpoint?: BodyViewpoint | null;
  answer?: BodyAnswerCopy | null;
  explaining?: boolean;
  evidence?: BodyEvidenceFocus | null;
  preview?: DocumentPreview | null;
  zoom?: BodyZoom;
  documents?: FeatureResult<DocumentsData> | null;
  activity?: FeatureResult<ActivityData> | null;
  review?: FeatureResult<ReviewData> | null;
  intake?: BodyIntake | null;
  documentsFailed?: boolean;
  documentsRetrying?: boolean;
  documentsLoading?: boolean;
  error?: BodyReadError;
  consentOpen?: boolean;
  onDismissViewpoint?: () => void;
  onOpenSource?: (nodeId: string, link: EvidenceLink, figure: string, figureId?: string) => void;
  onEvidencePage?: (page: number) => void;
  onCloseEvidence?: () => void;
  onBackZoom?: () => void;
  onOpenSheet?: (sheet: PaperSheet) => void;
  onRetryDocuments?: () => void;
  onOpenReview?: (questionId: string, itemId: string) => void;
}) {
  const [focusId, setFocusId] = useState("");
  const [hoverId, setHoverId] = useState("");
  const [anatomy, setAnatomy] = useState(false);
  const [unseenOpen, setUnseenOpen] = useState(false);
  useEffect(() => {
    setUnseenOpen(Boolean(viewpoint?.expandUnseen));
  }, [viewpoint]);
  useEffect(() => {
    if (!viewpoint && !evidence && !zoom) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (evidence) onCloseEvidence?.();
      else if (viewpoint) onDismissViewpoint?.();
      else onBackZoom?.();
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [viewpoint, evidence, zoom, onCloseEvidence, onDismissViewpoint, onBackZoom]);
  const ready = result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : emptySilhouetteBody();
  const live = visibleBody(ready);
  const empty = !bodyHasLiveNodes(live);
  const data = empty ? emptySilhouetteBody() : anatomy ? anatomyBody(live) : live;
  const unseen = empty ? [] : unseenGhosts(data);
  const expanded = unseenOpen;
  const layout = empty ? layoutSilhouettes(BODY_FIELD_WIDTH, BODY_FIELD_HEIGHT) : layoutFinancialBody(data, focusId, BODY_FIELD_WIDTH, focusId ? 420 : (viewpoint || evidence ? 448 : BODY_FIELD_HEIGHT), expanded);
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  const focused = focusId ? byId.get(focusId) ?? null : null;
  const path = empty ? [] : bodyFocusPath(data, focusId);
  const declared = focusId ? data.declaredAbsent.filter((node) => node.parentId === focusId) : [];
  const anchor = viewpoint?.anchorId ? layout.orbs.find((orb) => orb.id === viewpoint.anchorId) ?? layout.membranes.find((item) => item.id === viewpoint.anchorId) : null;
  const evidenceOrb = evidence ? layout.orbs.find((orb) => orb.id === evidence.nodeId) : null;
  const sheetWidth = 248;
  const sheetLeft = evidenceOrb
    ? (evidenceOrb.x + evidenceOrb.diameter / 2 + 12 + sheetWidth <= layout.width ? evidenceOrb.x + evidenceOrb.diameter / 2 + 12 : Math.max(evidenceOrb.x - evidenceOrb.diameter / 2 - sheetWidth - 12, 8))
    : Math.max(layout.width / 2 - sheetWidth / 2, 8);
  const sheetTop = evidenceOrb ? Math.max(evidenceOrb.y - evidenceOrb.diameter / 2, 8) : 8;
  const lockShift = anchor && "x" in anchor ? Math.max(Math.min(anchor.x - layout.width / 2, 180), -180) : 0;
  const reviewId = zoom === "review" ? reviewOrganId(review, data) : "";
  const reviewWatch = zoom === "review" ? new Set(data.nodes.filter((node) => node.vitality === "strain" || node.vitality === "watch").map((node) => node.id)) : new Set<string>();
  const zoomClass = zoom === "documents" ? " financial-body-documents" : zoom === "transactions" ? " financial-body-transactions" : zoom === "review" ? " financial-body-review" : "";
  return <section className={`${viewpoint ? "financial-body financial-body-viewpoint" : "financial-body"}${zoomClass}${consentOpen ? " financial-body-consent" : ""}`} aria-label="Financial Body">
    <div className="financial-body-crumb">
      {path.length ? <button type="button" className="text-button" onClick={() => setFocusId(bodyParentId(data, focusId))}>The Body</button> : <span>The Body</span>}
      {path.map((node) => <span key={node.id}><span className="financial-body-crumb-sep">›</span><button type="button" className="text-button" onClick={() => setFocusId(node.id)}>{spokenName(node.name)}</button></span>)}
      {viewpoint || zoom ? <button type="button" className="text-button financial-body-back" onClick={() => { if (viewpoint) onDismissViewpoint?.(); else onBackZoom?.(); }}>Back</button> : null}
      {empty ? null : <button type="button" className="text-button financial-body-anatomy" aria-pressed={anatomy} onClick={() => { setAnatomy((value) => !value); setFocusId(""); }}>Full anatomy{" "}<span className="financial-body-anatomy-state">{anatomy ? "on" : "off"}</span></button>}
    </div>
    <div className="financial-body-stage" style={{ width: `${layout.width}px`, height: `${layout.height}px` }} onClick={() => setFocusId("")}>
      {layout.membranes.map((membrane) => <button type="button" key={membrane.id} className={`body-membrane body-membrane-${membrane.label} ${viewpoint?.litMembranes.includes(membrane.id) ? "body-membrane-lit" : viewpoint ? "body-recede" : ""} ${consentOpen ? "body-membrane-consent" : ""}`} style={{ left: `${membrane.x}px`, top: `${membrane.y}px`, width: `${membrane.width}px`, height: `${membrane.height}px` }} aria-label={membraneTitle(membrane.label)} onClick={(event) => { event.stopPropagation(); setFocusId(membrane.id); }}>
        <span className="body-membrane-label">{membraneTitle(membrane.label)}</span>
      </button>)}
      <BodyThreads connections={data.connections} orbs={layout.orbs} focusId={viewpoint?.litThreads ? viewpoint.anchorId : focusId} hoverId={hoverId} width={layout.width} height={layout.height} litIds={viewpoint?.litThreads ? viewpoint.litIds : []} brightenFlows={zoom === "transactions"} />
      {layout.orbs.map((orb) => {
        if (orb.id === UNSEEN_CLUSTER_ID) {
          return <button type="button" key={orb.id} className={`body-orb body-unseen-ring ${viewpoint ? litClass(orb.id, viewpoint) : ""}`} style={{ left: `${orb.x - orb.diameter / 2}px`, top: `${orb.y - orb.diameter / 2}px`, width: `${orb.diameter}px`, height: `${orb.diameter}px` }} aria-expanded={expanded} aria-label={unseenLabel(unseen.length)} onClick={(event) => { event.stopPropagation(); setUnseenOpen((value) => !value); }}>
            <span className="body-orb-name">{unseenLabel(unseen.length)}</span>
          </button>;
        }
        const node = byId.get(orb.id);
        if (!node || node.kind === "entity") return null;
        const compact = bodyOrbIsCompact(orb.diameter) && !orb.nested;
        const slot = bodyNodeSlot(node);
        return <button type="button" key={node.id} className={`body-orb ${roleClass(node.role)} ${vitalityClass(node.vitality)} ${clarityClass(node)} ${orb.nested ? "body-orb-nested" : ""} ${compact ? "body-orb-compact" : ""} ${node.kind === "real_asset" ? "body-orb-home" : ""} ${slot !== "live" ? "body-orb-template" : ""} ${litClass(node.id, viewpoint)} ${reviewId === node.id || reviewWatch.has(node.id) ? "body-review-strain" : ""} ${error && zoom !== "documents" ? "body-read-failed" : ""}`} style={{ left: `${orb.x - orb.diameter / 2}px`, top: `${orb.y - orb.diameter / 2}px`, width: `${orb.diameter}px`, height: `${orb.diameter}px` }} aria-label={slot === "live" ? nodeLabel(node) : node.name} onMouseEnter={() => setHoverId(node.id)} onMouseLeave={() => setHoverId("")} onClick={(event) => { event.stopPropagation(); if (!empty && slot === "live") setFocusId(node.id); }}>
          <span className="body-orb-name">{slot === "live" ? shortName(node.name) : node.name}</span>
          {node.figure?.display && !(orb.nested && orb.diameter < 110 && !focusId) ? <span className="body-orb-figure">{node.figure.display}</span> : null}
          {!node.figure?.display && slot === "live" ? <span className="body-orb-ghost-label">{compact ? "No statement" : (node.inferredFrom || "Statement not in this vault")}</span> : null}
          {slot === "template" ? <span className="body-orb-ghost-label">Slot</span> : null}
          {node.ageCue ? <span className="body-orb-age">{node.ageCue}</span> : null}
          {viewpoint?.kind === "strain" && viewpoint.litIds.includes(node.id) && strainReason(node) ? <span className="body-orb-reason">{strainReason(node)}</span> : null}
        </button>;
      })}
      {evidence ? <EvidenceSheet link={evidence.link} figure={evidence.figure} page={evidence.page} preview={preview} left={sheetLeft} top={sheetTop} receipt={answer?.figures.find((item) => (evidence.figureId && item.id === evidence.figureId) || `${item.written} ${item.what}` === evidence.figure || item.written === evidence.figure) ?? null} onClose={() => onCloseEvidence?.()} onPage={(page) => onEvidencePage?.(page)} /> : null}
      <BodyCanvasLayer zoom={zoom} documents={documents} activity={activity} review={review} body={data} orbs={layout.orbs} connections={data.connections} intake={intake} documentsFailed={documentsFailed} documentsRetrying={documentsRetrying} documentsLoading={documentsLoading} error={error} onOpenSheet={(sheet) => onOpenSheet?.(sheet)} onRetryDocuments={onRetryDocuments} onOpenReview={onOpenReview} />
    </div>
    {answer?.locked ? <div className="financial-body-lock" style={lockShift ? { transform: `translateX(${lockShift}px)` } : undefined}>
      <p className="financial-body-lock-figure">{answer.locked}</p>
      {answer.support ? <p className="financial-body-lock-support">{answer.support}</p> : null}
      {answer.sources[0] ? <button type="button" className="text-button" onClick={() => onOpenSource?.(viewpoint?.anchorId || answer.sources[0].targetDocumentId, answer.sources[0], answer.locked)}>{answer.sources[0].label.trim() || "Open source"}</button> : null}
      {viewpoint?.kind === "reading" || answer.figures.some((figure) => figure.numerical || figure.receipts?.length) ? answer.figures.map((figure, index) => figure.source ? <button type="button" className="text-button" key={`${figure.id}-${index}`} onClick={() => onOpenSource?.(viewpoint?.anchorId || figure.source!.targetDocumentId, figure.source!, `${figure.written} ${figure.what}`, figure.id)}>{figure.written} {figure.what}</button> : <span key={`${figure.id}-${index}`}>{figure.written} {figure.what}</span>) : null}
      {explaining && answer.explanation ? <p className="financial-body-explain">{answer.explanation}</p> : null}
      {answer.premises.length ? <div aria-label="User-stated target">{answer.premises.map((item) => <p key={item.written}>{item.written}</p>)}</div> : null}
      {answer.assertions.length ? <div aria-label="Source assertions">{[...new Set(answer.assertions.map((item) => item.associationLabel && item.associationLabel !== item.association ? item.associationLabel : "Source record"))].map((label) => {
        const group = answer.assertions.filter((item) => (item.associationLabel && item.associationLabel !== item.association ? item.associationLabel : "Source record") === label || (label === "Source record" && item.association));
        const buckets = label === "Source record" ? [...new Set(group.map((item) => item.association || item.id))] : [label];
        return buckets.map((bucket) => {
          const rows = label === "Source record" ? group.filter((item) => (item.association || item.id) === bucket) : group;
          return <section role="region" aria-label={label} data-source-association={rows[0]?.association} key={`${label}-${bucket}`}>{rows.map((item) => <p key={item.id}>{item.written}{item.documentId ? <button type="button" className="text-button" onClick={() => onOpenSource?.(viewpoint?.anchorId || item.documentId, { targetDocumentId: item.documentId, label: item.associationLabel || "Source", relation: "attests", page: String(item.page) }, item.written)}>{`${item.associationLabel} · ${claimLabel(item.claim)} · page ${item.page} · ${item.documentId}`}</button> : null}<button type="button" className="text-button" onClick={() => item.documentId && onOpenSource?.(viewpoint?.anchorId || item.documentId, { targetDocumentId: item.documentId, label: "Saved source", relation: "attests", page: String(item.page) }, item.written)}>Open source · page {item.page}</button></p>)}</section>;
        });
      })}</div> : null}
    </div> : null}
    {focused && focused.kind !== "entity" ? <div className="financial-body-whisper"><p>{whisperLead(focused)}</p>{whisperSupport(focused) ? <p>{whisperSupport(focused)}</p> : null}{focused.figure?.docId ? <button type="button" className="text-button" onClick={() => onOpenSource?.(focused.id, { targetDocumentId: focused.figure!.docId, label: focused.figure!.filename || focused.figure!.docId, relation: "attests", page: "1" }, focused.figure!.display)}>Source {focused.figure.filename || focused.figure.docId}</button> : null}</div> : null}
    {focused?.kind === "entity" && focused.rollup?.netEquityDisplay ? <div className="financial-body-whisper"><p>{focused.name} · Equity {focused.rollup.netEquityDisplay}</p></div> : null}
    {declared.length ? <ul className="financial-body-absent">{declared.map((node) => <li key={node.id}>{spokenName(node.name)}</li>)}</ul> : null}
  </section>;
}
