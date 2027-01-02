import { displayMagnitude } from "./spatial";
import type { BodyNodeView, FinancialBodyData } from "./types";

export const BODY_FIELD_WIDTH = 1104;
export const BODY_FIELD_HEIGHT = 536;
export const BODY_ORB_MIN = 44;
export const BODY_ORB_MAX = 168;
const MEMBRANE_PAD_X = 40;
const MEMBRANE_PAD_TOP = 46;
const MEMBRANE_PAD_BOTTOM = 40;
const ORB_GAP = 30;
const NEST_RATIO = 0.5;
const LABEL_BAND = 40;
const LABEL_WIDTH = 96;
const COMPACT_BELOW = 108;
const GHOST_MIN = 52;

export type BodyOrbPlace = { id: string; x: number; y: number; diameter: number; nested: boolean };
export type BodyMembranePlace = { id: string; x: number; y: number; width: number; height: number; label: string };
export type BodyLayout = { width: number; height: number; membranes: BodyMembranePlace[]; orbs: BodyOrbPlace[]; focusId: string };

function packHalfX(diameter: number): number {
  if (diameter < COMPACT_BELOW) return Math.max(diameter / 2, LABEL_WIDTH / 2);
  return diameter / 2;
}

function childrenOf(nodes: readonly BodyNodeView[], parentId: string): BodyNodeView[] {
  return nodes.filter((node) => node.parentId === parentId);
}

function nodeById(nodes: readonly BodyNodeView[], id: string): BodyNodeView | undefined {
  return nodes.find((node) => node.id === id);
}

function magnitudeOf(node: BodyNodeView): number | null {
  if (node.figure?.display) return displayMagnitude(node.figure.display);
  if (node.rollup?.grossAssetsDisplay) return displayMagnitude(node.rollup.grossAssetsDisplay);
  if (node.rollup?.netEquityDisplay) return displayMagnitude(node.rollup.netEquityDisplay);
  return null;
}

function largestMagnitude(nodes: readonly BodyNodeView[]): number {
  let max = 0;
  for (const node of nodes) {
    const value = magnitudeOf(node);
    if (value !== null && value > max) max = value;
  }
  return max;
}

export function bodyOrbDiameter(node: BodyNodeView, maxMagnitude: number): number {
  if (node.presence === "inferred_absent" || magnitudeOf(node) === null || maxMagnitude <= 0) return GHOST_MIN;
  const magnitude = magnitudeOf(node) ?? 0;
  const scaled = BODY_ORB_MIN + (BODY_ORB_MAX - BODY_ORB_MIN) * Math.sqrt(magnitude / maxMagnitude);
  if (scaled < BODY_ORB_MIN) return BODY_ORB_MIN;
  if (scaled > BODY_ORB_MAX) return BODY_ORB_MAX;
  return scaled;
}

function nestDiameter(child: BodyNodeView, parentDiameter: number, maxMagnitude: number): number {
  const sized = bodyOrbDiameter(child, maxMagnitude);
  const cap = parentDiameter * NEST_RATIO;
  return sized < cap ? sized : cap;
}

type Packed = { id: string; x: number; y: number; diameter: number };

function packCircles(items: readonly { id: string; diameter: number }[]): Packed[] {
  const ranked = [...items].sort((left, right) => right.diameter - left.diameter || (left.id < right.id ? -1 : 1));
  const placed: Packed[] = [];
  for (const item of ranked) {
    if (!placed.length) {
      placed.push({ id: item.id, x: 0, y: 0, diameter: item.diameter });
      continue;
    }
    let best: Packed | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const host of placed) {
      for (let step = 0; step < 20; step += 1) {
        const angle = (Math.PI * 2 * step) / 20;
        const radius = packHalfX(host.diameter) + packHalfX(item.diameter) + ORB_GAP;
        const x = host.x + Math.cos(angle) * radius;
        const y = host.y + Math.sin(angle) * radius;
        if (placed.some((other) => hits(other, x, y, item.diameter))) continue;
        const score = x * x + y * y + y * 0.18;
        if (score < bestScore) {
          bestScore = score;
          best = { id: item.id, x, y, diameter: item.diameter };
        }
      }
    }
    if (!best) {
      const last = placed[placed.length - 1];
      best = { id: item.id, x: last.x + packHalfX(last.diameter) + packHalfX(item.diameter) + ORB_GAP, y: last.y, diameter: item.diameter };
    }
    placed.push(best);
  }
  return placed;
}

