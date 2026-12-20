import { AccountingReports, type AccountingReader } from "../../components/AccountingReports";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { identifiedRows, resolveStableSelection } from "../../app/selection";
import { groupAccounts } from "../../components/accountGroups";
import { EvidenceBadge } from "../../components/EvidenceBadge";
import { Figure } from "../../components/Figure";
import { PanelStateView } from "../../components/PanelStateView";
import { ProofMarks } from "../../components/ProofMarks";
import { ProofLinks } from "../../components/ProofLinks";
import { ProofCaveats, ProofQualifications } from "../../components/ProofCaveats";
import { accountEvidenceFigure, currentPeriodEvidenceFigure, netWorthEvidenceFigure, showCompactProof } from "../../surface/evidence";
import type { AccountView, ActionResult, ActivityData, ConversationData, Destination, EvidenceLink, FeatureResult, OverviewData, ReviewData, SpendingBreakdownData, SpendingRequest } from "../../surface/types";
import { SpendingBreakdown } from "../../components/SpendingBreakdown";
import { channelPresentation } from "../../components/actionChannel";
import { accountHue, hueClass } from "../../components/accountHue";

// How much of what moved stands beside the picture. The rest is one click
// away, on the screen that is about it.
const RECENT_SIGNALS = 3;
const EMPTY_UTILITY = { state: "absent" as const, obligations: [], findings: [], findingCount: 0 };
const EMPTY_CURRENT_PERIOD = { state: "absent" as const, title: "", kicker: "", horizonStart: "", horizonEnd: "", slices: [], exclusions: [], refusal: "" };
const NO_SPENDING_READER = async (): Promise<FeatureResult<SpendingBreakdownData>> => ({ state: "unavailable", reason: "not_served" });

// Shared copy for fields an Overview read did not supply.
function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

function accountKind(account: AccountView) {
  return account.kind.trim() ? account.kind : "Account type unavailable";
}

function findingCue(kind: string): string {
  if (kind === "fee_observed") return "Fee";
  if (kind === "amount_changed") return "Amount changed";
  if (kind === "recurring_obligation") return "Recurring";
  if (kind === "possible_duplicate") return "Possible duplicate";
  if (kind === "expected_outflow_missing") return "Expected charge missing";
  if (kind === "income_interrupted") return "Income interrupted";
  return "Noted";
}


