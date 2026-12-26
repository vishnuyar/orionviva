import type { AccountLedgerData } from "./types";

export type SpatialWeightInput = { id: string; display: string; grade: string };
export type SpatialOrbInput = SpatialWeightInput & { kind: string };
export type SpatialOrbLabel = "inside" | "outside";
export type SpatialOrb = { id: string; x: number; y: number; diameter: number; label: SpatialOrbLabel; missing: boolean };
export type SpatialOrbLayout = { orbs: SpatialOrb[]; width: number; height: number };
export type CoverageCellState = "covered" | "fog";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RECENT_MONTHS = 6;
export const ORB_MIN_DIAMETER = 48;
export const ORB_MAX_DIAMETER = 210;
export const ORB_INSIDE_LABEL_DIAMETER = 128;
export const ORB_FIELD_WIDTH = 1104;
const ORB_GAP = 16;
export const ORB_LABEL_WIDTH = 132;
export const ORB_LABEL_HEIGHT = 68;
const CLUSTER_GAP = 28;

function isoDay(value: string): boolean {
  return value.length === 10 && value[4] === "-" && value[7] === "-";
}

function isoMonth(value: string): boolean {
  return value.length === 7 && value[4] === "-";
}

// Magnitude comes from the display the vault already formatted. A blank display
// is missing, never a zero this side invented.
export function displayMagnitude(display: string): number | null {
  const text = display.trim();
  if (!text) return null;
  let digits = "";
  let seenDot = false;
  for (const char of text) {
    if (char >= "0" && char <= "9") digits += char;
    else if (char === "." && !seenDot) {
      digits += char;
      seenDot = true;
    }
  }
  if (!digits || digits === ".") return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

function presentMagnitudes(accounts: readonly SpatialWeightInput[]): number[] {
  const values: number[] = [];
  for (const account of accounts) {
    if (!account.display.trim() || account.grade === "unavailable") continue;
    const magnitude = displayMagnitude(account.display);
    if (magnitude !== null) values.push(magnitude);
  }
  return values;
}

function largestPresent(accounts: readonly SpatialWeightInput[]): number {
  const present = presentMagnitudes(accounts);
  let max = 0;
  for (const value of present) if (value > max) max = value;
  return max;
}

export function accountBalanceMissing(account: SpatialWeightInput): boolean {
  return !account.display.trim() || account.grade === "unavailable" || displayMagnitude(account.display) === null;
}

// Area follows abs(balance): radius tracks the square root of the magnitude.
// Missing balances keep the minimum clickable size and are never treated as zero.
export function orbDiameter(account: SpatialWeightInput, maxMagnitude: number): number {
  if (accountBalanceMissing(account) || maxMagnitude <= 0) return ORB_MIN_DIAMETER;
  const magnitude = displayMagnitude(account.display) ?? 0;
  const scaled = ORB_MAX_DIAMETER * Math.sqrt(magnitude / maxMagnitude);
  if (scaled < ORB_MIN_DIAMETER) return ORB_MIN_DIAMETER;
  if (scaled > ORB_MAX_DIAMETER) return ORB_MAX_DIAMETER;
  return scaled;
}

export function orbLabelPlacement(diameter: number): SpatialOrbLabel {
  return diameter >= ORB_INSIDE_LABEL_DIAMETER ? "inside" : "outside";
}

function orbCluster(kind: string): "cash" | "liability" {
  return kind.trim().toLowerCase() === "liability" ? "liability" : "cash";
}

type PackedOrb = { id: string; x: number; y: number; diameter: number; pack: number; label: SpatialOrbLabel; missing: boolean };

function packRadius(diameter: number, label: SpatialOrbLabel): number {
  const extra = label === "outside" ? ORB_LABEL_HEIGHT / 2 : 0;
  return diameter / 2 + extra;
}

function hits(placed: readonly PackedOrb[], x: number, y: number, pack: number): boolean {
  for (const other of placed) {
    const dx = x - other.x;
    const dy = y - other.y;
    const need = other.pack + pack + ORB_GAP;
    if (dx * dx + dy * dy < need * need - 0.01) return true;
  }
  return false;
}

function tangentPair(left: PackedOrb, right: PackedOrb, pack: number): { x: number; y: number }[] {
  const r1 = left.pack + pack + ORB_GAP;
  const r2 = right.pack + pack + ORB_GAP;
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance <= 0 || distance > r1 + r2 || distance < Math.abs(r1 - r2)) return [];
  const along = (r1 * r1 - r2 * r2 + distance * distance) / (2 * distance);
  const heightSq = r1 * r1 - along * along;
  if (heightSq < 0) return [];
  const height = Math.sqrt(heightSq);
  const mx = left.x + (along * dx) / distance;
  const my = left.y + (along * dy) / distance;
  const rx = (-dy * height) / distance;
  const ry = (dx * height) / distance;
  return [{ x: mx + rx, y: my + ry }, { x: mx - rx, y: my - ry }];
}

