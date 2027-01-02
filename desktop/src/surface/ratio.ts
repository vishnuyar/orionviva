// Locked ratios stay as the vault wrote them. Presentation turns a ratio into
// a percentage so a strain reason never shows a raw 0.0884.

function digitsOnly(text: string): boolean {
  if (!text) return false;
  for (const char of text) {
    if (char < "0" || char > "9") return false;
  }
  return true;
}

export function ratioPercent(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const negative = trimmed.startsWith("-");
  const raw = negative ? trimmed.slice(1) : trimmed;
  const dot = raw.indexOf(".");
  const whole = dot < 0 ? raw : (raw.slice(0, dot) || "0");
  const frac = dot < 0 ? "" : raw.slice(dot + 1);
  if (!digitsOnly(whole) || (frac.length > 0 && !digitsOnly(frac))) return trimmed;
  const amount = Number(`${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`);
  if (!Number.isFinite(amount)) return trimmed;
  const tenths = Math.round(amount * 1000);
  const sign = tenths < 0 ? "-" : "";
  const absolute = Math.abs(tenths);
  const lead = Math.floor(absolute / 10);
  const decimal = absolute % 10;
  const written = decimal === 0 ? `${sign}${lead}` : `${sign}${lead}.${decimal}`;
  return `${written}%`;
}
