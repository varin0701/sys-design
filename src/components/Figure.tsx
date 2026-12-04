import { useMemo } from 'react';
import { componentsConfig } from '../data';
import { BOX, describeResult, layoutFigure, type Figure as FigureSpec, type FigureBox } from '../learnEngine';

const STROKE: Record<FigureBox['status'], string> = {
  plain: 'var(--ink)',
  ok: 'var(--healthy)',
  warn: 'var(--strained)',
  critical: 'var(--failing)',
  killed: 'var(--down)',
  idle: 'var(--down)',
};

/** Figures are never shrunk below this share of full size; narrower pages scroll sideways instead. */
const MIN_SCALE = 0.75;

/**
 * A lesson figure, drawn as SVG. Simulation figures are run through the real
 * simulator, so the colours and loads shown are what the design actually does.
 */
export function Figure({ figure }: { figure: FigureSpec }) {
  const layout = useMemo(() => layoutFigure(figure, componentsConfig), [figure]);
  const markerId = `arrow-${useMemo(() => Math.abs(hash(JSON.stringify(figure))).toString(36), [figure])}`;
  const summary = layout.result ? describeResult(layout.result) : '';

  return (
    <figure className="figure">
      <div className="figure__scroll">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          style={{ width: '100%', maxWidth: layout.width, minWidth: Math.round(layout.width * MIN_SCALE), height: 'auto' }}
          role="img"
          aria-label={`${figure.caption} ${summary}`.trim()}
        >
          <defs>
            <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0 10 5 0 10z" fill="var(--ink)" />
            </marker>
          </defs>

          {layout.lines.map((line, i) => {
            const midX = (line.x1 + line.x2) / 2;
            const midY = (line.y1 + line.y2) / 2;
            const vertical = Math.abs(line.x1 - line.x2) < 1;
            return (
              <g key={i}>
                <line
                  x1={line.x1}
                  y1={line.y1}
                  x2={line.x2}
                  y2={line.y2}
                  stroke={line.active ? 'var(--ink)' : 'var(--down)'}
                  strokeWidth="1.4"
                  strokeDasharray={line.active ? undefined : '4 4'}
                  markerEnd={`url(#${markerId})`}
                />
                {line.label && (
                  <text
                    className="figure__arrow-label"
                    x={vertical ? midX + 7 : midX}
                    y={vertical ? midY + 4 : midY - 6}
                    textAnchor={vertical ? 'start' : 'middle'}
                  >
                    {line.label}
                  </text>
                )}
              </g>
            );
          })}

          {layout.boxes.map((box) => {
            const faded = box.status === 'killed' || box.status === 'idle';
            return (
              <g key={box.id}>
                <rect
                  x={box.x}
                  y={box.y}
                  width={layout.boxWidth}
                  height={BOX.height}
                  rx="6"
                  fill={faded ? 'var(--paper)' : 'var(--sheet)'}
                  stroke={STROKE[box.status]}
                  strokeWidth={box.status === 'critical' ? 2.4 : 1.6}
                  strokeDasharray={faded ? '5 4' : undefined}
                />
                <text
                  className="figure__label"
                  x={box.x + 10}
                  y={box.y + (box.detail ? 23 : 34)}
                  textDecoration={box.status === 'killed' ? 'line-through' : undefined}
                >
                  {box.label}
                </text>
                {box.detail && (
                  <text className="figure__detail" x={box.x + 10} y={box.y + 39}>
                    {box.detail}
                  </text>
                )}
                {layout.result && box.status !== 'plain' && !faded && box.fill > 0 && (
                  <>
                    <rect x={box.x + 10} y={box.y + 46} width={layout.boxWidth - 20} height="4" rx="2" fill="#e3e7ee" />
                    <rect
                      x={box.x + 10}
                      y={box.y + 46}
                      width={(layout.boxWidth - 20) * box.fill}
                      height="4"
                      rx="2"
                      fill={STROKE[box.status]}
                    />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption>
        {figure.caption}
        {summary && <span className="figure__numbers"> {summary}</span>}
      </figcaption>
    </figure>
  );
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}
