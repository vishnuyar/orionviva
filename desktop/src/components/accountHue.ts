// Colour follows the kind the vault read supplied. A missing display stays
// missing: the mist hue is never used to paint a zero the read did not give.
export type AccountHue = "checking" | "savings" | "investment" | "liability" | "cashflow" | "missing";

export function accountHue(kind: string, display: string, grade: string): AccountHue {
  if (!display.trim() || grade === "unavailable") return "missing";
  const named = kind.trim().toLowerCase();
  if (named === "checking" || named === "depository") return "checking";
  if (named === "savings") return "savings";
  if (named === "investment") return "investment";
  if (named === "liability") return "liability";
  return "missing";
}

export function hueClass(hue: AccountHue): string {
  return `hue-${hue}`;
}

export function tintClass(hue: AccountHue): string {
  return `tint-${hue}`;
}
