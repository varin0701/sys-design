import { useState } from 'react';
import { Handle, NodeToolbar, Position, type Node, type NodeProps } from '@xyflow/react';
import { ALLOWED_CONNECTIONS, type ComponentType, type NodeResult } from '../sim';
import { useSim } from '../SimContext';
import { formatNumber, formatPercent, formatRps } from '../format';
import { ComponentIcon } from './ComponentIcon';

export type ComponentNodeData = { kind: ComponentType; label: string };
export type ComponentNodeType = Node<ComponentNodeData, 'component'>;

function loadText(r: NodeResult): string {
  if (r.status === 'killed') return r.failedRps > 0 ? `${formatRps(r.failedRps)} failing here` : 'No traffic';
  if (r.status === 'idle') return 'No traffic';
  if (r.capacityRps === null) return formatRps(r.incomingRps);
  return `${formatNumber(r.incomingRps)} of ${formatRps(r.capacityRps)}`;
}

function statusText(r: NodeResult): string {
  if (r.status === 'killed') return 'Down';
  if (r.status === 'idle') return 'Not connected';
  if (r.deadEndRps > 0) return 'Nowhere to send requests';
  if (r.type === 'client') return 'Sending traffic';
  const used = `${formatPercent(r.utilization)} used`;
  if (r.droppedRps > 0) return `${used}, ${formatRps(r.droppedRps)} failing`;
  if (r.backlogGrowthRps && r.backlogGrowthRps > 0) {
    return `${used}, backlog +${formatNumber(r.backlogGrowthRps)}/s`;
  }
  if (r.status === 'critical') return `${used}, about to fail`;
  if (r.status === 'warn') return `${used}, little headroom`;
  return used;
}

export function ComponentNode({ id, data, selected }: NodeProps<ComponentNodeType>) {
  const { result, toggleKill, removeNode, duplicateNode } = useSim();
  const [hovered, setHovered] = useState(false);
  const r = result.nodes[id];
  // A node can render one frame before the simulation has seen it.
  if (!r) return <div className="node node--idle">{data.label}</div>;

  const canReceive = data.kind !== 'client';
  const canSend = ALLOWED_CONNECTIONS[data.kind].length > 0;
  const gauge = r.status === 'killed' || r.status === 'idle' ? 0 : Math.min(1, r.utilization);

  return (
    <div
      className={`node node--${r.status}${selected ? ' is-selected' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {canReceive && <Handle type="target" position={Position.Left} />}

      <div className="node__head">
        <ComponentIcon kind={data.kind} />
        <span className="node__label">{data.label}</span>
        <button
          type="button"
          className="node__tool nodrag"
          aria-label={`Duplicate ${data.label} with its connections`}
          title="Duplicate with the same connections"
          onClick={() => duplicateNode(id)}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
            <path d="M10.5 3.5v-1h-8v8h1" />
          </svg>
        </button>
        <button
          type="button"
          className="node__tool node__tool--remove nodrag"
          aria-label={`Delete ${data.label}`}
          title="Delete"
          onClick={() => removeNode(id)}
        >
          ×
        </button>
      </div>

      <div className="node__load">{loadText(r)}</div>
      {r.capacityRps !== null && (
        <div className="node__gauge" aria-hidden="true">
          <div style={{ width: `${gauge * 100}%` }} />
        </div>
      )}

      <div className="node__foot">
        <span className="node__status">{statusText(r)}</span>
        <button type="button" className="node__kill nodrag" onClick={() => toggleKill(id)}>
          {r.killed ? 'Revive' : 'Kill'}
        </button>
      </div>

      {canSend && <Handle type="source" position={Position.Right} />}

      <NodeToolbar isVisible={hovered || selected} position={Position.Bottom} offset={12}>
        <div className={`math-card math-card--${r.status}`} role="tooltip">
          <p className="math-card__title">{r.label}: the math</p>
          <ul className="math-card__lines">
            {r.explanation.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="math-card__why">{r.explanation.why}</p>
        </div>
      </NodeToolbar>
    </div>
  );
}