function candidateScore(x: number, y: number): number {
  return x * x + y * y + y * 0.15;
}

function placeNext(placed: PackedOrb[], orb: PackedOrb): void {
  if (!placed.length) {
    orb.x = 0;
    orb.y = 0;
    placed.push(orb);
    return;
  }
  if (placed.length === 1) {
    orb.x = placed[0].pack + orb.pack + ORB_GAP;
    orb.y = 0;
    placed.push(orb);
    return;
  }
  let best: { x: number; y: number; score: number } | null = null;
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      for (const point of tangentPair(placed[i], placed[j], orb.pack)) {
        if (hits(placed, point.x, point.y, orb.pack)) continue;
        const score = candidateScore(point.x, point.y);
        if (!best || score < best.score - 0.001 || (Math.abs(score - best.score) <= 0.001 && (point.y < best.y || (point.y === best.y && point.x < best.x)))) {
          best = { x: point.x, y: point.y, score };
        }
      }
    }
  }
  if (!best) {
    const last = placed[placed.length - 1];
    best = { x: last.x + last.pack + orb.pack + ORB_GAP, y: last.y, score: 0 };
  }
  orb.x = best.x;
  orb.y = best.y;
  placed.push(orb);
}

function boundsOf(placed: readonly PackedOrb[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const orb of placed) {
    const half = orb.diameter / 2;
    const labelHalf = orb.label === "outside" ? Math.max(half, ORB_LABEL_WIDTH / 2) : half;
    const left = orb.x - labelHalf;
    const right = orb.x + labelHalf;
    const top = orb.y - half;
    const bottom = orb.y + half + (orb.label === "outside" ? ORB_LABEL_HEIGHT : 0);
    if (left < minX) minX = left;
    if (top < minY) minY = top;
    if (right > maxX) maxX = right;
    if (bottom > maxY) maxY = bottom;
  }
  return { minX, minY, maxX, maxY };
}

