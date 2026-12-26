export type ConsentKind = "import" | "model" | "vault";

export type ConsentFact = { label: string; value: string };

export type ConsentDecision = "approved" | "declined" | "kept_local";

export type ConsentRequest = {
  kind: ConsentKind;
  title: string;
  lead: string;
  facts: readonly ConsentFact[];
  staysLocal: readonly string[];
  leaves: readonly string[];
  approveLabel: string;
  declineLabel: string;
  keepLocalLabel: string;
};

export type ConsentSettlement = {
  decision: ConsentDecision;
  message: string;
};

function fileName(path: string): string {
  const trimmed = path.trim();
  const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}

export function importConsent(paths: readonly string[], detected?: { account?: string; period?: string }): ConsentRequest {
  const names = paths.map(fileName).filter(Boolean);
  const count = names.length;
  return {
    kind: "import",
    title: count === 1 ? "Import this statement?" : `Import ${count} statements?`,
    lead: "The originals stay in this vault on this computer.",
    facts: [
      { label: count === 1 ? "File" : "Files", value: names.join(", ") || "Unnamed file" },
      { label: "Count", value: String(count) },
      { label: "Account", value: detected?.account?.trim() || "Read from the statement after import." },
      { label: "Period", value: detected?.period?.trim() || "Read from the statement after import." },
    ],
    staysLocal: ["The original files", "Extracted records", "This vault"],
    leaves: [],
    approveLabel: "Approve",
    declineLabel: "Decline",
    keepLocalLabel: "",
  };
}

export function modelConsent(question: string, facts: readonly ConsentFact[], modelName: string): ConsentRequest {
  return {
    kind: "model",
    title: "Send locked facts off this computer?",
    lead: "An explanation from the configured model would share the locked facts below.",
    facts: [
      { label: "Question", value: question.trim() || "Untitled question" },
      { label: "Model", value: modelName.trim() || "Configured model" },
      ...facts,
    ],
    staysLocal: ["The vault", "Original statements", "The passphrase"],
    leaves: facts.length ? facts.map((fact) => `${fact.label}: ${fact.value}`) : ["The locked vault facts for this question"],
    approveLabel: "Approve",
    declineLabel: "Decline",
    keepLocalLabel: "Keep local",
  };
}

export function vaultConsent(action: "close" | "leave_sample" | "restore", detail = ""): ConsentRequest {
  if (action === "restore") {
    return {
      kind: "vault",
      title: "Bring this copy back?",
      lead: "This writes a vault into the empty folder you named.",
      facts: [{ label: "Copy", value: detail.trim() || "The chosen backup" }],
      staysLocal: ["The restored vault stays on this computer"],
      leaves: [],
      approveLabel: "Approve",
      declineLabel: "Decline",
      keepLocalLabel: "",
    };
  }
  const sample = action === "leave_sample";
  return {
    kind: "vault",
    title: sample ? "Leave the sample vault?" : "Close this vault?",
    lead: sample ? "This screen will lose the sample until you open it again." : "This screen will lose access until you open the vault again.",
    facts: [{ label: "Vault", value: sample ? "Sample vault" : "This vault" }],
    staysLocal: [sample ? "Nothing from the sample remains on this screen" : "The vault file stays on this computer"],
    leaves: [],
    approveLabel: "Approve",
    declineLabel: "Decline",
    keepLocalLabel: "",
  };
}

export function settlementCopy(kind: ConsentKind, decision: ConsentDecision): string {
  if (decision === "declined") {
    if (kind === "import") return "Declined. Nothing was added.";
    if (kind === "model") return "Declined. Nothing was sent.";
    return "Declined. The vault is unchanged.";
  }
  if (decision === "kept_local") return "Kept on this computer. Nothing was sent.";
  if (kind === "import") return "Approved. Importing into this vault.";
  if (kind === "model") return "Approved. Sending the locked facts.";
  return "Approved.";
}
