import type { BodyClarity, BodyConnectionType, BodyConnectionView, BodyFigureView, BodyMetricView, BodyNodeView, BodyPresence, BodyRole, BodyRollupView, BodyVitality, FinancialBodyData } from "../types";
import { isRecord, record, textValue } from "./primitives";

const ROLES: readonly BodyRole[] = ["liquidity", "growth", "real_asset", "secured_obligation", "high_friction_drag", "legal_membrane", "income_source", "protection"];
const PRESENCE: readonly BodyPresence[] = ["present_current", "present_stale", "inferred_absent", "declared_absent"];
const VITALITY: readonly BodyVitality[] = ["calm", "watch", "strain"];
const CLARITY: readonly BodyClarity[] = ["fresh", "stale", "inferred", "declared_absent"];
const CONNECTIONS: readonly BodyConnectionType[] = ["flow", "collateral", "protection", "reconciliation"];
const MONTHS: Record<string, string> = { "01": "Jan", "02": "Feb", "03": "Mar", "04": "Apr", "05": "May", "06": "Jun", "07": "Jul", "08": "Aug", "09": "Sep", "10": "Oct", "11": "Nov", "12": "Dec" };

function member<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  const named = textValue(value);
  return allowed.find((item) => item === named) ?? null;
}

function monthCue(asOf: string): string {
  if (asOf.length < 7 || asOf[4] !== "-") return "";
  return MONTHS[asOf.slice(5, 7)] ?? "";
}

function figure(value: unknown): BodyFigureView | null {
  if (!isRecord(value)) return null;
  const amount = textValue(value.amount);
  const display = textValue(value.display);
  if (!amount || !display) return null;
  return { amount, display, currency: textValue(value.currency), asOf: textValue(value.as_of), grade: textValue(value.grade), docId: textValue(value.doc_id), filename: textValue(value.filename) };
}

function rollup(value: unknown): BodyRollupView | null {
  if (!isRecord(value)) return null;
  return {
    grossAssetsDisplay: textValue(value.gross_assets_display),
    grossLiabilitiesDisplay: textValue(value.gross_liabilities_display),
    netEquityDisplay: textValue(value.net_equity_display),
    liquidityDisplay: textValue(value.liquidity_display),
    complete: value.complete === true,
  };
}

function inferredFrom(value: unknown): string {
  const row = record(value);
  return textValue(row.description);
}

function metrics(value: unknown): BodyMetricView[] {
  if (!Array.isArray(value)) return [];
  const held: BodyMetricView[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const name = textValue(item.name);
    const metricValue = textValue(item.value);
    if (name && metricValue) held.push({ name, value: metricValue });
  }
  return held;
}

function node(value: unknown): BodyNodeView | null {
  const row = record(value);
  const id = textValue(row.id);
  const presence = member(row.presence, PRESENCE);
  const health = record(row.health);
  const role = member(health.role, ROLES);
  const vitality = member(record(health.vitality).state, VITALITY);
  const clarity = member(record(health.clarity).state, CLARITY);
  if (!id || presence === null || role === null || vitality === null || clarity === null) return null;
  const held = figure(row.figure);
  if (presence === "inferred_absent" && held !== null) return null;
  const asOf = held?.asOf || textValue(record(health.clarity).as_of);
  return {
    id,
    kind: textValue(row.kind),
    parentId: textValue(row.parent_id),
    name: textValue(row.name) || id,
    presence,
    membrane: textValue(row.membrane),
    role,
    vitality,
    clarity,
    ageCue: presence === "present_stale" ? monthCue(asOf) : "",
    figure: held,
    inferredFrom: inferredFrom(row.inferred_from),
    rollup: rollup(row.rollup),
    metrics: metrics(record(health.vitality).metrics),
  };
}

function connection(value: unknown): BodyConnectionView | null {
  const row = record(value);
  const id = textValue(row.id);
  const type = member(row.type, CONNECTIONS);
  const fromId = textValue(row.from_id);
  const toId = textValue(row.to_id);
  if (!id || type === null || !fromId || !toId) return null;
  return { id, type, fromId, toId };
}

export function adaptFinancialBody(raw: unknown): FinancialBodyData | null {
  if (!isRecord(raw) || raw.contract !== "FinancialBody.v1" || !Array.isArray(raw.nodes) || !Array.isArray(raw.connections)) return null;
  const nodes = raw.nodes.map(node).filter((item): item is BodyNodeView => item !== null);
  if (nodes.length !== raw.nodes.length) return null;
  const declared = Array.isArray(raw.declared_absent) ? raw.declared_absent.map(node).filter((item): item is BodyNodeView => item !== null) : [];
  const connections = raw.connections.map(connection).filter((item): item is BodyConnectionView => item !== null);
  const roots = Array.isArray(raw.roots) ? raw.roots.map(textValue).filter((item) => item.trim().length > 0) : [];
  return { contract: "FinancialBody.v1", readOn: textValue(raw.read_on), roots, nodes, declaredAbsent: declared, connections };
}

export function financialBodyExpanded(data: FinancialBodyData): boolean {
  return data.nodes.some((node) => node.membrane === "joint" || node.membrane === "trust");
}
