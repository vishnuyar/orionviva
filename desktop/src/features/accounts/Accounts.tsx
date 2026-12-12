import { groupAccounts } from "../../components/accountGroups";
import { Figure } from "../../components/Figure";
import { PanelStateView } from "../../components/PanelStateView";
import { ProofMarks } from "../../components/ProofMarks";
import { ProofLinks } from "../../components/ProofLinks";
import { ProofCaveats, ProofQualifications } from "../../components/ProofCaveats";
import { identifiedRows, resolveStableSelection, type StableSelection } from "../../app/selection";
import { accountEvidenceFigure, showCompactProof } from "../../surface/evidence";
import type { AccountView, EvidenceLink, FeatureResult, OverviewData } from "../../surface/types";
import { useRef } from "react";

function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

function accountKind(account: AccountView) {
  return account.kind.trim() ? account.kind : "Account type unavailable";
}

function AccountDetail({ selection, showVerificationDetails, onOpenEvidence, onOpenFigure }: { selection: StableSelection<AccountView>; showVerificationDetails: boolean; onOpenEvidence: (link: EvidenceLink) => void; onOpenFigure: (figureId: string) => void }) {
  if (selection.state === "ready") {
    const account = selection.item;
    const figure = accountEvidenceFigure(account);
    const showProof = showCompactProof(account.proofPresentation, showVerificationDetails);
    return <aside className="detail-panel" aria-labelledby="selected-account-title"><div className="detail-panel-label">Selected account</div><h3 id="selected-account-title" tabIndex={-1}>{accountName(account)}</h3><Figure figure={figure} onOpenEvidence={onOpenFigure} className="selected-account-figure" /><div className="detail-panel-grid"><div><span>Account type</span><strong>{accountKind(account)}</strong></div>{showProof ? <div className="compact-proof"><span>Grade</span><strong>{figure.grade.label}</strong></div> : null}<div><span>As of</span><strong>{account.asOf || "Not supplied"}</strong></div></div><details className="account-receipt"><summary>Receipt</summary>{account.coverage && <p>{account.coverage}</p>}{showProof ? <p>{figure.grade.description}</p> : null}{showProof && account.note ? <p>{account.note}</p> : null}<ProofQualifications proof={account.proofPresentation} alreadyRendered={[figure.grade.label, figure.grade.description, account.note ?? "", account.coverage ?? "", ...(account.caveats ?? [])]} /><ProofCaveats caveats={account.caveats ?? []} /></details><ProofLinks label="Supporting documents" links={account.evidenceLinks} onOpen={onOpenEvidence} /></aside>;
  }
  const title = selection.state === "missing" ? "Selected account unavailable" : "Account selection unavailable";
  const detail = selection.state === "missing" ? "This account is no longer available."
    : selection.state === "conflicted_identity" ? "More than one account uses the selected identity, so the interface will not choose between them."
      : "These accounts cannot be opened because their identities could not be resolved.";
  const requestedId = selection.state === "missing" || selection.state === "conflicted_identity" ? selection.requestedId : "";
  return <aside className="detail-panel" aria-labelledby="selected-account-title"><div className="detail-panel-label">Selected account</div><h3 id="selected-account-title" tabIndex={-1}>{title}</h3><p>{detail}</p>{requestedId && <dl><div><dt>Requested account ID</dt><dd>{requestedId}</dd></div></dl>}</aside>;
}

