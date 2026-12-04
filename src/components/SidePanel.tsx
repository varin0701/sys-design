import type { NodeResult, SimResult } from '../sim';
import type { FailureDrill, Problem } from '../types';
import { formatMs, formatNumber, formatPercent, formatRps, formatUsd } from '../format';

export const MIN_TRAFFIC = 100;
export const MAX_TRAFFIC = 100_000;
const SLIDER_STEPS = 1000;
const DECADES = Math.log10(MAX_TRAFFIC / MIN_TRAFFIC);

/** The traffic slider is logarithmic so 100 → 100k is usable end to end. */
function toSlider(rps: number): number {
  return Math.round((Math.log10(rps / MIN_TRAFFIC) / DECADES) * SLIDER_STEPS);
}

function fromSlider(position: number): number {
  const raw = MIN_TRAFFIC * Math.pow(10, (position / SLIDER_STEPS) * DECADES);
  // Two significant figures: 3,900 rather than 3,890.45.
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)) - 1);
  return Math.min(MAX_TRAFFIC, Math.max(MIN_TRAFFIC, Math.round(Math.round(raw / magnitude) * magnitude)));
}

interface SidePanelProps {
  problem: Problem;
  result: SimResult;
  trafficRps: number;
  onTrafficChange: (rps: number) => void;
  cacheHitRate: number;
  onCacheHitRateChange: (rate: number) => void;
  hasCache: boolean;
  /** Failure drills belong to Sandbox; in Learn mode the lesson runs its own. */
  showDrills: boolean;
  activeDrillId: string | null;
  drillMessage: string | null;
  onRunDrill: (drill: FailureDrill) => void;
  onEndDrill: () => void;
}

function verdict(result: SimResult): string {
  const { totals } = result;
  if (totals.trafficRps === 0) return 'Nothing is sending traffic yet. Add a Client to the canvas.';
  if (totals.errorRate <= 0) {
    return totals.backlogGrowthRps > 0
      ? 'No request is failing, but a queue is filling up faster than it drains.'
      : 'Every request is being served.';
  }
  const worst = Object.values(result.nodes).reduce<NodeResult | null>(
    (current, node) => (node.errorRps > (current?.errorRps ?? 0) ? node : current),
    null,
  );
  const where = worst ? ` Most are lost at ${worst.label}; hover it to see the math.` : '';
  return `${formatPercent(totals.errorRate)} of requests are failing.${where}`;
}

export function SidePanel({
  problem,
  result,
  trafficRps,
  onTrafficChange,
  cacheHitRate,
  onCacheHitRateChange,
  hasCache,
  showDrills,
  activeDrillId,
  drillMessage,
  onRunDrill,
  onEndDrill,
}: SidePanelProps) {
  const { totals, warnings } = result;
  const designRps = problem.scale.designTrafficRps;
  const failing = totals.errorRate > 0;

  return (
    <aside className="side" aria-label="Simulation">
      <section className="side__section">
        <h2 className="panel-heading">Right now</h2>
        <dl className="readouts">
          <div className="readout">
            <dt>Median latency (p50)</dt>
            <dd>{formatMs(totals.p50LatencyMs)}</dd>
          </div>
          <div className="readout">
            <dt>Slowest 1% (p99)</dt>
            <dd>{formatMs(totals.p99LatencyMs)}</dd>
          </div>
          <div className={`readout${failing ? ' readout--failing' : ''}`}>
            <dt>Error rate</dt>
            <dd>{formatPercent(totals.errorRate)}</dd>
          </div>
          <div className="readout">
            <dt>Estimated cost</dt>
            <dd>
              {formatUsd(totals.monthlyCostUsd)}
              <span className="readout__unit"> / month</span>
            </dd>
          </div>
        </dl>
        <p className={`verdict${failing ? ' verdict--failing' : ''}`} aria-live="polite">
          {verdict(result)}
        </p>
      </section>

      <section className="side__section">
        <label className="control__label" htmlFor="traffic">
          Traffic
          <output className="control__value">{formatRps(trafficRps)}</output>
        </label>
        <input
          id="traffic"
          className="slider"
          type="range"
          min={0}
          max={SLIDER_STEPS}
          step={1}
          value={toSlider(trafficRps)}
          onChange={(event) => onTrafficChange(fromSlider(Number(event.target.value)))}
          aria-valuetext={formatRps(trafficRps)}
        />
        <div className="slider__scale" aria-hidden="true">
          <span>100</span>
          <span>1k</span>
          <span>10k</span>
          <span>100k</span>
        </div>
        <p className="control__note">
          {formatNumber(totals.readsRps)} reads and {formatNumber(totals.writesRps)} writes a second
          ({formatNumber(problem.scale.readWriteRatio)} reads per write).
        </p>
        {trafficRps !== designRps && (
          <button type="button" className="button button--quiet" onClick={() => onTrafficChange(designRps)}>
            Set to this problem's average, {formatRps(designRps)}
          </button>
        )}
      </section>

      <section className="side__section">
        <label className="control__label" htmlFor="hit-rate">
          Cache hit rate
          <output className="control__value">{formatPercent(cacheHitRate)}</output>
        </label>
        <input
          id="hit-rate"
          className="slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(cacheHitRate * 100)}
          onChange={(event) => onCacheHitRateChange(Number(event.target.value) / 100)}
        />
        <p className="control__note">
          {hasCache
            ? 'The share of reads the cache answers without touching the database.'
            : 'No effect yet: there is no Cache on the canvas.'}
        </p>
      </section>

      {warnings.length > 0 && (
        <section className="side__section">
          <h2 className="panel-heading">Warnings</h2>
          <ul className="warnings">
            {warnings.map((warning) => (
              <li key={`${warning.code}-${warning.nodeId ?? ''}-${warning.edgeId ?? ''}`}>{warning.message}</li>
            ))}
          </ul>
        </section>
      )}

      {showDrills && (problem.failureDrills ?? []).length > 0 && (
        <section className="side__section">
          <h2 className="panel-heading">Failure drills</h2>
          <p className="control__note">Read the question, decide on your answer, then run the drill to check it.</p>
          {drillMessage && <p className="drill-message">{drillMessage}</p>}
          <ul className="drills">
            {(problem.failureDrills ?? []).map((drill) => {
              const active = drill.id === activeDrillId;
              return (
                <li key={drill.id} className={`drill${active ? ' is-active' : ''}`}>
                  <h3 className="drill__title">{drill.title}</h3>
                  <p className="drill__question">{drill.question}</p>
                  {active ? (
                    <>
                      <p className="drill__notice">{drill.whatToNotice}</p>
                      <button type="button" className="button" onClick={onEndDrill}>
                        End drill and restore
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => onRunDrill(drill)}
                      disabled={activeDrillId !== null}
                    >
                      Run drill
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </aside>
  );
}
