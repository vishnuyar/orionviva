import type { Destination } from "../surface/types";

// Horizon commands are exact words, not questions. A sentence that merely
// mentions accounts still goes to the conversation path.
const COMMANDS: Record<string, Destination | "close" | "ask"> = {
  ask: "ask",
  desk: "overview",
  overview: "overview",
  accounts: "accounts",
  account: "accounts",
  transactions: "activity",
  activity: "activity",
  statements: "documents",
  documents: "documents",
  review: "review",
  plans: "plans",
  settings: "trust",
  trust: "trust",
  "trust & settings": "trust",
  "close vault": "close",
  close: "close",
};

export function deskCommand(said: string): Destination | "close" | "ask" | null {
  return COMMANDS[said.trim().toLowerCase()] ?? null;
}
