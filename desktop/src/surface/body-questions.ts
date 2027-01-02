const FORMS = [
  "what is missing or stale",
  "what is missing",
  "what is stale",
  "which statements are missing or stale",
  "what is my real equity in the home",
  "what liabilities are nested inside assets",
  "what is nested inside my home",
  "what sits in joint or trust accounts",
  "what sits in joint accounts",
  "what sits in trust accounts",
  "what is exposed individually",
  "what breaks if my paycheck stops",
  "what depends on checking",
  "where is there strain or high utilization",
  "where is there strain",
  "which nodes show strain",
];

function fold(text: string): string {
  return text.toLowerCase().replace(new RegExp("[^\\w\\s]+", "g"), " ").replace(new RegExp("\\s+", "g"), " ").trim();
}

export function financialBodyQuestion(question: string): boolean {
  const asked = fold(question);
  if (!asked) return false;
  if (FORMS.includes(asked)) return true;
  return asked.startsWith("what is my real equity in ")
    || asked.startsWith("what depends on ");
}

export function financialBodyLead(outcomeTag: string): string {
  if (outcomeTag === "financial_body_absence") return "Missing or stale";
  if (outcomeTag === "financial_body_equity") return "Net equity";
  if (outcomeTag === "financial_body_membrane") return "Legal boundary";
  if (outcomeTag === "financial_body_dependency") return "What depends on this";
  if (outcomeTag === "financial_body_strain") return "Strain";
  return "This reading";
}
