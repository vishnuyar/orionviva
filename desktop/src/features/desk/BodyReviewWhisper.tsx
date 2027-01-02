import type { BodyOrbPlace } from "../../surface/body-layout";

export function BodyReviewWhisper({
  question, actionLabel, orb, itemId, onOpen,
}: {
  question: string;
  actionLabel?: string;
  orb: BodyOrbPlace | null;
  itemId?: string;
  onOpen?: () => void;
}) {
  if (!question.trim()) return null;
  const left = orb ? orb.x : undefined;
  const top = orb ? orb.y + orb.diameter / 2 + 12 : undefined;
  return <div className={orb ? "body-review-whisper" : "body-review-whisper body-review-whisper-fallback"} id={itemId ? `review-item-${itemId}` : undefined} tabIndex={itemId ? -1 : undefined} style={orb ? { left: `${left}px`, top: `${top}px` } : undefined}>
    <p>{question}</p>
    {onOpen ? <button type="button" className="text-button" onClick={onOpen}>{actionLabel || "Answer question"}</button> : null}
  </div>;
}
