import type { AccountLedgerData } from "./types";

export type SpatialWeightInput = { id: string; display: string; grade: string };
export type SpatialTile = { id: string; x: number; y: number; w: number; h: number };
export type CoverageCellState = "covered" | "fog";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RECENT_MONTHS = 6;
const FLOOR_DIVISOR = 3;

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

function layoutFloor(accounts: readonly SpatialWeightInput[]): number {
  const present = presentMagnitudes(accounts);
  if (!present.length) return 1;
  let max = present[0];
  for (const value of present) if (value > max) max = value;
  const floor = max / FLOOR_DIVISOR;
  return floor > 0 ? floor : 1;
}

// Area follows the live display magnitude. A missing balance keeps a floor so
// the account stays on the field; the floor is not shown as a figure.
export function spatialWeight(account: SpatialWeightInput, floor: number): number {
  if (!account.display.trim() || account.grade === "unavailable") return floor;
  const magnitude = displayMagnitude(account.display);
  if (magnitude === null) return floor;
  return magnitude > floor ? magnitude : floor;
}

export function spatialWeights(accounts: readonly SpatialWeightInput[]): { id: string; weight: number }[] {
  const floor = layoutFloor(accounts);
  return accounts.map((account) => ({ id: account.id, weight: spatialWeight(account, floor) }));
}

function worstRatio(row: readonly number[], side: number, sum: number): number {
  if (!row.length || side <= 0 || sum <= 0) return Number.POSITIVE_INFINITY;
  let max = row[0];
  let min = row[0];
  for (const value of row) {
    if (value > max) max = value;
    if (value < min) min = value;
  }
  const side2 = side * side;
  const sum2 = sum * sum;
  return Math.max((side2 * max) / sum2, sum2 / (side2 * min));
}

function placeRow(row: readonly { id: string; weight: number }[], x: number, y: number, w: number, h: number, tiles: SpatialTile[]): { x: number; y: number; w: number; h: number } {
  let sum = 0;
  for (const item of row) sum += item.weight;
  if (sum <= 0) return { x, y, w, h };
  if (w >= h) {
    const rowHeight = (sum / (w * h)) * h;
    let cursor = x;
    for (const item of row) {
      const tileWidth = (item.weight / sum) * w;
      tiles.push({ id: item.id, x: cursor, y, w: tileWidth, h: rowHeight });
      cursor += tileWidth;
    }
    return { x, y: y + rowHeight, w, h: h - rowHeight };
  }
  const rowWidth = (sum / (w * h)) * w;
  let cursor = y;
  for (const item of row) {
    const tileHeight = (item.weight / sum) * h;
    tiles.push({ id: item.id, x, y: cursor, w: rowWidth, h: tileHeight });
    cursor += tileHeight;
  }
  return { x: x + rowWidth, y, w: w - rowWidth, h };
}

function bandedTiles(ranked: readonly { id: string; weight: number }[]): SpatialTile[] {
  const max = ranked[0].weight;
  const large = ranked.filter((item) => item.weight > max * 0.4);
  const small = ranked.filter((item) => item.weight <= max * 0.4);
  if (!small.length || !large.length) return [];
  let largeTotal = 0;
  for (const item of large) largeTotal += item.weight;
  let smallTotal = 0;
  for (const item of small) smallTotal += item.weight;
  const top = 72;
  const tiles: SpatialTile[] = [];
  let cursor = 0;
  for (const item of large) {
    const width = (item.weight / largeTotal) * 100;
    tiles.push({ id: item.id, x: cursor, y: 0, w: width, h: top });
    cursor += width;
  }
  cursor = 0;
  for (const item of small) {
    const width = (item.weight / smallTotal) * 100;
    tiles.push({ id: item.id, x: cursor, y: top, w: width, h: 28 });
    cursor += width;
  }
  return tiles;
}

// Squarified treemap in a 0–100 field. Tile area tracks the supplied weight.
// When one balance would collapse to a thin strip, the smaller accounts take a
// readable lower band instead.
export function layoutSpatialTiles(items: readonly { id: string; weight: number }[]): SpatialTile[] {
  const ranked = [...items].filter((item) => item.weight > 0).sort((left, right) => right.weight - left.weight);
  if (!ranked.length) return [];
  if (ranked.length > 1 && ranked[ranked.length - 1].weight <= ranked[0].weight * 0.4) {
    const banded = bandedTiles(ranked);
    if (banded.length) return banded;
  }
  let total = 0;
  for (const item of ranked) total += item.weight;
  const scaled = ranked.map((item) => ({ id: item.id, weight: (item.weight / total) * 10000 }));
  const tiles: SpatialTile[] = [];
  let box = { x: 0, y: 0, w: 100, h: 100 };
  let row: { id: string; weight: number }[] = [];
  let index = 0;
  while (index < scaled.length) {
    const next = scaled[index];
    const side = Math.min(box.w, box.h);
    const currentWeights = row.map((item) => item.weight);
    let currentSum = 0;
    for (const value of currentWeights) currentSum += value;
    const candidate = [...currentWeights, next.weight];
    const candidateSum = currentSum + next.weight;
    if (!row.length || worstRatio(candidate, side, candidateSum) <= worstRatio(currentWeights, side, currentSum)) {
      row.push(next);
      index += 1;
      continue;
    }
    box = placeRow(row, box.x, box.y, box.w, box.h, tiles);
    row = [];
  }
  if (row.length) placeRow(row, box.x, box.y, box.w, box.h, tiles);
  return tiles;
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
