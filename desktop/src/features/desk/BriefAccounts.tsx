import { Figure } from "../../components/Figure";
import { ProofLinks } from "../../components/ProofLinks";
import { accountEvidenceFigure } from "../../surface/evidence";
import { layoutSpatialOrbs, ORB_LABEL_HEIGHT, ORB_LABEL_WIDTH } from "../../surface/spatial";
import type { AccountView, EvidenceLink } from "../../surface/types";
import { accountHue, hueClass, tintClass } from "../../components/accountHue";
import { identifiedRows, resolveStableSelection } from "../../app/selection";

function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

function orbAriaLabel(account: AccountView) {
  const figure = accountEvidenceFigure(account);
  return `${accountName(account)}, ${figure.display}`;
}

function orbCardPlace(orb: { x: number; y: number; diameter: number; label: "inside" | "outside" }) {
  if (orb.label === "inside") return { left: `${orb.x}px`, top: `${orb.y}px`, width: `${orb.diameter}px`, height: `${orb.diameter}px` };
  const width = orb.diameter > ORB_LABEL_WIDTH ? orb.diameter : ORB_LABEL_WIDTH;
  return { left: `${orb.x - (width - orb.diameter) / 2}px`, top: `${orb.y}px`, width: `${width}px`, height: `${orb.diameter + ORB_LABEL_HEIGHT}px` };
}

export function BriefAccounts({ accounts, selectedAccount, onOpenEvidence, onInspectAccount, onNavigate }: {
  accounts: readonly AccountView[];
  selectedAccount: string;
  onOpenEvidence: (link: EvidenceLink) => void;
  onInspectAccount: (accountId: string) => void;
  onNavigate: (destination: "accounts") => void;
}) {
  const accountRows = identifiedRows(accounts, "overview-accounts");
  const accountSelection = resolveStableSelection(accounts, selectedAccount);
  const ready = accountRows.flatMap((row) => row.state === "ready" ? [row.item] : []);
  const layout = layoutSpatialOrbs(ready.map((account) => ({ id: account.id, display: account.display, grade: account.grade, kind: account.kind })));
  const orbById = new Map(layout.orbs.map((orb) => [orb.id, orb]));
  return <>
    {accountSelection.state === "ready" ? <div className={`coverage-account ${hueClass(accountHue(accountSelection.item.kind, accountSelection.item.display, accountSelection.item.grade, accountSelection.item.name))}`}>
      <button type="button" className="coverage-account-title" onClick={() => onNavigate("accounts")}>{accountName(accountSelection.item)}</button>
      {accountSelection.item.display.trim()
        ? <p className="coverage-account-figure">{accountSelection.item.display}</p>
        : <p className="coverage-account-figure hue-missing">Balance unavailable</p>}
      {accountSelection.item.asOf ? <p className="picture-status">As of {accountSelection.item.asOf}</p> : null}
    </div> : null}
    {!accounts.length ? <div className="empty-state"><strong>No accounts yet</strong><span>Attach a statement to see balances here.</span></div> : null}
    <div className="account-grid spatial-weight spatial-orbs" aria-label="Accounts by balance weight" style={layout.height ? { height: `${layout.height}px`, width: `${layout.width}px` } : undefined}>{accountRows.map((row) => {
      if (row.state !== "ready") return null;
      const account = row.item;
      const pressed = accountSelection.state === "ready" && accountSelection.item.id === account.id;
      const hue = accountHue(account.kind, account.display, account.grade, account.name);
      const orb = orbById.get(account.id);
      const outside = orb?.label === "outside";
      return <div className={`${pressed ? "account-card account-orb active" : "account-card account-orb"} ${outside ? "account-orb-outside" : "account-orb-inside"} ${orb?.missing ? "account-orb-missing" : ""} ${hueClass(hue)} ${tintClass(hue)}`} style={orb ? orbCardPlace(orb) : undefined} key={row.key}>
        <button data-overview-account-id={account.id} type="button" className="account-card-button account-orb-button" aria-pressed={pressed} aria-label={orbAriaLabel(account)} onClick={() => onInspectAccount(account.id)}>
          <span className="account-orb-disk" style={orb ? { width: `${orb.diameter}px`, height: `${orb.diameter}px` } : undefined}>{outside ? null : <span className="account-name">{accountName(account)}</span>}</span>
          {outside ? <span className="account-orb-caption account-name">{accountName(account)}</span> : null}
        </button>
        <Figure figure={accountEvidenceFigure(account)} onOpenEvidence={() => onInspectAccount(account.id)} className="account-amount" />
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