export function Overview({ result, reviewResult = { state: "absent", reason: "not_read" }, activityResult, readSpendingBreakdown = NO_SPENDING_READER, selectedAccount, showVerificationDetails, onNavigate, onOpenEvidence, onOpenFigure, onInspectDocument = () => undefined, onInspectAccount = () => undefined, onAskViva = null, onSetAsideFinding = null, settingAsideFindingId = "", findingReceipt = null, onExploreSample, openingSample = false, onOpenSpendingCategory = null, accountingReader, hideLeadBrief = false }: { result: FeatureResult<OverviewData>; reviewResult?: FeatureResult<ReviewData>; conversationResult?: FeatureResult<ConversationData>; activityResult: FeatureResult<ActivityData>; readSpendingBreakdown?: (request: SpendingRequest) => Promise<FeatureResult<SpendingBreakdownData>>; selectedAccount: string; showVerificationDetails: boolean; onOpenReviewQuestion?: (id: string) => void; onNavigate: (destination: Destination) => void; onOpenEvidence: (link: EvidenceLink) => void; onOpenFigure: (figureId: string) => void; onInspectDocument?: (documentId: string) => void; onInspectAccount?: (accountId: string) => void; onAskViva?: (() => void) | null; onSetAsideFinding?: ((findingId: string) => void) | null; settingAsideFindingId?: string; findingReceipt?: { findingId: string; result: ActionResult } | null; onExploreSample: () => void; openingSample?: boolean; onOpenSpendingCategory?: ((label: string) => void) | null; accountingReader?: AccountingReader; hideLeadBrief?: boolean }) {
  const reviewData = reviewResult.state === "ready" || reviewResult.state === "partial" || reviewResult.state === "needs_input" ? reviewResult.data : null;
  const activityData = activityResult.state === "ready" || activityResult.state === "partial" || activityResult.state === "needs_input" ? activityResult.data : null;
  // A few, not all. The whole list lives on the screen that is about it, and a
  // second full list here would be a second place a person had to check.
  const recent = (activityData?.movements ?? []).slice(0, RECENT_SIGNALS);
  const activitySentence = activityData?.sentence ?? "";
  return <PanelStateView result={result} copy={{ partial: "Some financial-picture details are unavailable. Available details are shown below.", needsInput: "Some parts of the financial picture need more information. Available details are shown below.", unavailable: { title: "Financial picture unavailable", detail: "The financial picture is not available in this build." }, failed: { title: "Financial picture could not be read", detail: "The financial picture could not be read. The private vault is still open." } }}>{(data) => {
    const accountSelection = resolveStableSelection(data.accounts, selectedAccount);
    const utility = data.utility ?? EMPTY_UTILITY;
    const currentPeriod = data.currentPeriod ?? EMPTY_CURRENT_PERIOD;
    const placedCurrentPeriodExclusions = new Set(currentPeriod.slices.flatMap(
      (slice) => slice.exclusions.map((item) => `${item.kind}:${item.identity}:${item.reason}:${item.currency}`)));
    const boundaryExclusions = currentPeriod.exclusions.filter(
      (item) => !placedCurrentPeriodExclusions.has(`${item.kind}:${item.identity}:${item.reason}:${item.currency}`));
    // The figures the read stood behind and the currencies it kept back, in one
    // order. Two lists each in currency order, concatenated, is not one list in
    // currency order, and the place a missing total would have been is the cue
    // that it is missing.
    const pictureBlocks = [
      ...data.picture.figures.map((figure) => ({ currency: figure.currency, figure, sentence: "" })),
      ...data.picture.withheld.map((kept) => ({ currency: kept.currency, figure: null, sentence: kept.sentence })),
    ].sort((first, second) => (first.currency < second.currency ? -1 : first.currency > second.currency ? 1 : 0));
    // What the picture says where a number would have been, when it has no
    // number to put there.
    const pictureStanding = data.picture.coverage;
    const accountRows = identifiedRows(data.accounts, "overview-accounts");
    const accountIssues = accountRows.filter((row) => row.state !== "ready");
    const accountGroups = groupAccounts(accountRows.flatMap((row) => row.state === "ready" ? [{ kind: row.item.kind, row }] : []));
    return <>
      {hideLeadBrief ? null : <section className="hero-grid">
        {pictureBlocks.length || pictureStanding.trim() ? <div className="hero-card">
          <div className="card-topline"><h2>Net worth</h2></div>
          {/* One block per currency, in currency order, whether the read stood
              behind that currency or kept it back. A currency kept back takes
              the place its figure would have taken and the weight its figure
              would have carried: a refusal at the end of the list, in the size
              of a footnote, reads as a note about the total above it. */}
          {pictureBlocks.length ? <div className="picture-figures">{pictureBlocks.map((block) => (block.figure
            ? <div className="picture-figure" key={block.currency}>
              <Figure figure={netWorthEvidenceFigure(block.figure)} onOpenEvidence={onOpenFigure} className="hero-amount" />
              {block.figure.asOf ? <p className="picture-status">As of {block.figure.asOf}</p> : null}
              {showCompactProof(block.figure.proofPresentation, showVerificationDetails) ? <EvidenceBadge grade={block.figure.grade} label={block.figure.gradeLabel} description={block.figure.gradeDescription} /> : null}
              <ProofMarks proof={block.figure.proofPresentation} show={showCompactProof(block.figure.proofPresentation, showVerificationDetails)} />
              {showCompactProof(block.figure.proofPresentation, showVerificationDetails) ? <span className="visually-hidden">{block.figure.gradeDescription}</span> : null}
              <div className="visually-hidden">
                <ProofQualifications proof={block.figure.proofPresentation} alreadyRendered={[block.figure.gradeDescription, block.figure.gradeLabel, ...block.figure.caveats, ...block.figure.coverage]} />
                <ProofCaveats caveats={block.figure.caveats} />
                {block.figure.coverage.map((sentence, line) => <p className="picture-citation" key={`${block.currency}-${line}`}>{sentence}</p>)}
              </div>
              {/* The way in to this figure's evidence, last, where every other
                  figure on this screen puts one. Its words are the read's own,
                  and where the read wrote none there is no row: a control this
                  side had to name would be this side writing what a person
                  reads, and a refusal is the honest answer to that. */}
              {block.figure.evidenceLabel ? <div className="proof-links"><button type="button" className="proof-link" aria-haspopup="dialog" aria-controls="figure-evidence-drawer" onClick={() => onOpenFigure(netWorthEvidenceFigure(block.figure).id)}>{block.figure.evidenceLabel}</button></div> : null}
            </div>
            : <div className="picture-figure picture-withheld" key={block.currency}><p className="picture-standing">{block.sentence}</p></div>))}</div>
            // With nothing to stand behind and nothing kept back, the panel
            // still renders and says so where the number would have been. A
            // blank card says nothing at all, and a person who saw a total
            // yesterday reads that as the product being broken, which is worse
            // and less true than what actually happened. This is the answer,
            // not a thing that went missing, so it is not dressed as one.
            // A sentence, where there is one. Where the read wrote none and
            // stood behind nothing and kept nothing back, the panel does not
            // render: a card holding a heading and nothing else is not
            // silence, it says something is missing or on its way, and that
            // is a claim and a false one. Three declared conditions, and
            // nothing reads a string to choose between them.
            : <div className="picture-empty"><p className="picture-standing">{pictureStanding}</p></div>}
          {data.picture.figures.length && pictureStanding.trim() ? <p className="picture-status">{pictureStanding}</p> : null}
          {data.picture.unplaced.length ? <ul className="picture-unplaced">{data.picture.unplaced.map((left) => <li key={left.account}><strong>{left.name}</strong><span>{left.sentence}</span></li>)}</ul> : null}
        </div> : null}
      </section>}
      {reviewData ? <section className="overview-review-summary" aria-labelledby="overview-review-title"><div><span>Review status</span><h2 id="overview-review-title">{reviewData.title}</h2><p>{reviewData.summary}</p>{reviewResult.state === "partial" || reviewResult.state === "needs_input" ? <small>Some review items could not be loaded. Open Review to see the available items and details.</small> : null}</div><button type="button" className="secondary-button" onClick={() => onNavigate("review")}>Open Review <ArrowUpRight className="action-icon" /></button></section> : reviewResult.state === "failed" || reviewResult.state === "unavailable" ? <section className="overview-review-summary" aria-labelledby="overview-review-title"><div><h2 id="overview-review-title">Review unavailable</h2><p>Review items could not be loaded. Your financial picture is still available.</p></div><button type="button" className="secondary-button" onClick={() => onNavigate("review")}>Open Review <ArrowUpRight className="action-icon" /></button></section> : null}
      <div className="overview-board">
      <section className="section-block overview-card"><div className="section-heading"><div><div className="section-kicker">Balances</div><h2>Accounts</h2></div><button type="button" className="text-button" onClick={() => onNavigate("accounts")}>Open accounts <ArrowUpRight className="action-icon" /></button></div>
        {accountSelection.state === "ready" ? <div className="coverage-account"><button type="button" className="coverage-account-title" onClick={() => onNavigate("accounts")}>{accountName(accountSelection.item)}</button><div className="coverage-account-meta"><span>{accountKind(accountSelection.item)}</span><ProofMarks proof={accountSelection.item.proofPresentation} show={showCompactProof(accountSelection.item.proofPresentation, showVerificationDetails)} />{accountSelection.item.asOf ? <span>{accountSelection.item.asOf}</span> : null}</div><div className="visually-hidden">{accountSelection.item.coverage ? <p>{accountSelection.item.coverage}</p> : null}<ProofQualifications proof={accountSelection.item.proofPresentation} alreadyRendered={[accountSelection.item.gradeLabel, accountSelection.item.coverage ?? "", ...(accountSelection.item.caveats ?? [])]} /><ProofCaveats caveats={accountSelection.item.caveats ?? []} /></div></div> : null}
        {!data.accounts.length ? <div className="empty-state"><strong>No accounts yet</strong><span>Add a statement to see balances here.</span><button type="button" className="secondary-button" aria-disabled={openingSample} aria-describedby={openingSample ? "vault-opening-from-overview" : undefined} onClick={() => { if (!openingSample) onExploreSample(); }}>{openingSample ? "Opening sample vault…" : "Open the sample vault"}</button>{openingSample ? <span className="action-explanation" id="vault-opening-from-overview">Opening sample data. Your financial picture will appear when it is ready.</span> : null}</div> : null}
        {accountIssues.map((row) => row.state === "missing_identity" ? <div className="account-card identity-state" key={row.key}><strong>Account identity unavailable</strong><span>One or more accounts have no stable account ID. They cannot be selected or opened as evidence.</span></div> : row.state === "conflicted_identity" ? <div className="account-card identity-state" key={row.key}><strong>Account identity conflicted</strong><span>More than one account uses this account ID. The interface will not choose between them or open their evidence.</span><small>Account ID: {row.id}</small></div> : null)}
        {accountGroups.map((group) => <div className="account-group" key={group.label}><h3 className="account-group-label">{group.label}</h3><div className="account-grid">{group.items.map(({ row }) => {
          if (row.state !== "ready") return null;
          const account = row.item;
          const pressed = accountSelection.state === "ready" && accountSelection.item.id === account.id;
          return <div className={`${pressed ? "account-card active" : "account-card"} ${hueClass(accountHue(account.kind, account.display, account.grade))}`} key={row.key}><button data-overview-account-id={account.id} type="button" className="account-card-button" aria-pressed={pressed} onClick={() => onInspectAccount(account.id)}><div className="account-icon">{account.name.trim().slice(0, 1) || "?"}</div><div className="account-copy"><div className="account-name">{accountName(account)}</div><div className="account-kind">{accountKind(account)}{account.asOf ? ` · ${account.asOf}` : ""}</div><ProofMarks proof={account.proofPresentation} show={showCompactProof(account.proofPresentation, showVerificationDetails)} />{showCompactProof(account.proofPresentation, showVerificationDetails) ? <div className="visually-hidden account-note compact-proof"><span className={`mini-dot ${account.grade}`} />{account.gradeLabel}{account.note ? ` · ${account.note}` : ""}</div> : null}</div></button><Figure figure={accountEvidenceFigure(account)} onOpenEvidence={onOpenFigure} className="account-amount" /><div className="visually-hidden"><ProofQualifications proof={account.proofPresentation} alreadyRendered={[account.gradeLabel, account.note ?? "", ...(account.caveats ?? [])]} /><ProofCaveats caveats={account.caveats ?? []} /></div>{account.coverage ? <p className="picture-status">{account.coverage}</p> : null}<ProofLinks label="View source" links={account.evidenceLinks} onOpen={onOpenEvidence} /></div>;
        })}</div></div>)}
        <button type="button" className="text-button" onClick={() => onNavigate("documents")}>See statement status <ArrowUpRight className="action-icon" /></button>
      </section>
      <SpendingBreakdown read={readSpendingBreakdown} onOpenCategory={onOpenSpendingCategory} />
      {utility.state === "ready" && (utility.obligations.length || utility.findings.length) ? <section className="section-block overview-card overview-span ledger-card" aria-labelledby="upcoming-title"><div className="section-heading"><div><div className="section-kicker">From your statements</div><h2 id="upcoming-title">Recurring & fees</h2></div></div>
        {utility.obligations.length ? <ul className="ledger-list">{utility.obligations.map((obligation) => <li key={obligation.id}><strong>{obligation.subject}</strong><span>{obligation.cadence}</span><span>{obligation.amountDisplay}</span><span className="visually-hidden">{obligation.headline}</span><span className="visually-hidden">{obligation.explanation}</span><span className="visually-hidden">{obligation.coverage}</span>{obligation.caveats.map((caveat) => <small key={caveat}>{caveat}</small>)}<span className="ledger-actions">{obligation.actions.includes("inspect") && obligation.evidenceIds[0] ? <button type="button" className="secondary-button" onClick={() => onInspectDocument(obligation.evidenceIds[0])}>Inspect</button> : null}{obligation.actions.includes("ask_viva") && onAskViva ? <button type="button" className="text-button" onClick={onAskViva}>Ask Viva</button> : null}</span></li>)}</ul> : null}
        {utility.findings.length ? <div className="finding-block"><div className="section-heading utility-subheading"><h3 id="overview-findings-title">Quiet findings</h3>{utility.findingCount > utility.findings.length ? <span>{utility.findingCount - utility.findings.length} more held back</span> : null}</div><ul className="ledger-list">{utility.findings.map((finding) => { const working = settingAsideFindingId === finding.id; const receipt = findingReceipt?.findingId === finding.id && findingReceipt.result.state !== "settled" ? channelPresentation(findingReceipt.result) : null; return <li key={finding.id}><strong>{finding.subject}</strong><span>{findingCue(finding.kind)}</span><span>{finding.amountDisplay}</span><span className="visually-hidden">{finding.headline}</span><span className="visually-hidden">{finding.explanation}</span><span className="visually-hidden">{finding.coverage}</span>{receipt ? <div className="unavailable-callout" role="status"><strong>{receipt.title}</strong><span>{receipt.detail}</span></div> : null}<span className="ledger-actions">{finding.actions.includes("inspect") && finding.evidenceIds[0] ? <button type="button" className="secondary-button" onClick={() => onInspectDocument(finding.evidenceIds[0])}>Inspect</button> : null}{finding.actions.includes("ask_viva") && onAskViva ? <button type="button" className="text-button" onClick={onAskViva}>Ask Viva</button> : null}{finding.actions.includes("set_aside") && onSetAsideFinding ? <button type="button" className="text-button" aria-disabled={working} onClick={() => onSetAsideFinding(finding.id)}>{working ? "Setting aside…" : "Set aside"}</button> : null}</span></li>; })}</ul></div> : null}
      </section> : null}
      </div>
      {currentPeriod.state !== "absent" ? <section className="section-block current-period-section" aria-labelledby="current-period-title"><div className="section-heading"><div><div className="section-kicker">{currentPeriod.kicker}</div><h2 id="current-period-title">{currentPeriod.title}</h2></div></div>
        {currentPeriod.state === "refused" ? <div className="empty-state"><strong>{currentPeriod.refusal}</strong>{currentPeriod.exclusions.map((item) => <span key={`${item.kind}:${item.identity}`}><b>{item.identity}</b> {item.sentence}</span>)}</div> : <><div className="current-period-grid">{currentPeriod.slices.map((slice) => { const headingId = `${slice.id}-headline`; const accounts = slice.accountIds.map((id) => data.accounts.find((account) => account.id === id)).filter((account): account is AccountView => account !== undefined); return <article className="current-period-card" aria-labelledby={headingId} key={slice.id}><div className="current-period-summary"><div><h3 id={headingId}>{slice.headline}</h3><p>{slice.explanation}</p></div><div className="current-period-figure"><Figure figure={currentPeriodEvidenceFigure(slice)} onOpenEvidence={onOpenFigure} className="current-period-amount" />{showCompactProof(slice.proofPresentation, showVerificationDetails) ? <EvidenceBadge grade={slice.grade} label={slice.gradeLabel} description={slice.gradeDescription} /> : null}</div></div><ProofMarks proof={slice.proofPresentation} show={showCompactProof(slice.proofPresentation, showVerificationDetails)} /><div className="visually-hidden"><ProofQualifications proof={slice.proofPresentation} alreadyRendered={[slice.gradeDescription, ...slice.caveats]} /></div><p className="current-period-coverage">{slice.coverage}</p><details className="current-period-more"><summary>How this range is built</summary><ol className="current-period-series" aria-label={`${slice.currency} projected balance series`}>{slice.series.map((point, index) => <li key={`${slice.id}-${point.date}-${point.kind}-${index}`}><div><span>{point.date}</span><strong>{point.subject}</strong></div><span>{point.balanceDisplay}</span><small>{point.tooltip}</small></li>)}</ol><div className="current-period-notes"><div><strong>Assumptions</strong>{slice.assumptions.map((assumption) => <small key={assumption}>{assumption}</small>)}</div><div><strong>Boundaries</strong>{slice.caveats.map((caveat) => <small key={caveat}>{caveat}</small>)}</div></div></details>{accounts.length ? <div className="proof-links"><span className="proof-links-label">Accounts behind this figure</span>{accounts.map((account) => <button className="proof-link" type="button" key={account.id} onClick={() => onInspectAccount(account.id)}>{accountName(account)}</button>)}</div> : null}</article>; })}</div>{boundaryExclusions.length ? <div className="current-period-notes"><div><strong>Boundaries</strong>{boundaryExclusions.map((item) => <small key={`${item.kind}:${item.identity}:${item.reason}`}><b>{item.identity}</b> {item.sentence}</small>)}</div></div> : null}</>}
      </section> : null}
      {data.accounting ? <AccountingReports report={data.accounting} accountingReader={accountingReader} onInspectDocument={onInspectDocument} /> : null}
      <p className="picture-footer">Open any amount to see the record behind it.</p>
      {/* The tail of what moved, read off the activity surface rather than
          off the picture. It used to be a field on the overview read that only
          the fixture demo ever filled, so on every real vault this block said
          "Activity unavailable" — a sentence about a connection rather than
          about a vault, and false in both. The rows here are the same rows the
          activity screen shows, cut to a few. */}
      <section className="section-block"><div className="section-heading"><div><div className="section-kicker">Latest entries</div><h2>Recent transactions</h2></div><button type="button" className="text-button" onClick={() => onNavigate("activity")}>Open transactions <ArrowUpRight className="action-icon" /></button></div><div className="signal-list">{recent.length ? recent.map((movement) => <div className="signal-row" key={movement.id}><div className={`signal-icon ${movement.direction === "in" ? "inflow" : "outflow"}`} aria-hidden="true">{movement.direction === "in" ? <ArrowDownLeft className="signal-direction-icon" /> : <ArrowUpRight className="signal-direction-icon" />}</div><div className="signal-copy"><strong>{movement.description || "No description was recorded for this movement."}</strong><span>{movement.date} · {movement.account}</span></div><div className="signal-value"><strong>{movement.display}</strong><small>{movement.direction === "in" ? "in" : "out"}</small></div></div>)
        : <div className="empty-state"><strong>No recent transactions</strong><span>{activitySentence || "Transactions are not available beside this picture."}</span></div>}</div></section>
    </>;
  }}</PanelStateView>;
}
