import { accountHue, hueClass, tintClass } from "../../components/accountHue";
import { coverageCellState, monthLabel, recentMonthKeys } from "../../surface/spatial";
import type { AccountLedgerData, AccountView } from "../../surface/types";

function accountName(account: AccountView) {
  return account.name.trim() ? account.name : "Unnamed account";
}

export function CoverageGrid({ accounts, coverageByAccount, readOn, onAttach, onOpenCovered }: {
  accounts: readonly AccountView[];
  coverageByAccount: Readonly<Record<string, AccountLedgerData["coverage"] | null>>;
  readOn: string;
  onAttach: () => void;
  onOpenCovered: (accountId: string, month: string) => void;
}) {
  const months = recentMonthKeys(readOn);
  if (!accounts.length || !months.length) return null;
  return <div className="coverage-grid" role="grid" aria-label="Statement coverage by account and month">
    <div className="coverage-grid-row coverage-grid-head" role="row">
      <span className="coverage-grid-account" role="columnheader">Coverage</span>
      {months.map((month) => <span className="coverage-grid-month" role="columnheader" key={month}>{monthLabel(month)}</span>)}
    </div>
    {accounts.map((account) => {
      const hue = accountHue(account.kind, account.display, account.grade, account.name);
      const coverage = coverageByAccount[account.id] ?? null;
      return <div className="coverage-grid-row" role="row" key={account.id}>
        <span className={`coverage-grid-account ${hueClass(hue)}`} role="rowheader">{accountName(account)}</span>
        {months.map((month) => {
          const state = coverageCellState(month, coverage);
          if (state === "covered") {
            return <button type="button" className={`coverage-cell coverage-cell-covered ${tintClass(hue)}`} role="gridcell" key={month} aria-label={`${accountName(account)} · ${monthLabel(month)}`} onClick={() => onOpenCovered(account.id, month)} />;
          }
          return <button type="button" className="coverage-cell coverage-cell-fog" role="gridcell" key={month} aria-label={`Add a statement for ${accountName(account)} in ${monthLabel(month)}`} onClick={onAttach} />;
        })}
      </div>;
    })}
  </div>;
}
