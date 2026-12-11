const GROUP_ORDER = ["Cash", "Cards & liabilities", "Investments"];

export function accountGroupLabel(kind: string): string {
  const normalized = kind.trim().toLowerCase();
  if (normalized === "depository") return "Cash";
  if (normalized === "liability") return "Cards & liabilities";
  if (normalized === "investment") return "Investments";
  return kind.trim() || "Other";
}

export function groupAccounts<T extends { kind: string }>(items: readonly T[]): { label: string; items: T[] }[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const label = accountGroupLabel(item.kind);
    const held = buckets.get(label);
    if (held) held.push(item);
    else buckets.set(label, [item]);
  }
  const labels = [...buckets.keys()];
  labels.sort((left, right) => {
    const leftRank = GROUP_ORDER.indexOf(left);
    const rightRank = GROUP_ORDER.indexOf(right);
    const leftOrder = leftRank === -1 ? GROUP_ORDER.length : leftRank;
    const rightOrder = rightRank === -1 ? GROUP_ORDER.length : rightRank;
    if (leftOrder !== rightOrder) return leftOrder < rightOrder ? -1 : 1;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  return labels.map((label) => ({ label, items: buckets.get(label) ?? [] }));
}
