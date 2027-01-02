import { useEffect, useState } from "react";
import { bodyAnswerCopy, evidencePage, resolveViewpoint, type BodyAnswerCopy, type BodyViewpoint } from "../surface/body-viewpoint";
import type { AskActionState, ConversationData, DocumentPreview, DocumentPreviewReader, EvidenceLink, FeatureResult, FinancialBodyData, OverviewData } from "../surface/types";
import type { BodyEvidenceFocus } from "../surface/body-viewpoint";

export function useDeskViewpoint({
  question, ask, conversation, overview, body, previewReader,
}: {
  question: string;
  ask: AskActionState;
  conversation: FeatureResult<ConversationData>;
  overview: FeatureResult<OverviewData>;
  body: FeatureResult<FinancialBodyData>;
  previewReader?: DocumentPreviewReader;
}) {
  const [evidence, setEvidence] = useState<BodyEvidenceFocus | null>(null);
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const [explaining, setExplaining] = useState(false);
  const working = Boolean(question) && ask.state === "working" && ask.question === question;
  const settled = Boolean(question) && ((ask.state === "settled" && ask.question === question) || !working);
  const turnTag = ask.state === "settled" && ask.question === question ? ask.turn?.outcomeTag ?? "" : "";
  const viewpoint: BodyViewpoint | null = question ? resolveViewpoint(question, body, turnTag) : null;
  const answer: BodyAnswerCopy | null = question ? bodyAnswerCopy(question, ask, conversation, overview, body) : null;

  useEffect(() => {
    if (!question || working || !answer?.locked) {
      setExplaining(false);
      return undefined;
    }
    setExplaining(false);
    const frame = requestAnimationFrame(() => setExplaining(true));
    return () => cancelAnimationFrame(frame);
  }, [question, working, answer?.locked, settled]);

  useEffect(() => {
    let cancelled = false;
    if (!evidence || !previewReader || !evidence.link.targetDocumentId) {
      setPreview(null);
      return undefined;
    }
    setPreview(null);
    void previewReader(evidence.link.targetDocumentId, evidence.page).then((next) => { if (!cancelled) setPreview(next); }).catch(() => { if (!cancelled) setPreview({ status: "unavailable", reason: "original_unavailable" }); });
    return () => { cancelled = true; };
  }, [evidence, previewReader]);

  return {
    viewpoint,
    answer: working && !answer?.locked ? { locked: "Locking vault records…", support: "", explanation: "", sources: [], figures: [], assertions: [], premises: [], reasons: [], figureMissing: true } : answer,
    explaining: explaining && Boolean(answer?.explanation),
    evidence,
    preview,
    openSource(nodeId: string, link: EvidenceLink, figure: string, figureId = "") {
      setEvidence({ nodeId, link, figure, page: evidencePage(link.page), figureId });
    },
    setEvidencePage(page: number) {
      setEvidence((current) => current ? { ...current, page } : current);
    },
    closeEvidence() { setEvidence(null); setPreview(null); },
  };
}
