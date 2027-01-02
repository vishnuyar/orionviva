import { useState } from "react";
import { anatomyBody, bodyHasLiveNodes, bodyNodeSlot, emptySilhouetteBody } from "../../surface/body-anatomy";
import { bodyFocusPath, bodyOrbIsCompact, bodyParentId, layoutFinancialBody, layoutSilhouettes, BODY_FIELD_HEIGHT, BODY_FIELD_WIDTH } from "../../surface/body-layout";
import type { BodyNodeView, FeatureResult, FinancialBodyData } from "../../surface/types";
import { BodyThreads } from "./BodyThreads";

function roleClass(role: BodyNodeView["role"]): string {
  if (role === "liquidity") return "body-role-liquidity";
  if (role === "growth" || role === "real_asset") return "body-role-growth";
  if (role === "secured_obligation") return "body-role-secured";
  if (role === "high_friction_drag") return "body-role-drag";
  if (role === "income_source") return "body-role-income";
  if (role === "protection") return "body-role-protection";
  return "body-role-membrane";
}

function vitalityClass(vitality: BodyNodeView["vitality"]): string {
  if (vitality === "strain") return "body-vitality-strain";
  if (vitality === "watch") return "body-vitality-watch";
  return "body-vitality-calm";
}

function clarityClass(node: BodyNodeView): string {
  if (node.presence === "present_stale") return "body-clarity-stale";
  if (node.presence === "inferred_absent") return "body-clarity-ghost";
  return "body-clarity-fresh";
}

function nodeLabel(node: BodyNodeView): string {
  if (node.presence === "inferred_absent") return node.inferredFrom ? `${spokenName(node.name)}. Inferred from ${node.inferredFrom}` : `${spokenName(node.name)}. Statement not in this vault`;
  if (node.figure?.display) return `${spokenName(node.name)}, ${node.figure.display}`;
  return spokenName(node.name);
}

function whisper(node: BodyNodeView): string[] {
  const lines = [spokenName(node.name)];
  if (node.figure?.display) lines.push(node.figure.display);
  else if (node.presence === "inferred_absent") lines.push(node.inferredFrom ? `Inferred from ${node.inferredFrom}` : "Statement not in this vault");
  if (node.figure?.asOf) lines.push(`As of ${node.figure.asOf}`);
  if (node.figure?.filename || node.figure?.docId) lines.push(`Source ${node.figure.filename || node.figure.docId}`);
  if (node.ageCue) lines.push(node.ageCue);
  if (node.rollup?.grossAssetsDisplay) lines.push(`Gross ${node.rollup.grossAssetsDisplay}`);
  if (node.rollup?.grossLiabilitiesDisplay) lines.push(`Nested liability ${node.rollup.grossLiabilitiesDisplay}`);
  if (node.rollup?.netEquityDisplay) lines.push(`Equity ${node.rollup.netEquityDisplay}`);
  return lines;
}

function internalCode(name: string): boolean {
  return /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(name.trim());
}

function visibleBody(data: FinancialBodyData): FinancialBodyData {
  const declared = data.nodes.filter((node) => node.presence === "inferred_absent" && !node.id.startsWith("ghost:"));
  const descriptions = new Set(declared.map((node) => node.inferredFrom).filter((item) => item.trim().length > 0));
  const hasMortgage = data.nodes.some((node) => node.role === "secured_obligation" && node.presence !== "inferred_absent");
  return {
    ...data,
    nodes: data.nodes.filter((node) => {
      if (internalCode(node.name)) return false;
      if (!node.id.startsWith("ghost:")) return true;
      if (descriptions.has(node.inferredFrom)) return false;
      if (hasMortgage && node.inferredFrom.toLowerCase().includes("mortgage")) return false;
      return true;
    }),
  };
}

function spokenName(name: string): string {
  const cleaned = name.replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || name;
}

function shortName(name: string): string {
  name = spokenName(name);
  if (name === "Primary residence") return "Home";
  if (name === "Harborline Checking") return "Checking";
  if (name === "Fieldstone Savings") return "Savings";
  if (name === "Lumenfield 401(k)") return "401(k)";
  if (name === "Stonepath mortgage") return "Mortgage";
  if (name === "Harborline Card") return "Card";
  if (name === "Northline HSA") return "HSA";
  if (name === "Ridgeline personal loan") return "Loan";
  if (name === "Lumenfield wages") return "Wages";
  if (name === "Household joint checking") return "Joint cash";
  if (name === "Trust reserve") return "Reserve";
  if (name.startsWith("Hearth Cover")) return "Cover";
  return name;
}

function membraneTitle(label: string): string {
  if (label === "individual") return "Individual";
  if (label === "joint") return "Joint";
  if (label === "trust") return "Trust";
  return label;
}

