import type { CheckResult } from '../lesson';
import type { ReferencePoint } from '../practiceEngine';
import type { Problem } from '../types';
import { formatNumber, formatRps } from '../format';

interface DesignPanelProps {
  problem: Problem;
  /** Live results of the design checks. */
  results: CheckResult[];
  /** False until the learner asks for their design to be checked. */
  revealed: boolean;
  onCheck: () => void;
  reference: ReferencePoint[];
}

/** The design stage of a practice session: build first, then check. */
export function DesignPanel({ problem, results, revealed, onCheck, reference }: DesignPanelProps) {
  const passed = results.filter((r) => r.passed).length;
  const allPassed = results.length > 0 && passed === results.length;

  return (
    <aside className="lesson" aria-label="Design task">
      <div className="lesson__body">
        <h2 className="lesson__title">Build your design</h2>
        <p>
          The canvas starts empty. Add components from the row above it, connect them, and get the system carrying{' '}
          {formatRps(problem.scale.designTrafficRps)} ({formatNumber(problem.scale.readWriteRatio)} reads per write)
          without errors.
        </p>
        <p>Hover any component to see its math. When you think the design holds up, check it.</p>

        {!revealed && (
          <button type="button" className="button" onClick={onCheck}>
            Check my design
          </button>
        )}

        {revealed && (
          <>
            <section className="lesson__block">
              <h3>
                {allPassed ? 'Your design holds up' : `${passed} of ${results.length} checks pass`}
              </h3>
              <p className="lesson__note">
                {allPassed
                  ? 'Keep experimenting if you like: kill a component and see what happens.'
                  : 'Keep changing the design. This list updates as you go.'}
              </p>
              <ul className="checks" aria-live="polite">
                {results.map((check) => (
                  <li key={check.label} className={check.passed ? 'is-passed' : undefined}>
                    <span className={`tick${check.passed ? ' is-done' : ''}`} aria-hidden="true">
                      {check.passed ? '✓' : ''}
                    </span>
                    <span>
                      {check.label}
                      {!check.passed && check.current && (
                        <span className="checks__current"> ({check.current})</span>
                      )}
                      <span className="visually-hidden">{check.passed ? ' (done)' : ' (not yet)'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="lesson__block">
              <h3>What a strong design has</h3>
              <dl className="levels">
                {reference.map((point) => (
                  <div key={point.text}>
                    <dt>{point.text}</dt>
                    {point.why && <dd>{point.why}</dd>}
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
