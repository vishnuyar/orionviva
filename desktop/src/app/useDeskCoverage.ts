import { useEffect, useRef, useState } from "react";
import type { AccountLedgerData, FeatureResult } from "../surface/types";

export type DeskCoverageMap = Readonly<Record<string, AccountLedgerData["coverage"] | null>>;

// Each account's coverage comes from that account's ledger read. A reply for a
// different account is left unread rather than painted onto this one.
export function useDeskCoverage(
  accountIds: readonly string[],
  readAccountLedger: (accountId: string) => Promise<FeatureResult<AccountLedgerData>>,
  revision: string,
): DeskCoverageMap {
  const [coverage, setCoverage] = useState<DeskCoverageMap>({});
  const readRef = useRef(readAccountLedger);
  readRef.current = readAccountLedger;
  const identity = accountIds.join("|");
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const next: Record<string, AccountLedgerData["coverage"] | null> = {};
      for (const accountId of accountIds) {
        const result = await readRef.current(accountId);
        if (cancelled) return;
        if ((result.state === "ready" || result.state === "partial" || result.state === "needs_input") && result.data.account.id === accountId) {
          next[accountId] = result.data.coverage;
        } else next[accountId] = null;
      }
      if (!cancelled) setCoverage(next);
    }
    if (!accountIds.length) {
      setCoverage({});
      return;
    }
    void load();
    return () => { cancelled = true; };
  }, [identity, revision]);
  return coverage;
}
