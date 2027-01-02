import { paperSpoken } from "../../surface/body-paper";
import type { BodyOrbPlace } from "../../surface/body-layout";
import type { BodyConnectionView, MovementView } from "../../surface/types";

const WHISPER_LIMIT = 16;

function midpoint(from: BodyOrbPlace, to: BodyOrbPlace, stack: number): { x: number; y: number } {
  return { x: (from.x + to.x) / 2, y: Math.max(from.y + from.diameter / 2, to.y + to.diameter / 2) + 18 + stack * 12 };
}

function whisperLine(movement: MovementView): string {
  const detail = paperSpoken(movement.description);
  return [movement.date, movement.display, detail].filter(Boolean).join(" · ");
}

export function BodyFlowWhispers({
  movements, connections, orbs,
}: {
  movements: readonly MovementView[];
  connections: readonly BodyConnectionView[];
  orbs: readonly BodyOrbPlace[];
}) {
  const seen = new Set<string>();
  const shown = movements.filter((movement) => {
    const thread = connections.find((connection) => connection.type === "flow" && (connection.fromId === movement.accountId || connection.toId === movement.accountId));
    const key = thread?.id || movement.accountId || movement.id;
    if (seen.has(key) || seen.size >= WHISPER_LIMIT) return false;
    seen.add(key);
    return true;
  });
  return <div className="body-flow-whispers" aria-label="Movements">
    {shown.map((movement, index) => {
      const orb = orbs.find((item) => item.id === movement.accountId);
      const thread = connections.find((connection) => connection.type === "flow" && (connection.fromId === movement.accountId || connection.toId === movement.accountId));
      const from = thread ? orbs.find((item) => item.id === thread.fromId) : orb;
      const to = thread ? orbs.find((item) => item.id === thread.toId) : orb;
      const place = from && to && thread ? midpoint(from, to, index) : orb ? { x: orb.x, y: orb.y + orb.diameter / 2 + 18 + index * 14 } : { x: 120 + index * 40, y: 56 + index * 16 };
      return <p key={movement.id} className="body-flow-whisper" style={{ left: `${place.x}px`, top: `${place.y}px` }}>{whisperLine(movement)}</p>;
    })}
  </div>;
}
