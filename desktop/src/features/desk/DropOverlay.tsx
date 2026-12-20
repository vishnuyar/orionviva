export function DropOverlay({ active }: { active: boolean }) {
  if (!active) return null;
  return <div className="desk-drop-overlay" role="status" aria-live="polite"><p>Drop statements onto the Desk</p></div>;
}
