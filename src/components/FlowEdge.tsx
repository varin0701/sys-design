import { BaseEdge, EdgeLabelRenderer, getBezierPath, useReactFlow, type EdgeProps } from '@xyflow/react';
import { useSim } from '../SimContext';

const LOOP_SECONDS = 2.4;

/** More traffic → more dots, on a log scale: ~10 req/s = 2, ~1k = 4, ~100k = 6. */
function dotCount(rps: number): number {
  if (rps <= 0) return 0;
  return Math.min(6, Math.max(1, 1 + Math.floor(Math.log10(Math.max(rps, 1)))));
}

/**
 * An edge whose thickness and moving dots show how much traffic it carries.
 * Dots turn red in proportion to how much of that traffic fails at the target.
 */
export function FlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  target,
  markerEnd,
  selected,
}: EdgeProps) {
  const { result, edgesById } = useSim();
  const { deleteElements } = useReactFlow();
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });

  const flow = edgesById.get(id);
  const rps = flow?.rps ?? 0;
  const targetNode = result.nodes[target];
  const failShare =
    targetNode && targetNode.incomingRps > 0
      ? Math.min(1, targetNode.errorRps / targetNode.incomingRps)
      : 0;

  const dots = dotCount(rps);
  const redDots = failShare > 0 ? Math.max(1, Math.round(failShare * dots)) : 0;
  // Spread the red dots evenly among the others.
  const isRed = (i: number) =>
    Math.floor(((i + 1) * redDots) / dots) > Math.floor((i * redDots) / dots);

  const strokeWidth = 1.5 + Math.log10(rps + 1) * 0.55;
  const stroke = selected ? 'var(--accent)' : rps > 0 ? 'var(--ink)' : 'var(--graphite)';

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ stroke, strokeWidth, strokeDasharray: rps > 0 ? undefined : '5 5' }}
      />
      {Array.from({ length: dots }, (_, i) => (
        <circle key={`${dots}-${i}`} r="3.5" className={isRed(i) ? 'dot dot--fail' : 'dot'}>
          <animateMotion
            dur={`${LOOP_SECONDS}s`}
            begin={`-${((i * LOOP_SECONDS) / dots).toFixed(2)}s`}
            repeatCount="indefinite"
            path={path}
          />
        </circle>
      ))}
      {selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className="edge-remove nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onClick={() => void deleteElements({ edges: [{ id }] })}
          >
            Delete connection
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
