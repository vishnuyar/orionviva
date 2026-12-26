import { Figure } from "../../components/Figure";
import { ProofLinks } from "../../components/ProofLinks";
import { accountEvidenceFigure } from "../../surface/evidence";
import { layoutSpatialTiles, spatialWeights } from "../../surface/spatial";
import type { AccountView, EvidenceLink } from "../../surface/types";
import { accountHue, hueClass, tintClass } from "../../components/accountHue";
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
  const ready = accountRows.flatMap((row) => row.state === "ready" ? [row.item] : []);
  const tiles = layoutSpatialTiles(spatialWeights(ready.map((account) => ({ id: account.id, display: account.display, grade: account.grade }))));
  const tileById = new Map(tiles.map((tile) => [tile.id, tile]));
  return <>
    {accountSelection.state === "ready" ? <div className={`coverage-account ${hueClass(accountHue(accountSelection.item.kind, accountSelection.item.display, accountSelection.item.grade))}`}>
      <button type="button" className="coverage-account-title" onClick={() => onNavigate("accounts")}>{accountName(accountSelection.item)}</button>
      {accountSelection.item.display.trim()
        ? <p className="coverage-account-figure">{accountSelection.item.display}</p>
        : <p className="coverage-account-figure hue-missing">Balance unavailable</p>}
      {accountSelection.item.asOf ? <p className="picture-status">As of {accountSelection.item.asOf}</p> : null}
    </div> : null}
    {!accounts.length ? <div className="empty-state"><strong>No accounts yet</strong><span>Attach a statement to see balances here.</span></div> : null}
    <div className="account-grid spatial-weight" aria-label="Accounts by balance weight">{accountRows.map((row) => {
      if (row.state !== "ready") return null;
      const account = row.item;
      const pressed = accountSelection.state === "ready" && accountSelection.item.id === account.id;
      const hue = accountHue(account.kind, account.display, account.grade);
      const tile = tileById.get(account.id);
      const place = tile ? { left: `${tile.x}%`, top: `${tile.y}%`, width: `${tile.w}%`, height: `${tile.h}%` } : undefined;
      return <div className={`${pressed ? "account-card active" : "account-card"} ${hueClass(hue)} ${tintClass(hue)}`} style={place} key={row.key}>
        <button data-overview-account-id={account.id} type="button" className="account-card-button" aria-pressed={pressed} onClick={() => onInspectAccount(account.id)}>
          <div className="account-copy"><div className="account-name">{accountName(account)}</div></div>
        </button>
        <Figure figure={accountEvidenceFigure(account)} onOpenEvidence={onOpenFigure} className="account-amount" />
        {account.gradeLabel ? <span className="visually-hidden">{account.gradeLabel}</span> : null}
        <div className="spatial-weight-context">
          {account.asOf ? <p className="picture-status">As of {account.asOf}</p> : null}
          {account.gradeLabel ? <p className="picture-status">{account.gradeLabel}</p> : null}
        </div>
        {account.coverage ? <p className="picture-status visually-hidden">{account.coverage}</p> : null}
        <ProofLinks label="View source" links={account.evidenceLinks} onOpen={onOpenEvidence} />
      </div>;
    })}</div>
  </>;
}