function hits(other: Packed, x: number, y: number, diameter: number): boolean {
  const dx = x - other.x;
  const dy = y - other.y;
  const needX = packHalfX(other.diameter) + packHalfX(diameter) + ORB_GAP - 0.5;
  const needY = other.diameter / 2 + diameter / 2 + ORB_GAP + ((other.diameter < COMPACT_BELOW || diameter < COMPACT_BELOW) ? LABEL_BAND / 2 : 0) - 0.5;
  return (dx * dx) / (needX * needX) + (dy * dy) / (needY * needY) < 1;
}

function boundsOf(placed: readonly Packed[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const orb of placed) {
    const halfX = packHalfX(orb.diameter);
    const extra = orb.diameter < COMPACT_BELOW ? LABEL_BAND : 0;
    if (orb.x - halfX < minX) minX = orb.x - halfX;
    if (orb.y - orb.diameter / 2 < minY) minY = orb.y - orb.diameter / 2;
    if (orb.x + halfX > maxX) maxX = orb.x + halfX;
    if (orb.y + orb.diameter / 2 + extra > maxY) maxY = orb.y + orb.diameter / 2 + extra;
  }
  return { minX, minY, maxX, maxY };
}

function shiftPacked(placed: readonly Packed[], dx: number, dy: number): Packed[] {
  return placed.map((orb) => ({ ...orb, x: orb.x + dx, y: orb.y + dy }));
}

function layoutMembraneContents(nodes: readonly BodyNodeView[], membrane: BodyNodeView, originX: number, originY: number, maxMagnitude: number, unseenExpanded: boolean): { membrane: BodyMembranePlace; orbs: BodyOrbPlace[] } {
  const held = childrenOf(nodes, membrane.id).filter((node) => node.presence !== "declared_absent");
  const ghosts = held.filter((node) => node.presence === "inferred_absent" && !node.id.startsWith("slot:") && !node.id.startsWith("silhouette:"));
  const kids = unseenExpanded || !ghosts.length ? held : held.filter((node) => node.presence !== "inferred_absent" || node.id.startsWith("slot:") || node.id.startsWith("silhouette:"));
  const nestedIds = new Set(kids.flatMap((kid) => childrenOf(nodes, kid.id).map((child) => child.id)));
  const top = kids.filter((kid) => !nestedIds.has(kid.id));
  const diameters = top.map((kid) => {
    const nested = childrenOf(nodes, kid.id);
    const own = bodyOrbDiameter(kid, maxMagnitude);
    if (!nested.length) return { id: kid.id, diameter: own };
    return { id: kid.id, diameter: own < 156 ? 156 : own };
  });
  const packed = packCircles(diameters);
  const box = packed.length ? boundsOf(packed) : { minX: 0, minY: 0, maxX: 80, maxY: 80 };
  const width = Math.max(box.maxX - box.minX + MEMBRANE_PAD_X * 2, membrane.membrane === "individual" ? 240 : 228);
  const height = Math.max(box.maxY - box.minY + MEMBRANE_PAD_TOP + MEMBRANE_PAD_BOTTOM, 168);
  const shifted = shiftPacked(packed, originX + MEMBRANE_PAD_X - box.minX, originY + MEMBRANE_PAD_TOP - box.minY);
  const orbs: BodyOrbPlace[] = [];
  for (const item of shifted) {
    orbs.push({ id: item.id, x: item.x, y: item.y, diameter: item.diameter, nested: false });
    const parent = nodeById(nodes, item.id);
    if (!parent) continue;
    for (const child of childrenOf(nodes, parent.id)) {
      const diameter = nestDiameter(child, item.diameter, maxMagnitude);
      orbs.push({ id: child.id, x: item.x, y: item.y + item.diameter * 0.16, diameter, nested: true });
    }
  }
  return {
    membrane: { id: membrane.id, x: originX, y: originY, width, height, label: membrane.membrane || membrane.name },
    orbs,
  };
}

