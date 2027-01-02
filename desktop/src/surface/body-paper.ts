import type { BodyNodeView, FinancialBodyData, SurfaceDocument } from "./types";

export const PARKED_NO_READER = "Saved. No reader chosen.";

export type PaperSheet = {
  id: string;
  issuer: string;
  period: string;
  parked: boolean;
  nodeId: string;
  filename: string;
};

const AS_OF = new RegExp("as of ([0-9]{4}-[0-9]{2}-[0-9]{2})");
const DAY = new RegExp("([0-9]{4}-[0-9]{2}-[0-9]{2})");
const PERIOD = new RegExp("([0-9]{4}-[0-9]{2})");
const INTERNAL_CODE = new RegExp("\\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\\b", "g");

function liveNodes(data: FinancialBodyData | null): readonly BodyNodeView[] {
  return data?.nodes.filter((node) => node.kind !== "entity" && node.presence !== "declared_absent") ?? [];
}

export function paperSpoken(text: string): string {
  return text.replace(INTERNAL_CODE, " ").replace(new RegExp("\\s+", "g"), " ").trim();
}

function contributionAccount(document: SurfaceDocument): string {
  const contribution = document.contribution ?? "";
  const matched = contribution.match(new RegExp(" on (.+), good as of "));
  return matched?.[1]?.trim() ?? "";
}

export function nodeForDocument(document: SurfaceDocument, data: FinancialBodyData | null): BodyNodeView | null {
  const nodes = liveNodes(data);
  const byDoc = nodes.find((node) => node.figure?.docId === document.id);
  if (byDoc) return byDoc;
  const byFile = nodes.find((node) => node.figure?.filename && node.figure.filename === document.name);
  if (byFile) return byFile;
  const account = contributionAccount(document);
  if (account) {
    const byAccount = nodes.find((node) => node.id === account || node.name === account || paperSpoken(node.name) === paperSpoken(account));
    if (byAccount) return byAccount;
  }
  const haystack = `${document.contribution ?? ""} ${document.name}`.toLowerCase();
  return nodes.find((node) => node.name.trim() && haystack.includes(node.name.trim().toLowerCase())) ?? null;
}

export function paperPeriod(document: SurfaceDocument, node: BodyNodeView | null): string {
  const fromContribution = document.contribution?.match(AS_OF)?.[1] ?? "";
  if (fromContribution) return fromContribution;
  const fromName = document.name.match(DAY)?.[1] ?? document.name.match(PERIOD)?.[1] ?? "";
  if (fromName) return fromName;
  return node?.figure?.asOf ?? "";
}

export function paperIssuer(document: SurfaceDocument, node: BodyNodeView | null): string {
  if (node?.name.trim()) return paperSpoken(node.name) || node.name;
  const account = paperSpoken(contributionAccount(document));
  if (account) return account;
  return "Saved statement";
}

export function paperParked(document: SurfaceDocument): boolean {
  return document.reading === "never_read" || document.phase === "parked";
}

export function paperImporting(document: SurfaceDocument): boolean {
  return document.phase === "captured" || document.phase === "queued" || document.phase === "reading";
}

export function paperSheets(documents: readonly SurfaceDocument[], data: FinancialBodyData | null): PaperSheet[] {
  return documents.map((document) => {
    const node = nodeForDocument(document, data);
    return {
      id: document.id,
      issuer: paperIssuer(document, node),
      period: paperPeriod(document, node),
      parked: paperParked(document),
      nodeId: node?.id ?? "",
      filename: document.name,
    };
  });
}

export function nodeForAccount(accountId: string, accountName: string, data: FinancialBodyData | null): BodyNodeView | null {
  const nodes = liveNodes(data);
  if (accountId) {
    const byId = nodes.find((node) => node.id === accountId);
    if (byId) return byId;
  }
  const name = accountName.trim().toLowerCase();
  if (!name) return null;
  return nodes.find((node) => node.name.trim().toLowerCase() === name || paperSpoken(node.name).toLowerCase() === paperSpoken(accountName).toLowerCase()) ?? null;
}
