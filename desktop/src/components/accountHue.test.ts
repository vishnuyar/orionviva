import { describe, expect, it } from "vitest";
import { accountHue } from "./accountHue";

describe("accountHue", () => {
  it("maps the kinds the vault actually reports onto the Stage 1 hues", () => {
    expect(accountHue("depository", "USD 1.00", "corroborated")).toBe("checking");
    expect(accountHue("investment", "USD 1.00", "verified")).toBe("investment");
    expect(accountHue("liability", "USD 1.00", "corroborated")).toBe("liability");
    expect(accountHue("checking", "USD 1.00", "verified")).toBe("checking");
    expect(accountHue("savings", "USD 1.00", "verified")).toBe("savings");
    expect(accountHue("depository", "USD 1.00", "corroborated", "Fieldstone Savings")).toBe("savings");
    expect(accountHue("depository", "USD 1.00", "corroborated", "Harborline Checking")).toBe("checking");
  });

  it("keeps a missing or unverified balance on the mist hue and never treats it as zero", () => {
    expect(accountHue("depository", "", "corroborated")).toBe("missing");
    expect(accountHue("liability", "USD 1.00", "unavailable")).toBe("missing");
  });
});