export function Accounts({ result, selectedAccount, showVerificationDetails, onSelectAccount, onOpenAccount, onOpenEvidence, onOpenFigure, onExploreSample, openingSample = false }: { result: FeatureResult<OverviewData>; selectedAccount: string; showVerificationDetails: boolean; onSelectAccount: (id: string) => void; onOpenAccount?: (id: string) => void; onOpenEvidence: (link: EvidenceLink) => void; onOpenFigure: (figureId: string) => void; onExploreSample: () => void; openingSample?: boolean }) {
  const accountButtons = useRef(new Map<string, HTMLButtonElement>());
  const openerRef = useRef<HTMLButtonElement | null>(null);
  return <PanelStateView result={result} copy={{ partial: "Some account details are unavailable. Available accounts are shown below.", needsInput: "Some accounts need more information. Available account details are shown below.", unavailable: { title: "Accounts unavailable", detail: "Account details are not available in this build." }, failed: { title: "Accounts could not be read", detail: "The accounts section could not be read. The private vault is still open." } }}>{(data) => {
    if (!data.accounts.length) return <section className="feature-panel"><div className="empty-state"><strong>No accounts yet</strong><span>No accounts are visible in this vault yet. Add a statement, or open the sample vault to see what one looks like when it is full.</span><button type="button" className="secondary-button" aria-disabled={openingSample} aria-describedby={openingSample ? "vault-opening-from-accounts" : undefined} onClick={() => { if (!openingSample) onExploreSample(); }}>{openingSample ? "Opening sample vault…" : "Open the sample vault"}</button>{openingSample ? <span className="action-explanation" id="vault-opening-from-accounts">Opening sample data. Your financial picture will appear when it is ready.</span> : null}</div></section>;
    const selection = resolveStableSelection(data.accounts, selectedAccount);
    const rows = identifiedRows(data.accounts, "accounts-list");
    const issues = rows.filter((row) => row.state !== "ready");
    const groups = groupAccounts(rows.flatMap((row) => row.state === "ready" ? [{ kind: row.item.kind, row }] : []));
    return <section className="feature-panel"><div className="feature-icon">◎</div><h2 id="accounts-index-heading" tabIndex={-1}>Your accounts</h2>
      <div className="account-detail-list">{issues.map((row) => row.state === "missing_identity" ? <div className="detail-row identity-state" key={row.key}><div><strong>Account identity unavailable</strong><span>One or more accounts have no stable account ID. They cannot be selected or opened as evidence.</span></div></div> : row.state === "conflicted_identity" ? <div className="detail-row identity-state" key={row.key}><div><strong>Account identity conflicted</strong><span>More than one account uses this account ID. The interface will not choose between them or open their evidence.</span><dl><div><dt>Account ID</dt><dd>{row.id}</dd></div></dl></div></div> : null)}
        {groups.map((group) => <div className="account-group" key={group.label}><h3 className="account-group-label">{group.label}</h3>{group.items.map(({ row }) => {
          if (row.state !== "ready") return null;
          const account = row.item;
          const pressed = selection.state === "ready" && selection.item.id === account.id;
          const showProof = showCompactProof(account.proofPresentation, showVerificationDetails);
          return <div className="detail-row account-detail-row" key={row.key}><button data-account-id={account.id} ref={(node) => { if (node) accountButtons.current.set(account.id, node); else accountButtons.current.delete(account.id); }} type="button" className={pressed ? "detail-row-button active" : "detail-row-button"} aria-pressed={pressed} onClick={(event) => { openerRef.current = event.currentTarget; onSelectAccount(account.id); onOpenAccount?.(account.id); }}><div><strong>{accountName(account)}</strong><span>{accountKind(account)}{account.maskedNumber ? ` · ${account.maskedNumber}` : ""}</span><ProofMarks proof={account.proofPresentation} show={showProof} />{showProof && account.note ? <span className="visually-hidden">{account.note}</span> : null}</div></button><div className="detail-figure"><Figure figure={accountEvidenceFigure(account)} onOpenEvidence={onOpenFigure} />{account.asOf && <span>{account.asOf}</span>}</div><div className="visually-hidden"><ProofQualifications proof={account.proofPresentation} alreadyRendered={[account.note ?? "", ...(account.caveats ?? [])]} /><ProofCaveats caveats={account.caveats ?? []} /></div></div>;
        })}</div>)}</div>
      <AccountDetail selection={selection} showVerificationDetails={showVerificationDetails} onOpenEvidence={onOpenEvidence} onOpenFigure={onOpenFigure} />
    </section>;
  }}</PanelStateView>;
}
