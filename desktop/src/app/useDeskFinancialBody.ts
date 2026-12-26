import { useEffect, useRef, useState } from "react";
import type { FeatureResult, FinancialBodyData } from "../surface/types";

const ABSENT: FeatureResult<FinancialBodyData> = { state: "absent", reason: "not_read" };

export function useDeskFinancialBody(
  readFinancialBody: () => Promise<FeatureResult<FinancialBodyData>>,
  revision: string,
  enabled: boolean,
): FeatureResult<FinancialBodyData> {
  const [result, setResult] = useState<FeatureResult<FinancialBodyData>>(ABSENT);
  const readRef = useRef(readFinancialBody);
  readRef.current = readFinancialBody;
  useEffect(() => {
    let cancelled = false;
    if (!enabled) {
      setResult(ABSENT);
      return;
    }
    void readRef.current().then((next) => { if (!cancelled) setResult(next); });
    return () => { cancelled = true; };
  }, [enabled, revision]);
  return result;
}