function bodyHasGhosts(nodes: readonly BodyNodeView[]): boolean {
  return nodes.some((node) => node.kind !== "entity" && node.presence === "inferred_absent" && !node.id.startsWith("slot:") && !node.id.startsWith("silhouette:"));
}

function attachUnseenCluster(membranes: BodyMembranePlace[], orbs: BodyOrbPlace[], nodes: readonly BodyNodeView[]): { membranes: BodyMembranePlace[]; orbs: BodyOrbPlace[] } {
  if (!bodyHasGhosts(nodes)) return { membranes, orbs };
  const diameter = 56;
  let right = 0;
  let bottom = 0;
  for (const item of membranes) {
    if (item.x + item.width > right) right = item.x + item.width;
    if (item.y + item.height > bottom) bottom = item.y + item.height;
  }
  for (const orb of orbs) {
    if (orb.x + orb.diameter / 2 > right) right = orb.x + orb.diameter / 2;
    if (orb.y + orb.diameter / 2 + LABEL_BAND > bottom) bottom = orb.y + orb.diameter / 2 + LABEL_BAND;
  }
  let top = Number.POSITIVE_INFINITY;
  for (const item of membranes) if (item.y < top) top = item.y;
  for (const orb of orbs) if (orb.y - orb.diameter / 2 < top) top = orb.y - orb.diameter / 2;
  if (!Number.isFinite(top)) top = 0;
  return {
    membranes,
    orbs: [...orbs, { id: "unseen:cluster", x: right + diameter / 2 + 28, y: (top + bottom) / 2, diameter, nested: false }],
  };
}

function compositionBounds(layout: BodyLayout): { width: number; height: number } {
  let right = 0;
  let bottom = 0;
  for (const item of layout.membranes) {
    if (item.x + item.width > right) right = item.x + item.width;
    if (item.y + item.height > bottom) bottom = item.y + item.height;
  }
  for (const orb of layout.orbs) {
    if (orb.x + orb.diameter / 2 > right) right = orb.x + orb.diameter / 2;
    if (orb.y + orb.diameter / 2 + LABEL_BAND > bottom) bottom = orb.y + orb.diameter / 2 + LABEL_BAND;
  }
  return { width: Math.max(right, 1), height: Math.max(bottom, 1) };
}

function scaleAndCenter(layout: BodyLayout, width: number, height: number): BodyLayout {
  const box = compositionBounds(layout);
  const scale = Math.min(width / box.width, height / box.height, 1);
  const minDiameter = Math.min(...layout.orbs.map((orb) => orb.diameter), BODY_ORB_MIN);
  const floor = minDiameter > 0 ? Math.min(1, 48 / minDiameter) : 1;
  const safeScale = scale < 1 && minDiameter * scale < 48 ? Math.max(scale, floor) : scale;
  const scaledMembranes = layout.membranes.map((item) => ({ ...item, x: item.x * safeScale, y: item.y * safeScale, width: item.width * safeScale, height: item.height * safeScale }));
  const scaledOrbs = layout.orbs.map((item) => ({ ...item, x: item.x * safeScale, y: item.y * safeScale, diameter: item.diameter * safeScale }));
  const scaled = { ...layout, membranes: scaledMembranes, orbs: scaledOrbs };
  const fitted = compositionBounds(scaled);
  const dx = (width - fitted.width) / 2;
  const dy = (height - fitted.height) / 2;
  return {
    width,
    height,
    focusId: layout.focusId,
    membranes: scaled.membranes.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy })),
    orbs: scaled.orbs.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy })),
  };
}