export function FinancialBody({ result }: { result: FeatureResult<FinancialBodyData> }) {
  const [focusId, setFocusId] = useState("");
  const [hoverId, setHoverId] = useState("");
  const [anatomy, setAnatomy] = useState(false);
  if (result.state !== "ready" && result.state !== "partial" && result.state !== "needs_input") return null;
  const live = visibleBody(result.data);
  const empty = !bodyHasLiveNodes(live);
  const data = empty ? emptySilhouetteBody() : anatomy ? anatomyBody(live) : live;
  const layout = empty ? layoutSilhouettes(BODY_FIELD_WIDTH, BODY_FIELD_HEIGHT) : layoutFinancialBody(data, focusId, BODY_FIELD_WIDTH, focusId ? 420 : BODY_FIELD_HEIGHT);
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  const focused = focusId ? byId.get(focusId) ?? null : null;
  const path = empty ? [] : bodyFocusPath(data, focusId);
  const declared = focusId ? data.declaredAbsent.filter((node) => node.parentId === focusId) : [];
  return <section className="financial-body" aria-label="Financial Body">
    <div className="financial-body-crumb">
      {path.length ? <button type="button" className="text-button" onClick={() => setFocusId(bodyParentId(data, focusId))}>The Body</button> : <span>The Body</span>}
      {path.map((node) => <span key={node.id}><span className="financial-body-crumb-sep">›</span><button type="button" className="text-button" onClick={() => setFocusId(node.id)}>{spokenName(node.name)}</button></span>)}
      {empty ? null : <button type="button" className="text-button financial-body-anatomy" aria-pressed={anatomy} onClick={() => { setAnatomy((value) => !value); setFocusId(""); }}>Full anatomy{" "}<span className="financial-body-anatomy-state">{anatomy ? "on" : "off"}</span></button>}
    </div>
    <div className="financial-body-stage" style={{ width: `${layout.width}px`, height: `${layout.height}px` }} onClick={() => setFocusId("")}>
      {layout.membranes.map((membrane) => <button type="button" key={membrane.id} className={`body-membrane body-membrane-${membrane.label}`} style={{ left: `${membrane.x}px`, top: `${membrane.y}px`, width: `${membrane.width}px`, height: `${membrane.height}px` }} aria-label={membraneTitle(membrane.label)} onClick={(event) => { event.stopPropagation(); setFocusId(membrane.id); }}>
        <span className="body-membrane-label">{membraneTitle(membrane.label)}</span>
      </button>)}
      <BodyThreads connections={data.connections} orbs={layout.orbs} focusId={focusId} hoverId={hoverId} width={layout.width} height={layout.height} />
      {layout.orbs.map((orb) => {
        const node = byId.get(orb.id);
        if (!node || node.kind === "entity") return null;
        const compact = bodyOrbIsCompact(orb.diameter) && !orb.nested;
        const slot = bodyNodeSlot(node);
        return <button type="button" key={node.id} className={`body-orb ${roleClass(node.role)} ${vitalityClass(node.vitality)} ${clarityClass(node)} ${orb.nested ? "body-orb-nested" : ""} ${compact ? "body-orb-compact" : ""} ${node.kind === "real_asset" ? "body-orb-home" : ""} ${slot !== "live" ? "body-orb-template" : ""}`} style={{ left: `${orb.x - orb.diameter / 2}px`, top: `${orb.y - orb.diameter / 2}px`, width: `${orb.diameter}px`, height: `${orb.diameter}px` }} aria-label={slot === "live" ? nodeLabel(node) : node.name} onMouseEnter={() => setHoverId(node.id)} onMouseLeave={() => setHoverId("")} onClick={(event) => { event.stopPropagation(); if (!empty && slot === "live") setFocusId(node.id); }}>
          <span className="body-orb-name">{slot === "live" ? shortName(node.name) : node.name}</span>
          {node.figure?.display && !(orb.nested && orb.diameter < 110 && !focusId) ? <span className="body-orb-figure">{node.figure.display}</span> : null}
          {!node.figure?.display && slot === "live" ? <span className="body-orb-ghost-label">{compact ? "No statement" : (node.inferredFrom || "Statement not in this vault")}</span> : null}
          {slot === "template" ? <span className="body-orb-ghost-label">Slot</span> : null}
          {node.ageCue ? <span className="body-orb-age">{node.ageCue}</span> : null}
        </button>;
      })}
    </div>
    {focused && focused.kind !== "entity" ? <div className="financial-body-whisper"><p>{whisper(focused).join(" · ")}</p></div> : null}
    {focused?.kind === "entity" && focused.rollup?.netEquityDisplay ? <div className="financial-body-whisper"><p>{focused.name} · Equity {focused.rollup.netEquityDisplay}</p></div> : null}
    {declared.length ? <ul className="financial-body-absent">{declared.map((node) => <li key={node.id}>{spokenName(node.name)}</li>)}</ul> : null}
  </section>;
}
