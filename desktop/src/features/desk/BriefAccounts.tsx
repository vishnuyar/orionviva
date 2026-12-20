import { Figure } from "../../components/Figure";
import { ProofLinks } from "../../components/ProofLinks";
import { accountEvidenceFigure } from "../../surface/evidence";
import type { AccountView, EvidenceLink } from "../../surface/types";
import { accountHue, hueClass } from "../../components/accountHue";
import { identifiedRows, resolveStableSelection } from "../../app/selection";

function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

export function BriefAccounts({ accounts, selectedAccount, onOpenFigure, onOpenEvidence, onInspectAccount, onNavigate }: {
  accounts: readonly AccountView[];
  selectedAccount: string;
  onOpenFigure: (figureId: string) => void;
  onOpenEvidence: (link: EvidenceLink) => void;
  onInspectAccount: (accountId: string) => void;
  onNavigate: (destination: "accounts") => void;
}) {
  const accountRows = identifiedRows(accounts, "overview-accounts");
  const accountSelection = resolveStableSelection(accounts, selectedAccount);
  return <>
    {accountSelection.state === "ready" ? <div className="coverage-account"><button type="button" className="coverage-account-title" onClick={() => onNavigate("accounts")}>{accountName(accountSelection.item)}</button></div> : null}
    {!accounts.length ? <div className="empty-state"><strong>No accounts yet</strong><span>Add a statement to see balances here.</span></div> : null}
    <div className="account-grid">{accountRows.map((row) => {
      if (row.state !== "ready") return null;
      const account = row.item;
      const pressed = accountSelection.state === "ready" && accountSelection.item.id === account.id;
      return <div className={`${pressed ? "account-card active" : "account-card"} ${hueClass(accountHue(account.kind, account.display, account.grade))}`} key={row.key}>
        <button data-overview-account-id={account.id} type="button" className="account-card-button" aria-pressed={pressed} onClick={() => onInspectAccount(account.id)}>
          <div className="account-copy"><div className="account-name">{accountName(account)}</div><div className="account-kind">{account.kind.trim() || "Account type unavailable"}{account.asOf ? ` · ${account.asOf}` : ""}</div></div>
        </button>
        <Figure figure={accountEvidenceFigure(account)} onOpenEvidence={onOpenFigure} className="account-amount" />
        {account.gradeLabel ? <span className="visually-hidden">{account.gradeLabel}</span> : null}
        {account.coverage ? <p className="picture-status">{account.coverage}</p> : null}
        <ProofLinks label="View source" links={account.evidenceLinks} onOpen={onOpenEvidence} />
      </div>;
    })}</div>
  </>;
}
