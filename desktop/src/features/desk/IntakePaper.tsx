export function IntakePaper({
  importing, parked, filename, left, top,
}: {
  importing: boolean;
  parked: boolean;
  filename: string;
  left: number;
  top: number;
}) {
  if (!importing && !parked) return null;
  const name = filename.trim() || "Statement";
  return <aside className={parked ? "body-intake-sheet body-intake-sheet-parked" : "body-intake-sheet body-intake-sheet-ghost"} style={{ left: `${left}px`, top: `${top}px` }} role="status" aria-label={parked ? "Saved. No reader chosen." : "Importing statement"}>
    <p className="body-intake-name">{name}</p>
    <p className="body-intake-state">{parked ? "Saved. No reader chosen." : "Importing"}</p>
  </aside>;
}
