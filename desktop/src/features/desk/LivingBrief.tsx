import { Figure } from "../../components/Figure";
import { groupAccounts } from "../../components/accountGroups";
import { netWorthEvidenceFigure, showCompactProof } from "../../surface/evidence";
import type { AccountLedgerData, AccountView, ActivityData, EvidenceLink, FeatureResult, OverviewData, ReviewData } from "../../surface/types";
import { EvidenceBadge } from "../../components/EvidenceBadge";
import { accountHue, hueClass } from "../../components/accountHue";
import { BriefAccounts } from "./BriefAccounts";
import { CoverageGrid } from "./CoverageGrid";

const ATTENTION_LIMIT = 4;

function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

function missingDisplay(account: AccountView) {
  return !account.display.trim();
}

export function LivingBrief({ result, reviewResult, activityResult, selectedAccount, showVerificationDetails, coverageByAccount, onOpenEvidence, onInspectAccount, onOpenNetWorth, onOpenGroup, onOpenCoverage, onNavigate, onAttach }: {
  result: FeatureResult<OverviewData>;
  reviewResult: FeatureResult<ReviewData>;
  activityResult: FeatureResult<ActivityData>;
  selectedAccount: string;
  showVerificationDetails: boolean;
  coverageByAccount: Readonly<Record<string, AccountLedgerData["coverage"] | null>>;
  onOpenEvidence: (link: EvidenceLink) => void;
  onInspectAccount: (accountId: string) => void;
  onOpenNetWorth: (figureId: string) => void;
  onOpenGroup: (label: string) => void;
  onOpenCoverage: (accountId: string, month: string) => void;
  onNavigate: (destination: "review" | "documents" | "activity" | "accounts") => void;
  onAttach: () => void;
}) {
  if (result.state !== "ready" && result.state !== "partial" && result.state !== "needs_input") return null;
  const data = result.data;
  const pictureBlocks = [
    ...data.picture.figures.map((figure) => ({ currency: figure.currency, figure, sentence: "" })),
    ...data.picture.withheld.map((kept) => ({ currency: kept.currency, figure: null, sentence: kept.sentence })),
  ].sort((first, second) => (first.currency < second.currency ? -1 : first.currency > second.currency ? 1 : 0));
  const groups = groupAccounts(data.accounts.map((account) => ({ kind: account.kind, account })));
  const reviewData = reviewResult.state === "ready" || reviewResult.state === "partial" || reviewResult.state === "needs_input" ? reviewResult.data : null;
  const activityData = activityResult.state === "ready" || activityResult.state === "partial" || activityResult.state === "needs_input" ? activityResult.data : null;
  const missingAccounts = data.accounts.filter(missingDisplay);
  const attention: Array<{ key: string; title: string; detail: string; action?: () => void }> = [];
  for (const left of data.picture.unplaced) attention.push({ key: `unplaced-${left.account}`, title: left.name, detail: left.sentence, action: () => onNavigate("accounts") });
  for (const account of missingAccounts) attention.push({ key: `missing-${account.id}`, title: "Balance unavailable", detail: account.coverage?.trim() || "This vault read did not supply a balance.", action: () => onInspectAccount(account.id) });
  if (reviewData && reviewData.actionableCount > 0) attention.push({ key: "review", title: reviewData.title, detail: reviewData.summary, action: () => onNavigate("review") });
  for (const movement of (activityData?.movements ?? []).slice(0, 3)) {
    attention.push({ key: `movement-${movement.id}`, title: movement.description || "No description was recorded for this movement.", detail: `${movement.date} · ${movement.display}`, action: () => onNavigate("activity") });
  }

  const issues = result.state === "partial" || result.state === "needs_input" ? result.issues : [];
  return <section className="living-brief" aria-labelledby="living-brief-title">
    {issues.map((issue) => <p className="picture-status" key={issue.code}>{issue.message}</p>)}
    <p className="living-brief-kicker" id="living-brief-title">Living brief</p>
    <div className="hero-grid">
      {pictureBlocks.length || data.picture.coverage.trim() ? <div className="hero-card">
        <div className="card-topline"><h2>Net worth</h2></div>
        {pictureBlocks.length ? <div className="picture-figures">{pictureBlocks.map((block) => (block.figure
          ? <div className="picture-figure" key={block.currency}>
            <Figure figure={netWorthEvidenceFigure(block.figure)} onOpenEvidence={onOpenNetWorth} className="hero-amount" />
            {block.figure.asOf ? <p className="picture-status">As of {block.figure.asOf}</p> : null}
            {showCompactProof(block.figure.proofPresentation, showVerificationDetails) ? <EvidenceBadge grade={block.figure.grade} label={block.figure.gradeLabel} description={block.figure.gradeDescription} /> : null}
          </div>
          : <div className="picture-figure picture-withheld" key={block.currency}><p className="picture-standing">{block.sentence}</p></div>))}</div>
          : <div className="picture-empty"><p className="picture-standing">{data.picture.coverage}</p></div>}
      </div> : null}
    </div>
    <BriefAccounts accounts={data.accounts} selectedAccount={selectedAccount} onOpenEvidence={onOpenEvidence} onInspectAccount={onInspectAccount} onNavigate={onNavigate} />
    <CoverageGrid accounts={data.accounts} coverageByAccount={coverageByAccount} readOn={data.picture.readOn} onAttach={onAttach} onOpenCovered={onOpenCoverage} />
    {groups.length ? <div className="account-type-strip" aria-label="Balances by account type">{groups.map((group) => {
      const missing = group.items.some(({ account }) => !account.display.trim() || account.grade === "unavailable");
      const hue = missing ? "missing" : accountHue(group.items[0]?.account.kind ?? "", group.items[0]?.account.display ?? "", group.items[0]?.account.grade ?? "", group.items[0]?.account.name ?? "");
      const older = group.items.filter(({ account }) => account.asOf.trim() && data.picture.readOn.trim() && account.asOf !== data.picture.readOn);
      return <button type="button" className="account-type-group account-type-group-button" key={group.label} onClick={() => onOpenGroup(group.label)}>
        <p className={`account-type-label ${hueClass(hue)}`}>{group.label}</p>
        {group.items.map(({ account }) => <div className="account-type-row" key={account.id}>
          <span className="account-type-name">{accountName(account)}</span>
          {account.display.trim()
            ? <span className="account-type-figure">{account.display}</span>
            : <span className={`account-type-figure ${hueClass("missing")}`}>Balance unavailable</span>}
        </div>)}
        {older.length ? <p className="picture-status">Some balances in this group are as of an earlier date.</p> : null}
      </button>;
    })}</div> : null}
    {attention.length ? <div className="brief-attention">
      <h2>Needs attention</h2>
      <ul className="brief-attention-list">{attention.slice(0, ATTENTION_LIMIT).map((item) => <li className="brief-attention-item" key={item.key}>
        <div className="brief-attention-copy"><strong>{item.title}</strong><span>{item.detail}</span></div>
        {item.action ? <button type="button" className="text-button" onClick={item.action}>Open</button> : null}
      </li>)}</ul>
    </div> : null}
  </section>;
}
