import type { BodyNodeView, BodyRole, FinancialBodyData } from "./types";

export type BodySlotKind = "live" | "template" | "silhouette";

const EMPTY_SLOTS: ReadonlyArray<{ id: string; name: string; role: BodyRole; kind: string }> = [
  { id: "silhouette:income", name: "Income", role: "income_source", kind: "inflow" },
  { id: "silhouette:cash", name: "Cash", role: "liquidity", kind: "liquidity" },
  { id: "silhouette:investments", name: "Investments", role: "growth", kind: "growth" },
  { id: "silhouette:debt", name: "Debt", role: "high_friction_drag", kind: "obligation" },
];

const ANATOMY_SLOTS: ReadonlyArray<{ id: string; name: string; parentId: string; role: BodyRole; kind: string; membrane: string }> = [
  { id: "entity:individual", name: "Individual", parentId: "", role: "legal_membrane", kind: "entity", membrane: "individual" },
  { id: "entity:joint", name: "Joint", parentId: "", role: "legal_membrane", kind: "entity", membrane: "joint" },
  { id: "entity:trust", name: "Trust", parentId: "", role: "legal_membrane", kind: "entity", membrane: "trust" },
  { id: "slot:wages", name: "Wages", parentId: "entity:individual", role: "income_source", kind: "inflow", membrane: "" },
  { id: "slot:checking", name: "Checking", parentId: "entity:individual", role: "liquidity", kind: "liquidity", membrane: "" },
  { id: "slot:savings", name: "Savings", parentId: "entity:individual", role: "liquidity", kind: "liquidity", membrane: "" },
  { id: "slot:401k", name: "401(k)", parentId: "entity:individual", role: "growth", kind: "growth", membrane: "" },
  { id: "slot:hsa", name: "HSA", parentId: "entity:individual", role: "liquidity", kind: "liquidity", membrane: "" },
  { id: "slot:home", name: "Home", parentId: "entity:individual", role: "real_asset", kind: "real_asset", membrane: "" },
  { id: "slot:mortgage", name: "Mortgage", parentId: "slot:home", role: "secured_obligation", kind: "obligation", membrane: "" },
  { id: "slot:loan", name: "Loan", parentId: "entity:individual", role: "high_friction_drag", kind: "obligation", membrane: "" },
  { id: "slot:card", name: "Card", parentId: "entity:individual", role: "high_friction_drag", kind: "obligation", membrane: "" },
  { id: "slot:cover", name: "Cover", parentId: "entity:individual", role: "protection", kind: "protection", membrane: "" },
  { id: "slot:joint-cash", name: "Joint cash", parentId: "entity:joint", role: "liquidity", kind: "liquidity", membrane: "" },
  { id: "slot:trust-reserve", name: "Reserve", parentId: "entity:trust", role: "liquidity", kind: "liquidity", membrane: "" },
];

function blankNode(slot: { id: string; name: string; parentId?: string; role: BodyRole; kind: string; membrane?: string }): BodyNodeView {
  return {
    id: slot.id,
    kind: slot.kind,
    parentId: slot.parentId ?? "",
    name: slot.name,
    presence: "inferred_absent",
    membrane: slot.membrane ?? "",
    role: slot.role,
    vitality: "calm",
    clarity: "inferred",
    ageCue: "",
    figure: null,
    inferredFrom: "",
    rollup: null,
  };
}

export function bodyHasLiveNodes(data: FinancialBodyData): boolean {
  return data.nodes.some((node) => node.kind !== "entity");
}

export function emptySilhouetteBody(): FinancialBodyData {
  return {
    contract: "FinancialBody.v1",
    readOn: "",
    roots: [],
    nodes: EMPTY_SLOTS.map((slot) => blankNode(slot)),
    declaredAbsent: [],
    connections: [],
  };
}

function liveMatch(nodes: readonly BodyNodeView[], slot: { name: string; role: BodyRole; kind: string; membrane: string }): BodyNodeView | undefined {
  if (slot.membrane) return nodes.find((node) => node.membrane === slot.membrane);
  const named = nodes.find((node) => node.kind !== "entity" && node.name.toLowerCase().includes(slot.name.toLowerCase()));
  if (named) return named;
  if (slot.name === "Checking") return nodes.find((node) => node.role === "liquidity" && node.name.toLowerCase().includes("check"));
  if (slot.name === "Savings") return nodes.find((node) => node.role === "liquidity" && node.name.toLowerCase().includes("sav"));
  if (slot.name === "HSA") return nodes.find((node) => node.name.toLowerCase().includes("hsa"));
  if (slot.name === "401(k)") return nodes.find((node) => node.role === "growth");
  if (slot.name === "Home") return nodes.find((node) => node.kind === "real_asset");
  if (slot.name === "Mortgage") return nodes.find((node) => node.role === "secured_obligation");
  if (slot.name === "Card") return nodes.find((node) => node.role === "high_friction_drag" && node.name.toLowerCase().includes("card"));
  if (slot.name === "Loan") return nodes.find((node) => node.role === "high_friction_drag" && node.name.toLowerCase().includes("loan"));
  if (slot.name === "Cover") return nodes.find((node) => node.role === "protection");
  if (slot.name === "Wages") return nodes.find((node) => node.role === "income_source");
  if (slot.name === "Joint cash") return nodes.find((node) => node.parentId && nodes.some((parent) => parent.id === node.parentId && parent.membrane === "joint"));
  if (slot.name === "Reserve") return nodes.find((node) => node.parentId && nodes.some((parent) => parent.id === node.parentId && parent.membrane === "trust"));
  return undefined;
}

export function anatomyBody(live: FinancialBodyData): FinancialBodyData {
  const nodes = [...live.nodes];
  const roots = new Set(live.roots);
  for (const slot of ANATOMY_SLOTS) {
    if (liveMatch(nodes, slot)) continue;
    const parentId = slot.parentId === "slot:home" ? (liveMatch(nodes, { name: "Home", role: "real_asset", kind: "real_asset", membrane: "" })?.id ?? "slot:home") : slot.parentId;
    nodes.push(blankNode({ ...slot, parentId }));
    if (!slot.parentId) roots.add(slot.id);
  }
  return { ...live, roots: [...roots], nodes };
}

export function bodyNodeSlot(node: BodyNodeView): BodySlotKind {
  if (node.id.startsWith("silhouette:")) return "silhouette";
  if (node.id.startsWith("slot:") || (node.kind === "entity" && node.presence === "inferred_absent" && !node.figure)) return "template";
  return "live";
}
