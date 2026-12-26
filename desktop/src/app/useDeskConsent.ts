import { useEffect, useRef, useState } from "react";
import { settlementCopy, type ConsentDecision, type ConsentRequest, type ConsentSettlement } from "../surface/consent";

type Pending = {
  request: ConsentRequest;
  approve: () => void;
  keepLocal?: () => void;
};

export function useDeskConsent() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [settlement, setSettlement] = useState<ConsentSettlement | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current !== null) globalThis.clearTimeout(timer.current); }, []);

  function clear() {
    if (timer.current !== null) globalThis.clearTimeout(timer.current);
    timer.current = null;
    setPending(null);
    setSettlement(null);
  }

  function ask(request: ConsentRequest, approve: () => void, keepLocal?: () => void) {
    if (timer.current !== null) globalThis.clearTimeout(timer.current);
    setSettlement(null);
    setPending({ request, approve, keepLocal });
  }

  function decide(decision: ConsentDecision) {
    const current = pendingRef.current;
    if (!current || settlement) return;
    const message = settlementCopy(current.request.kind, decision);
    setSettlement({ decision, message });
    if (decision === "approved") current.approve();
    if (decision === "kept_local") current.keepLocal?.();
    timer.current = globalThis.setTimeout(() => { clear(); }, 900);
  }

  return {
    request: pending?.request ?? null,
    settlement,
    ask,
    decide,
    clear,
    open: Boolean(pending),
  };
}
