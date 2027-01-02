import { describe, expect, it } from "vitest";
import { ratioPercent } from "./ratio";

describe("ratioPercent", () => {
  it("writes utilization as a percentage", () => {
    expect(ratioPercent("0.0884")).toBe("8.8%");
    expect(ratioPercent("0.30")).toBe("30%");
    expect(ratioPercent("0.1417")).toBe("14.2%");
  });
});
