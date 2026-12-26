import type { EphemeralEvidence, EphemeralInspect } from "../../surface/ephemeral";
import { missingAsOfCopy } from "../../surface/ephemeral";
import type { EvidenceLink } from "../../surface/types";

function RowList({ label, rows }: { label: string; rows: EphemeralEvidence["accounts"] }) {
  if (!rows.length) return null;
  return <div className="ephemeral-block">
    <p className="ephemeral-kicker">{label}</p>
    <ul className="ephemeral-rows">{rows.map((row) => <li className="ephemeral-row" key={row.key}>
      <span className="ephemeral-row-label">{row.label}</span>
      <span className={row.missing ? "ephemeral-row-value hue-missing" : "ephemeral-row-value"}>{row.value}</span>
    </li>)}</ul>
  </div>;
}

export function EphemeralSurface({ evidence, onDismiss, onInspect, onOpenSource }: {
  evidence: EphemeralEvidence;
  onDismiss: () => void;
  onInspect: (destination: EphemeralInspect) => void;
  onOpenSource: (link: EvidenceLink) => void;
}) {
  const placement = evidence.placement === "horizon" ? "ephemeral-surface ephemeral-surface-horizon" : "ephemeral-surface";
  return <section className={placement} role="region" aria-labelledby="ephemeral-surface-title">
    <div className="ephemeral-topline">
      <h2 id="ephemeral-surface-title">{evidence.title}</h2>
      <button type="button" className="text-button ephemeral-close" onClick={onDismiss}>Close</button>
    </div>
    {evidence.figure ? <p className={evidence.figureMissing ? "ephemeral-figure hue-missing" : "ephemeral-figure"}>{evidence.figure}</p> : null}
    {evidence.asOf.trim() ? <p className="picture-status">As of {evidence.asOf}</p> : evidence.placement === "desk" && evidence.figure ? <p className="picture-status">{missingAsOfCopy()}</p> : null}
    {evidence.gradeLabel.trim() ? <p className="picture-status">{evidence.gradeLabel}</p> : null}
    {evidence.status.trim() && evidence.status !== evidence.gradeLabel ? <p className="picture-status">{evidence.status}</p> : null}
    <RowList label="Accounts" rows={evidence.accounts} />
    <RowList label="Statement entries" rows={evidence.entries} />
    {evidence.sources.length ? <div className="ephemeral-block">
      <p className="ephemeral-kicker">Sources</p>
      <ul className="ephemeral-rows">{evidence.sources.map((link) => <li className="ephemeral-row" key={`${link.targetDocumentId}-${link.label}-${link.page}`}>
        <button type="button" className="text-button" onClick={() => onOpenSource(link)}>{link.label.trim() || "Open source"}</button>
      </li>)}</ul>
    </div> : null}
    {evidence.notes.length ? <ul className="ephemeral-notes">{evidence.notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
    {evidence.inspect ? <div className="ephemeral-footer"><button type="button" className="text-button ephemeral-inspect" onClick={() => onInspect(evidence.inspect!)}>{evidence.inspectLabel}</button></div> : null}
  </section>;
}
