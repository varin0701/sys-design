import { useState, type DragEvent } from 'react';
import { TIER_ORDER, type ComponentType } from '../sim';
import { componentsConfig } from '../data';
import { formatMs, formatRps, formatUsd } from '../format';
import { ComponentIcon } from './ComponentIcon';

export const PALETTE_DRAG_TYPE = 'application/x-system-design-component';

interface PaletteProps {
  /** A column beside the canvas (Sandbox) or a row above it (Learn). */
  layout: 'column' | 'strip';
  onAdd: (kind: ComponentType) => void;
}

export function Palette({ layout, onAdd }: PaletteProps) {
  const [selected, setSelected] = useState<ComponentType | null>(null);

  const onDragStart = (event: DragEvent<HTMLButtonElement>, kind: ComponentType) => {
    event.dataTransfer.setData(PALETTE_DRAG_TYPE, kind);
    event.dataTransfer.effectAllowed = 'move';
  };

  const spec = selected ? componentsConfig.components[selected] : null;
  const hint = 'Drag one onto the canvas, or click it to learn what it does.';

  return (
    <aside className={`palette palette--${layout}`} aria-label="Components">
      {layout === 'column' && (
        <>
          <h2 className="panel-heading">Components</h2>
          <p className="palette__hint">{hint}</p>
        </>
      )}

      <ul className="palette__list">
        {TIER_ORDER.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              className={`palette__item${selected === kind ? ' is-selected' : ''}`}
              draggable
              title={layout === 'strip' ? hint : undefined}
              onDragStart={(event) => onDragStart(event, kind)}
              onClick={() => setSelected(selected === kind ? null : kind)}
              aria-expanded={selected === kind}
            >
              <ComponentIcon kind={kind} />
              {componentsConfig.components[kind].label}
            </button>
          </li>
        ))}
      </ul>

      {selected && spec && (
        <section className="info-card" aria-live="polite">
          <h3 className="info-card__title">{spec.label}</h3>
          {spec.info && (
            <dl className="info-card__body">
              <dt>What it does</dt>
              <dd>{spec.info.whatItDoes}</dd>
              <dt>When to use it</dt>
              <dd>{spec.info.whenToUse}</dd>
              <dt>Trade-offs</dt>
              <dd>{spec.info.tradeOffs}</dd>
            </dl>
          )}
          <p className="info-card__numbers">
            In this simulation: {spec.capacityRps === null ? 'no capacity limit' : `handles ${formatRps(spec.capacityRps)}`}
            , {formatMs(spec.baseLatencyMs)} base latency, {formatUsd(spec.monthlyCostUsd)} a month.
          </p>
          <div className="info-card__actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                onAdd(selected);
                if (layout === 'strip') setSelected(null);
              }}
            >
              Add {spec.label} to canvas
            </button>
            {layout === 'strip' && (
              <button type="button" className="button button--quiet" onClick={() => setSelected(null)}>
                Close
              </button>
            )}
          </div>
        </section>
      )}
    </aside>
  );
}
