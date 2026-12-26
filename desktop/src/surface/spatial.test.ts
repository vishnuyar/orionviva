import { describe, expect, it } from "vitest";
import { coverageCellState, dateInMonth, displayMagnitude, layoutSpatialOrbs, ORB_INSIDE_LABEL_DIAMETER, ORB_MAX_DIAMETER, ORB_MIN_DIAMETER, orbDiameter, orbLabelPlacement, recentMonthKeys } from "./spatial";

function overlaps(left: { x: number; y: number; diameter: number }, right: { x: number; y: number; diameter: number }): boolean {
  const dx = (left.x + left.diameter / 2) - (right.x + right.diameter / 2);
  const dy = (left.y + left.diameter / 2) - (right.y + right.diameter / 2);
  const need = (left.diameter + right.diameter) / 2;
  return dx * dx + dy * dy < need * need - 0.5;
}

describe("spatial vault geometry", () => {
  it("reads magnitude from the supplied display and leaves a blank display missing", () => {
    expect(displayMagnitude("USD 12,500.00")).toBe(12500);
    expect(displayMagnitude("-USD 400.00")).toBe(400);
    expect(displayMagnitude("")).toBeNull();
    expect(displayMagnitude("   ")).toBeNull();
  });

  it("scales orb area with balance and clamps diameter to a clickable floor and ceiling", () => {
    const largest = { id: "savings", display: "USD 132,750.00", grade: "corroborated" };
    const checking = { id: "checking", display: "USD 115,501.70", grade: "corroborated" };
    const card = { id: "card", display: "USD 442.00", grade: "corroborated" };
    expect(orbDiameter(largest, 132750)).toBe(ORB_MAX_DIAMETER);
    expect(orbDiameter(checking, 132750)).toBeGreaterThan(190);
    expect(orbDiameter(checking, 132750)).toBeLessThan(ORB_MAX_DIAMETER);
    expect(orbDiameter(card, 132750)).toBe(ORB_MIN_DIAMETER);
    const areaRatio = (orbDiameter(largest, 132750) ** 2) / (orbDiameter(checking, 132750) ** 2);
    expect(areaRatio).toBeCloseTo(132750 / 115501.70, 1);
  });

  it("keeps a missing balance on the field at the minimum size without treating it as a present amount", () => {
    const missing = { id: "blank", display: "", grade: "unavailable" };
    expect(orbDiameter(missing, 120)).toBe(ORB_MIN_DIAMETER);
    const layout = layoutSpatialOrbs([
      { id: "cash", display: "USD 120.00", grade: "corroborated", kind: "depository" },
      { id: "blank", display: "", grade: "unavailable", kind: "savings" },
    ]);
    const blank = layout.orbs.find((orb) => orb.id === "blank");
    expect(blank?.missing).toBe(true);
    expect(blank?.diameter).toBe(ORB_MIN_DIAMETER);
    expect(layout.orbs.find((orb) => orb.id === "cash")?.diameter).toBe(ORB_MAX_DIAMETER);
  });

  it("places labels inside large orbs and outside small ones", () => {
    expect(orbLabelPlacement(ORB_MAX_DIAMETER)).toBe("inside");
    expect(orbLabelPlacement(ORB_INSIDE_LABEL_DIAMETER)).toBe("inside");
    expect(orbLabelPlacement(ORB_MIN_DIAMETER)).toBe("outside");
    const layout = layoutSpatialOrbs([
      { id: "savings", display: "USD 132,750.00", grade: "corroborated", kind: "savings" },
      { id: "card", display: "USD 442.00", grade: "corroborated", kind: "liability" },
    ]);
    expect(layout.orbs.find((orb) => orb.id === "savings")?.label).toBe("inside");
    expect(layout.orbs.find((orb) => orb.id === "card")?.label).toBe("outside");
  });

  it("packs several accounts without overlapping disks", () => {
    const layout = layoutSpatialOrbs([
      { id: "savings", display: "USD 132,750.00", grade: "corroborated", kind: "savings" },
      { id: "checking", display: "USD 115,501.70", grade: "corroborated", kind: "depository" },
      { id: "card", display: "USD 442.00", grade: "corroborated", kind: "liability" },
      { id: "one", display: "USD 80.00", grade: "corroborated", kind: "depository" },
      { id: "two", display: "USD 60.00", grade: "corroborated", kind: "depository" },
      { id: "three", display: "USD 40.00", grade: "corroborated", kind: "liability" },
    ]);
    expect(layout.orbs).toHaveLength(6);
    for (let i = 0; i < layout.orbs.length; i += 1) {
      for (let j = i + 1; j < layout.orbs.length; j += 1) {
        expect(overlaps(layout.orbs[i], layout.orbs[j]), `${layout.orbs[i].id} overlaps ${layout.orbs[j].id}`).toBe(false);
      }
    }
    expect(layout.width).toBeGreaterThan(ORB_MAX_DIAMETER);
    expect(layout.height).toBeGreaterThan(ORB_MAX_DIAMETER);
    expect(layout.height).toBeLessThan(520);
  });

  it("marks a month covered only when a ledger run overlaps it", () => {
    const coverage = { state: "gapped" as const, runs: [{ from: "2021-01-01", to: "2021-05-31", statementIds: ["stmt"] }], gaps: [{ from: "2021-06-01", to: "2021-06-30", reason: "missing_statement_coverage" as const }] };
    expect(coverageCellState("2021-05", coverage)).toBe("covered");
    expect(coverageCellState("2021-06", coverage)).toBe("fog");
    expect(coverageCellState("2021-06", null)).toBe("fog");
    expect(recentMonthKeys("2021-06-30")).toEqual(["2021-01", "2021-02", "2021-03", "2021-04", "2021-05", "2021-06"]);
  });

  it("places a dated entry in its month and leaves a blank date outside every month", () => {
    expect(dateInMonth("2021-06-30", "2021-06")).toBe(true);
    expect(dateInMonth("2021-05-31", "2021-06")).toBe(false);
    expect(dateInMonth("", "2021-06")).toBe(false);
  });
});
