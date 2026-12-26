import { useEffect, useRef, useState } from "react";
import { accountGroupLabel } from "../components/accountGroups";
import { accountEvidence, answerEvidence, coverageEvidence, groupEvidence, netWorthEvidence, type EphemeralEvidence, type EphemeralFocus, type SynthesisPhase } from "../surface/ephemeral";
import type { AccountLedgerData, AccountView, ActivityData, AskActionState, ConversationData, FeatureResult, OverviewData } from "../surface/types";

function overviewData(result: FeatureResult<OverviewData>): OverviewData | null {
  return result.state === "ready" || result.state === "partial" || result.state === "needs_input" ? result.data : null;
}

function membersFor(overview: OverviewData, label: string) {
  const members: AccountView[] = [];
  for (const account of overview.accounts) if (accountGroupLabel(account.kind) === label) members.push(account);
  return members;
}

export function useDeskEphemeral({
  overview, activity, conversation, ask, readAccountLedger, revision, modelConnected,
}: {
  overview: FeatureResult<OverviewData>;
  activity: FeatureResult<ActivityData>;
  conversation: FeatureResult<ConversationData>;
  ask: AskActionState;
  readAccountLedger: (accountId: string) => Promise<FeatureResult<AccountLedgerData>>;
  revision: string;
  modelConnected: boolean;
}) {
  const [focus, setFocus] = useState<EphemeralFocus | null>(null);
  const [ledger, setLedger] = useState<FeatureResult<AccountLedgerData> | null>(null);
  const [answerPhase, setAnswerPhase] = useState<SynthesisPhase>("settled");
  const readRef = useRef(readAccountLedger);
  readRef.current = readAccountLedger;
  const accountId = focus?.kind === "account" || focus?.kind === "coverage" ? focus.accountId : "";

  useEffect(() => {
    let cancelled = false;
    if (!accountId) {
      setLedger(null);
      return;
    }
    void readRef.current(accountId).then((result) => { if (!cancelled) setLedger(result); });
    return () => { cancelled = true; };
  }, [accountId, revision]);

  useEffect(() => {
    if (focus?.kind !== "answer") {
      setAnswerPhase("settled");
      return undefined;
    }
    const working = ask.state === "working" && ask.question === focus.question;
    if (!working) {
      setAnswerPhase("settled");
      return undefined;
    }
    setAnswerPhase("locking");
    const frame = requestAnimationFrame(() => setAnswerPhase("explaining"));
    return () => cancelAnimationFrame(frame);
  }, [focus, ask]);

  useEffect(() => {
    if (!focus) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setFocus(null); } };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".ephemeral-surface, .horizon-intake, .account-card, .hero-amount, .account-type-group, .coverage-cell, .figure-trigger, .text-button")) return;
      setFocus(null);
    };
    globalThis.addEventListener("keydown", onKey);
    globalThis.addEventListener("pointerdown", onPointer);
    return () => {
      globalThis.removeEventListener("keydown", onKey);
      globalThis.removeEventListener("pointerdown", onPointer);
    };
  }, [focus]);

  const data = overviewData(overview);
  let evidence: EphemeralEvidence | null = null;
  if (focus && data) {
    if (focus.kind === "net_worth") evidence = netWorthEvidence(data, focus.figureId);
    else if (focus.kind === "group") evidence = groupEvidence(data, focus.label, membersFor(data, focus.label));
    else if (focus.kind === "account") evidence = accountEvidence(data, focus.accountId, ledger, activity);
    else if (focus.kind === "coverage") evidence = coverageEvidence(data, focus.accountId, focus.month, ledger, activity);
  }
  if (focus?.kind === "answer") evidence = answerEvidence(focus.question, ask, conversation, overview, answerPhase, modelConnected);

  return {
    focus,
    evidence,
    open(next: EphemeralFocus) { setFocus(next); },
    dismiss() { setFocus(null); },
  };
}
