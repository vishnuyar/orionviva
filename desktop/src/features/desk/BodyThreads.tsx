import type { BodyConnectionView } from "../../surface/types";
import type { BodyOrbPlace } from "../../surface/body-layout";

function orbCenter(orbs: readonly BodyOrbPlace[], id: string): BodyOrbPlace | undefined {
  return orbs.find((orb) => orb.id === id);
}

function curve(from: BodyOrbPlace, to: BodyOrbPlace): string {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2 - 28;
  return `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;
}

export function BodyThreads({ connections, orbs, focusId, hoverId, width, height, litIds = [], brightenFlows = false }: {
  connections: readonly BodyConnectionView[];
  orbs: readonly BodyOrbPlace[];
  focusId: string;
  hoverId: string;
  width: number;
  height: number;
  litIds?: readonly string[];
  brightenFlows?: boolean;
}) {
  const active = focusId || hoverId;
  const lit = new Set(litIds);
  return <svg className="body-threads" width={width} height={height} aria-hidden="true">
    {connections.map((connection) => {
      const from = orbCenter(orbs, connection.fromId);
      const to = orbCenter(orbs, connection.toId);
      if (!from || !to) return null;
      const viewpointLit = lit.size > 0 && lit.has(connection.fromId) && lit.has(connection.toId);
      const involved = viewpointLit || !active || connection.fromId === active || connection.toId === active;
      const rest = connection.type === "flow" && !active && !lit.size;
      if (!rest && !involved) return null;
      if (!rest && active && !involved && !viewpointLit) return null;
      const visible = rest || involved;
      if (!visible) return null;
      const tone = brightenFlows && connection.type === "flow" ? " body-thread-bright" : viewpointLit || (!rest && involved) ? " body-thread-focus" : " body-thread-rest";
      const fade = lit.size > 0 && !viewpointLit ? " body-thread-recede" : "";
      return <path key={connection.id} className={`body-thread body-thread-${connection.type}${tone}${fade}`} d={curve(from, to)} />;
    })}
  </svg>;
}
