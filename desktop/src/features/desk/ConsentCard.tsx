import { useEffect, useRef } from "react";
import type { ConsentDecision, ConsentRequest, ConsentSettlement } from "../../surface/consent";

export function ConsentCard({
  request, settlement, onDecide,
}: {
  request: ConsentRequest;
  settlement: ConsentSettlement | null;
  onDecide: (decision: ConsentDecision) => void;
}) {
  const approveRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    approveRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || settlement) return;
      event.preventDefault();
      onDecide("declined");
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [onDecide, settlement]);

  return <section className="consent-card" role="region" aria-labelledby="consent-card-title">
    <h2 id="consent-card-title">{request.title}</h2>
    <p className="consent-lead">{request.lead}</p>
    <dl className="consent-facts">{request.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
    {request.leaves.length ? <div className="consent-scope">
      <p className="consent-kicker">Would leave this computer</p>
      <ul>{request.leaves.map((item) => <li key={item}>{item}</li>)}</ul>
    </div> : null}
    <div className="consent-scope">
      <p className="consent-kicker">Stays on this computer</p>
      <ul>{request.staysLocal.map((item) => <li key={item}>{item}</li>)}</ul>
    </div>
    {settlement ? <p className="consent-settled" role="status">{settlement.message}</p> : <div className="consent-actions">
      <button ref={approveRef} className="consent-approve text-button" type="button" onClick={() => onDecide("approved")}>{request.approveLabel}</button>
      {request.keepLocalLabel ? <button className="consent-keep text-button" type="button" onClick={() => onDecide("kept_local")}>{request.keepLocalLabel}</button> : null}
      <button className="consent-decline text-button" type="button" onClick={() => onDecide("declined")}>{request.declineLabel}</button>
    </div>}
  </section>;
}
