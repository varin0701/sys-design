import type { Problem } from '../types';

interface ProblemBriefProps {
  problem: Problem;
  open: boolean;
  onToggle: () => void;
  /** Opens the chapter of the notes about this problem. Omitted when there isn't one. */
  onOpenNotes?: () => void;
}

/** The problem statement, above the canvas. Read it, then minimize it. */
export function ProblemBrief({ problem, open, onToggle, onOpenNotes }: ProblemBriefProps) {
  if (!open) {
    return (
      <section className="brief brief--min" aria-label="Problem statement">
        <h2 className="brief__title">{problem.title}</h2>
        <p className="brief__summary">{problem.summary}</p>
        <button type="button" className="button button--quiet" aria-expanded={false} onClick={onToggle}>
          Show problem
        </button>
      </section>
    );
  }

  const { scale } = problem;
  const notes = scale.notes ?? [];
  // Problems written only for Practice keep their requirements in the practice block.
  const requirements = problem.requirements ?? {
    functional: (problem.practice?.functional ?? []).map((point) => point.text),
    nonFunctional: (problem.practice?.nonFunctional ?? []).map((point) => point.text),
    outOfScope: [],
  };
  return (
    <section className="brief" aria-label="Problem statement">
      <div className="brief__head">
        <h2 className="brief__title">{problem.title}</h2>
        <div className="brief__actions">
          {onOpenNotes && (
            <button type="button" className="button button--quiet" onClick={onOpenNotes}>
              Read the chapter
            </button>
          )}
          <button type="button" className="button button--quiet" aria-expanded onClick={onToggle}>
            Minimize
          </button>
        </div>
      </div>
      <p className="brief__summary">{problem.summary}</p>

      <div className="brief__columns">
        <div>
          <h3>It must</h3>
          <ul>
            {requirements.functional.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>It should be</h3>
          <ul>
            {requirements.nonFunctional.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>You are told</h3>
          <ul>
            {(scale.given ?? notes).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {scale.given && notes.length > 0 && (
            <details className="brief__worked">
              <summary>Show the worked estimates</summary>
              <ul>
                {notes.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {requirements.outOfScope.length > 0 && (
        <p className="brief__scope">Out of scope: {requirements.outOfScope.join(', ').toLowerCase()}.</p>
      )}
    </section>
  );
}
