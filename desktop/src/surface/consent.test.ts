import { describe, expect, it } from "vitest";
import { importConsent, modelConsent, settlementCopy, vaultConsent } from "./consent";

describe("consent scope", () => {
  it("names the chosen files, count, and unread account or period", () => {
    const request = importConsent(["/chosen/first.pdf", "/chosen/second.pdf"]);
    expect(request.facts).toEqual([
      { label: "Files", value: "first.pdf, second.pdf" },
      { label: "Count", value: "2" },
      { label: "Account", value: "Read from the statement after import." },
      { label: "Period", value: "Read from the statement after import." },
    ]);
    expect(request.staysLocal).toContain("This vault");
    expect(request.leaves).toEqual([]);
  });

  it("shows the locked facts that would leave and what stays local", () => {
    const request = modelConsent("What is my net worth?", [{ label: "Net worth", value: "USD 4.00" }], "a-pinned-1");
    expect(request.facts[0]).toEqual({ label: "Question", value: "What is my net worth?" });
    expect(request.leaves).toEqual(["Net worth: USD 4.00"]);
    expect(request.staysLocal).toContain("The vault");
    expect(request.keepLocalLabel).toBe("Keep local");
  });

  it("describes a vault close without sending anything", () => {
    const request = vaultConsent("close");
    expect(request.title).toBe("Close this vault?");
    expect(request.leaves).toEqual([]);
    expect(settlementCopy("vault", "declined")).toBe("Declined. The vault is unchanged.");
  });
});