function rootLayout(data: FinancialBodyData, width: number, height: number, unseenExpanded: boolean): BodyLayout {
  const membranes = data.roots.map((id) => nodeById(data.nodes, id)).filter((node): node is BodyNodeView => Boolean(node));
  const maxMagnitude = largestMagnitude(data.nodes);
  const laid = membranes.map((membrane) => layoutMembraneContents(data.nodes, membrane, 0, 0, maxMagnitude, unseenExpanded));
  const individual = laid.find((item) => item.membrane.label === "individual") ?? laid[0];
  const rest = laid.filter((item) => item !== individual);
  const membranesOut: BodyMembranePlace[] = [];
  const orbs: BodyOrbPlace[] = [];
  let cursorX = 0;
  if (individual) {
    membranesOut.push({ ...individual.membrane, x: 0, y: 0 });
    orbs.push(...individual.orbs);
    cursorX = individual.membrane.width + 28;
  }
  const restHeight = rest.reduce((sum, item) => sum + item.membrane.height, 0) + Math.max(rest.length - 1, 0) * 20;
  const individualHeight = individual?.membrane.height ?? 0;
  let cursorY = Math.max((individualHeight - restHeight) / 2, 0);
  for (const item of rest) {
    membranesOut.push({ ...item.membrane, x: cursorX, y: cursorY });
    orbs.push(...item.orbs.map((orb) => ({ ...orb, x: orb.x + cursorX, y: orb.y + cursorY })));
    cursorY += item.membrane.height + 20;
  }
  const clustered = attachUnseenCluster(membranesOut, orbs, data.nodes);
  return scaleAndCenter({ width: 1, height: 1, membranes: clustered.membranes, orbs: clustered.orbs, focusId: "" }, width, height);
}

function focusLayout(data: FinancialBodyData, focusId: string, width: number, height: number, unseenExpanded: boolean): BodyLayout {
  const focus = nodeById(data.nodes, focusId);
  if (!focus) return rootLayout(data, width, height, unseenExpanded);
  const maxMagnitude = largestMagnitude(data.nodes);
  if (focus.kind === "entity") {
    const laid = layoutMembraneContents(data.nodes, focus, 0, 0, maxMagnitude, unseenExpanded);
    const clustered = attachUnseenCluster([laid.membrane], laid.orbs, data.nodes.filter((node) => node.parentId === focus.id || node.id === focus.id));
    return scaleAndCenter({ width: laid.membrane.width, height: laid.membrane.height, membranes: clustered.membranes, orbs: clustered.orbs, focusId }, width, height);
  }
  const diameter = Math.min(width, height) * 0.5;
  const orbs: BodyOrbPlace[] = [{ id: focus.id, x: width / 2, y: height / 2, diameter, nested: false }];
  for (const child of childrenOf(data.nodes, focus.id)) {
    orbs.push({ id: child.id, x: width / 2, y: height / 2 + diameter * 0.16, diameter: diameter * 0.58, nested: true });
  }
  return { width, height, membranes: [], orbs, focusId };
}

export function layoutSilhouettes(width = BODY_FIELD_WIDTH, height = BODY_FIELD_HEIGHT): BodyLayout {
  const names = ["silhouette:income", "silhouette:cash", "silhouette:investments", "silhouette:debt"];
  const diameter = 92;
  const gap = 56;
  const total = names.length * diameter + (names.length - 1) * gap;
  const start = (width - total) / 2 + diameter / 2;
  const y = height / 2;
  return {
    width,
    height,
    focusId: "",
    membranes: [],
    orbs: names.map((id, index) => ({ id, x: start + index * (diameter + gap), y, diameter, nested: false })),
  };
}

export function layoutFinancialBody(data: FinancialBodyData, focusId: string, width = BODY_FIELD_WIDTH, height = BODY_FIELD_HEIGHT, unseenExpanded = false): BodyLayout {
  if (focusId) return focusLayout(data, focusId, width, height, unseenExpanded);
  return rootLayout(data, width, height, unseenExpanded);
}

export function bodyParentId(data: FinancialBodyData, id: string): string {
  return nodeById(data.nodes, id)?.parentId ?? "";
}

export function bodyFocusPath(data: FinancialBodyData, focusId: string): BodyNodeView[] {
  const path: BodyNodeView[] = [];
  let current = focusId;
  while (current) {
    const node = nodeById(data.nodes, current);
    if (!node) break;
    path.unshift(node);
    current = node.parentId;
  }
  return path;
}

export function bodyOrbIsCompact(diameter: number): boolean {
  return diameter < COMPACT_BELOW;
}
