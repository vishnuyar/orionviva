import type { PaperSheet } from "../../surface/body-paper";

export function PaperRing({
  sheets, failed, retrying, loading, onOpen, onRetry,
}: {
  sheets: readonly PaperSheet[];
  failed: boolean;
  retrying: boolean;
  loading?: boolean;
  onOpen: (sheet: PaperSheet) => void;
  onRetry?: () => void;
}) {
  if (failed) {
    return <div className="body-paper-ring body-paper-ring-failed">
      <p role="status">Documents could not be read.</p>
      {onRetry ? <button type="button" className="text-button" aria-disabled={retrying} onClick={() => { if (!retrying) onRetry(); }}>Retry</button> : null}
    </div>;
  }
  if (loading) return <div className="body-paper-ring body-paper-ring-empty"><p>Reading statements.</p></div>;
  if (!sheets.length) return <div className="body-paper-ring body-paper-ring-empty"><p>No statements in this vault.</p></div>;

  return <div className="body-paper-ring" aria-label="Statements">
    {sheets.map((sheet, index) => {
      const angle = (Math.PI * 2 * index) / sheets.length - Math.PI / 2;
      const left = 50 + Math.cos(angle) * 43;
      const top = 50 + Math.sin(angle) * 40;
      const label = [sheet.filename, sheet.issuer, sheet.period].filter(Boolean).join(" · ");
      return <button type="button" key={sheet.id} className={sheet.parked ? "body-paper-sheet body-paper-sheet-parked" : "body-paper-sheet"} style={{ left: `${left}%`, top: `${top}%` }} aria-label={label} onClick={() => onOpen(sheet)}>
        <span className="body-paper-issuer">{sheet.issuer}</span>
        {sheet.period ? <span className="body-paper-period">{sheet.period}</span> : null}
        {sheet.parked ? <span className="body-paper-parked">Saved. No reader chosen.</span> : null}
      </button>;
    })}
  </div>;
}
