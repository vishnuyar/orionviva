import { describe, expect, it } from "vitest";
import { deskCommand } from "./deskRouting";

describe("deskCommand", () => {
  it("routes exact Horizon words to existing views and leaves questions alone", () => {
    expect(deskCommand("accounts")).toBe("accounts");
    expect(deskCommand("Settings")).toBe("trust");
    expect(deskCommand("statements")).toBe("documents");
    expect(deskCommand("ask")).toBe("ask");
    expect(deskCommand("What are my accounts?")).toBeNull();
  });
});