function packCluster(items: readonly PackedOrb[]): PackedOrb[] {
  const ranked = [...items].sort((left, right) => right.diameter - left.diameter || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const placed: PackedOrb[] = [];
  for (const item of ranked) placeNext(placed, { ...item });
  if (!placed.length) return [];
  const box = boundsOf(placed);
  return placed.map((orb) => ({ ...orb, x: orb.x - box.minX, y: orb.y - box.minY }));
}

function shiftCluster(placed: readonly PackedOrb[], dx: number, dy: number): PackedOrb[] {
  return placed.map((orb) => ({ ...orb, x: orb.x + dx, y: orb.y + dy }));
}

function wrapCluster(items: readonly PackedOrb[], fieldWidth: number): PackedOrb[] {
  const ranked = [...items].sort((left, right) => right.diameter - left.diameter || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const placed: PackedOrb[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  for (const item of ranked) {
    const width = item.label === "outside" ? Math.max(item.diameter, ORB_LABEL_WIDTH) : item.diameter;
    const height = item.diameter + (item.label === "outside" ? ORB_LABEL_HEIGHT : 0);
    if (cursorX > 0 && cursorX + width > fieldWidth) {
      cursorX = 0;
      cursorY += rowHeight + ORB_GAP;
      rowHeight = 0;
    }
    placed.push({ ...item, x: cursorX + width / 2, y: cursorY + item.diameter / 2 });
    cursorX += width + ORB_GAP;
    if (height > rowHeight) rowHeight = height;
  }
  return placed;
}

function layoutCluster(items: readonly PackedOrb[], fieldWidth: number): PackedOrb[] {
  const packed = packCluster(items);
  if (!packed.length) return [];
  const box = boundsOf(packed);
  if (box.maxX - box.minX <= fieldWidth) return packed;
  return wrapCluster(items, fieldWidth);
}

// Deterministic circle packing. Cash sits left of cards and liabilities.
export function layoutSpatialOrbs(accounts: readonly SpatialOrbInput[], fieldWidth = ORB_FIELD_WIDTH): SpatialOrbLayout {
  const maxMagnitude = largestPresent(accounts);
  const prepared: PackedOrb[] = accounts.map((account) => {
    const diameter = orbDiameter(account, maxMagnitude);
    const label = orbLabelPlacement(diameter);
    return { id: account.id, x: 0, y: 0, diameter, pack: packRadius(diameter, label), label, missing: accountBalanceMissing(account) };
  });
  const kindById = new Map(accounts.map((account) => [account.id, account.kind]));
  const cash = layoutCluster(prepared.filter((orb) => orbCluster(kindById.get(orb.id) ?? "") === "cash"), fieldWidth);
  const liability = layoutCluster(prepared.filter((orb) => orbCluster(kindById.get(orb.id) ?? "") === "liability"), fieldWidth);
  const placed: PackedOrb[] = [];
  if (cash.length) placed.push(...cash);
  if (liability.length) {
    if (!cash.length) placed.push(...liability);
    else {
      const cashBox = boundsOf(cash);
      const liabilityBox = boundsOf(liability);
      const sideBySide = cashBox.maxX + CLUSTER_GAP + (liabilityBox.maxX - liabilityBox.minX) <= fieldWidth;
      if (sideBySide) placed.push(...shiftCluster(liability, cashBox.maxX + CLUSTER_GAP - liabilityBox.minX, 0));
      else placed.push(...shiftCluster(liability, 0, cashBox.maxY + CLUSTER_GAP - liabilityBox.minY));
    }
  }
  if (!placed.length) return { orbs: [], width: 0, height: 0 };
  const box = boundsOf(placed);
  const width = Math.max(box.maxX - box.minX, 1);
  const height = Math.max(box.maxY - box.minY, 1);
  const orbs = placed.map((orb) => ({
    id: orb.id,
    x: orb.x - orb.diameter / 2 - box.minX,
    y: orb.y - orb.diameter / 2 - box.minY,
    diameter: orb.diameter,
    label: orb.label,
    missing: orb.missing,
  }));
  return { orbs, width, height };
}

function monthEnd(month: string): string | null {
  if (!isoMonth(month)) return null;
  const start = new Date(`${month}-01T00:00:00Z`);
  if (!Number.isFinite(start.valueOf()) || start.toISOString().slice(0, 7) !== month) return null;
  start.setUTCMonth(start.getUTCMonth() + 1);
  start.setUTCDate(0);
  return start.toISOString().slice(0, 10);
}

function shiftMonth(month: string, delta: number): string | null {
  if (!isoMonth(month)) return null;
  const start = new Date(`${month}-01T00:00:00Z`);
  if (!Number.isFinite(start.valueOf()) || start.toISOString().slice(0, 7) !== month) return null;
  start.setUTCMonth(start.getUTCMonth() + delta);
  return start.toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  if (!isoMonth(month)) return month;
  const index = Number(month.slice(5, 7)) - 1;
  return MONTH_LABELS[index] ?? month;
}

export function recentMonthKeys(anchor: string, count = RECENT_MONTHS): string[] {
  const end = isoDay(anchor) ? anchor.slice(0, 7) : isoMonth(anchor) ? anchor : "";
  if (!end) return [];
  const months: string[] = [];
  for (let step = count - 1; step >= 0; step -= 1) {
    const month = shiftMonth(end, -step);
    if (month) months.push(month);
  }
  return months;
}

function overlaps(from: string, to: string, month: string): boolean {
  const start = `${month}-01`;
  const end = monthEnd(month);
  return Boolean(end && from <= end && to >= start);
}

// Covered only when a ledger run overlaps the month. Anything else stays fog.
export function coverageCellState(month: string, coverage: AccountLedgerData["coverage"] | null): CoverageCellState {
  if (!coverage || coverage.state === "unavailable") return "fog";
  for (const run of coverage.runs) {
    if (overlaps(run.from, run.to, month)) return "covered";
  }
  return "fog";
}

export function dateInMonth(date: string, month: string): boolean {
  return isoMonth(month) && date.length >= 7 && date.slice(0, 7) === month;
}

export function periodOverlapsMonth(from: string, to: string, month: string): boolean {
  return overlaps(from, to, month);
}
