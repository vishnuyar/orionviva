// Colour follows the kind the vault read supplied. A missing display stays
// missing: the mist hue is never used to paint a zero the read did not give.
// Depository is the vault's cash kind; the vault-supplied account name then
// separates a savings tone from a checking tone for display only.
export type AccountHue = "checking" | "savings" | "investment" | "liability" | "cashflow" | "missing";

function namedSavings(name: string): boolean {
  return name.trim().toLowerCase().includes("saving");
}

export function accountHue(kind: string, display: string, grade: string, name = ""): AccountHue {
  if (!display.trim() || grade === "unavailable") return "missing";
  const named = kind.trim().toLowerCase();
  if (named === "savings") return "savings";
  if (named === "checking") return "checking";
  if (named === "depository") return namedSavings(name) ? "savings" : "checking";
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
