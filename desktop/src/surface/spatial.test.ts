import { describe, expect, it } from "vitest";
import { coverageCellState, dateInMonth, displayMagnitude, layoutSpatialTiles, recentMonthKeys, spatialWeights } from "./spatial";

describe("spatial vault geometry", () => {
  it("reads magnitude from the supplied display and leaves a blank display missing", () => {
    expect(displayMagnitude("USD 12,500.00")).toBe(12500);
    expect(displayMagnitude("-USD 400.00")).toBe(400);
    expect(displayMagnitude("")).toBeNull();
    expect(displayMagnitude("   ")).toBeNull();
  });

  it("gives a missing balance a layout floor without treating it as a present amount", () => {
    const weights = spatialWeights([
      { id: "cash", display: "USD 120.00", grade: "corroborated" },
      { id: "blank", display: "", grade: "unavailable" },
    ]);
    expect(weights[0].weight).toBe(120);
    expect(weights[1].weight).toBeGreaterThan(0);
    expect(weights[1].weight).toBe(40);
    expect(weights[1].weight).toBeLessThan(weights[0].weight);
  });

  it("lays tiles whose areas follow the supplied weights", () => {
    const tiles = layoutSpatialTiles([{ id: "large", weight: 60 }, { id: "small", weight: 40 }]);
    const large = tiles.find((tile) => tile.id === "large");
    const small = tiles.find((tile) => tile.id === "small");
    expect(large && small).toBeTruthy();
    expect((large!.w * large!.h) / (small!.w * small!.h)).toBeCloseTo(1.5, 5);
  });

  it("keeps a much smaller balance on a readable lower band", () => {
    const tiles = layoutSpatialTiles([{ id: "savings", weight: 120 }, { id: "card", weight: 20 }]);
    const card = tiles.find((tile) => tile.id === "card");
    expect(card?.h).toBeGreaterThanOrEqual(28);
    expect(card?.w).toBe(100);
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
