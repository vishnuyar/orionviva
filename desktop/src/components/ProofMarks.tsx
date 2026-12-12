import type { ProofPresentation } from "../surface/types";

const CUES: Readonly<Record<string, string>> = {
  conflict: "Records disagree",
  uncertain_basis: "Not verified",
  inexact: "Rounded",
  caveat: "Has a limit",
  stale_boundary: "Out of date",
  mixed_vintage: "Mixed dates",
  incomplete_coverage: "Incomplete",
  missing_evidence: "Needs evidence",
};

export function proofCues(reasons: readonly string[]): string[] {
  const seen = new Set<string>();
  const cues: string[] = [];
  for (const reason of reasons) {
    const cue = CUES[reason];
    if (!cue || seen.has(cue)) continue;
    seen.add(cue);
    cues.push(cue);
  }
  return cues;
}

export function ProofMarks({ proof, show }: { proof: ProofPresentation; show: boolean }) {
  if (!show || proof.emphasis !== "required") return null;
  const cues = proofCues(proof.reasons);
  if (!cues.length) return null;
  return <span className="proof-marks">{cues.map((cue) => <span className="proof-mark" key={cue}>{cue}</span>)}</span>;
}
