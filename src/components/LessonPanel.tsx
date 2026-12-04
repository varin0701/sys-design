import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  checkNumber,
  isStepComplete,
  type CheckResult,
  type ChoiceQuestion,
  type Lesson,
  type LessonProgress,
  type LessonStep,
  type NumberQuestion,
  type QuestionState,
  type StepProgress,
} from '../lesson';
import { formatPercent, formatRps } from '../format';

interface LessonPanelProps {
  lesson: Lesson;
  progress: LessonProgress;
  /** Live results for the current step's task. */
  checks: CheckResult[];
  onGoTo: (stepIndex: number) => void;
  onPredict: (optionIndex: number) => void;
  onQuestion: (questionIndex: number, state: QuestionState) => void;
  onRestart: () => void;
}

const NO_PROGRESS: StepProgress = {};

function startingPoint(step: LessonStep): string | null {
  const setup = step.setup;
  if (!setup) return null;
  const parts: string[] = [];
  if (setup.trafficRps !== undefined) parts.push(`traffic is set to ${formatRps(setup.trafficRps)}`);
  if (setup.cacheHitRate !== undefined) parts.push(`the cache hit rate is ${formatPercent(setup.cacheHitRate)}`);
  if (setup.reviveAll) parts.push('everything you killed is running again');
  return parts.length > 0 ? `For this step, ${parts.join(' and ')}.` : null;
}

export function LessonPanel({
  lesson,
  progress,
  checks,
  onGoTo,
  onPredict,
  onQuestion,
  onRestart,
}: LessonPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const total = lesson.steps.length;
  const index = Math.min(Math.max(0, progress.stepIndex), total - 1);
  const step = lesson.steps[index];
  const stepProgress = progress.steps[step.id] ?? NO_PROGRESS;
  const complete = isStepComplete(step, stepProgress);
  const completed = lesson.steps.filter((s) => isStepComplete(s, progress.steps[s.id])).length;
  const next = index < total - 1 ? lesson.steps[index + 1] : null;

  // Each step starts at the top.
  useEffect(() => {
    panelRef.current?.scrollTo?.({ top: 0 });
  }, [step.id]);

  return (
    <aside className="lesson" aria-label="Lesson" ref={panelRef}>
      <header className="lesson__head">
        <p className="lesson__position">
          <span>
            Step {index + 1} of {total}
          </span>
          <span>{step.stage}</span>
        </p>
        <div
          className="lesson__bar"
          role="progressbar"
          aria-label="Lesson progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={completed}
        >
          <div style={{ width: `${(completed / total) * 100}%` }} />
        </div>
        <h2 className="lesson__title">{step.title}</h2>
      </header>

      <StepBody
        key={step.id}
        step={step}
        progress={stepProgress}
        complete={complete}
        checks={checks}
        onPredict={onPredict}
        onQuestion={onQuestion}
      />

      <nav className="lesson__nav" aria-label="Lesson steps">
        {index > 0 && (
          <button type="button" className="button button--quiet" onClick={() => onGoTo(index - 1)}>
            Back
          </button>
        )}
        {next &&
          (complete ? (
            <button type="button" className="button lesson__next" onClick={() => onGoTo(index + 1)}>
              Next: {next.title}
            </button>
          ) : (
            <button type="button" className="button button--quiet lesson__next" onClick={() => onGoTo(index + 1)}>
              Skip this step
            </button>
          ))}
        {!next && complete && (
          <p className="lesson__finished">Lesson complete. Switch to Sandbox at the top to practise.</p>
        )}
      </nav>

      <details className="lesson__contents">
        <summary>
          All steps ({completed} of {total} done)
        </summary>
        <ol>
          {lesson.steps.map((s, i) => {
            const done = isStepComplete(s, progress.steps[s.id]);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={`lesson__link${i === index ? ' is-current' : ''}`}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => onGoTo(i)}
                >
                  <span className={`tick${done ? ' is-done' : ''}`} aria-hidden="true">
                    {done ? '✓' : ''}
                  </span>
                  {s.title}
                  {done && <span className="visually-hidden"> (done)</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <button type="button" className="button button--quiet" onClick={onRestart}>
          Restart lesson
        </button>
      </details>
    </aside>
  );
}

interface StepBodyProps {
  step: LessonStep;
  progress: StepProgress;
  complete: boolean;
  checks: CheckResult[];
  onPredict: (optionIndex: number) => void;
  onQuestion: (questionIndex: number, state: QuestionState) => void;
}

function StepBody({ step, progress, complete, checks, onPredict, onQuestion }: StepBodyProps) {
  const [pending, setPending] = useState<number | null>(null);

  const predicted = progress.prediction !== undefined;
  const canTry = !step.predict || predicted;
  const taskDone = !step.task || Boolean(progress.taskDone);
  const showOutcome = canTry && taskDone && Boolean(step.predict || step.reveal);
  const showQuestions = canTry && taskDone;
  const chosen = step.predict && predicted ? step.predict.options[progress.prediction!] : null;
  const note = startingPoint(step);

  return (
    <div className="lesson__body">
      {step.concept.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}

      {step.predict && (
        <section className="lesson__block">
          <h3>Predict first</h3>
          <fieldset className="choices" disabled={predicted}>
            <legend>{step.predict.prompt}</legend>
            {step.predict.options.map((option, i) => (
              <label key={option.text} className="choice">
                <input
                  type="radio"
                  name={`predict-${step.id}`}
                  checked={predicted ? progress.prediction === i : pending === i}
                  onChange={() => setPending(i)}
                />
                <span>{option.text}</span>
              </label>
            ))}
          </fieldset>
          {!predicted && (
            <button type="button" className="button" disabled={pending === null} onClick={() => pending !== null && onPredict(pending)}>
              Lock in my prediction
            </button>
          )}
        </section>
      )}

      {step.task && canTry && (
        <section className="lesson__block">
          <h3>On the canvas</h3>
          {note && <p className="lesson__note">{note}</p>}
          <ol className="lesson__todo">
            {step.task.steps.map((instruction) => (
              <li key={instruction}>{instruction}</li>
            ))}
          </ol>
          <ul className="checks" aria-live="polite">
            {checks.map((check) => {
              const passed = progress.taskDone || check.passed;
              return (
                <li key={check.label} className={passed ? 'is-passed' : undefined}>
                  <span className={`tick${passed ? ' is-done' : ''}`} aria-hidden="true">
                    {passed ? '✓' : ''}
                  </span>
                  <span>
                    {check.label}
                    {!passed && check.current && <span className="checks__current"> ({check.current})</span>}
                    <span className="visually-hidden">{passed ? ' (done)' : ' (not yet)'}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {showOutcome && (
        <section className="lesson__block">
          <h3>What happened</h3>
          {chosen && (
            <p className={`outcome ${chosen.correct ? 'outcome--right' : 'outcome--wrong'}`}>
              <strong>{chosen.correct ? 'You predicted it.' : 'Not what you predicted.'}</strong> {chosen.feedback}
            </p>
          )}
          {step.reveal?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </section>
      )}

      {showQuestions && step.questions && step.questions.length > 0 && (
        <section className="lesson__block">
          <h3>Check your understanding</h3>
          {step.questions.map((question, i) =>
            question.kind === 'choice' ? (
              <ChoiceView
                key={question.prompt}
                question={question}
                state={progress.questions?.[i] ?? {}}
                onChange={(state) => onQuestion(i, state)}
              />
            ) : (
              <NumberView
                key={question.prompt}
                id={`${step.id}-${i}`}
                question={question}
                state={progress.questions?.[i] ?? {}}
                onChange={(state) => onQuestion(i, state)}
              />
            ),
          )}
        </section>
      )}

      {complete && (
        <>
          {step.levels && (
            <section className="lesson__block">
              <h3>What interviewers expect</h3>
              <dl className="levels">
                <dt>At mid level</dt>
                <dd>{step.levels.mid}</dd>
                <dt>At senior level</dt>
                <dd>{step.levels.senior}</dd>
              </dl>
            </section>
          )}
          {step.sayIt && (
            <section className="lesson__block">
              <h3>How you might say it</h3>
              <blockquote className="say-it">{step.sayIt}</blockquote>
            </section>
          )}
          <p className="takeaway">{step.takeaway}</p>
        </>
      )}
    </div>
  );
}

interface ChoiceViewProps {
  question: ChoiceQuestion;
  state: QuestionState;
  onChange: (state: QuestionState) => void;
}

function ChoiceView({ question, state, onChange }: ChoiceViewProps) {
  const picked = state.choice !== undefined ? question.options[state.choice] : null;
  return (
    <fieldset className="question">
      <legend>{question.prompt}</legend>
      {question.options.map((option, i) => {
        const isPicked = state.choice === i;
        const mark = isPicked ? (option.correct ? ' is-right' : ' is-wrong') : '';
        return (
          <button
            key={option.text}
            type="button"
            className={`option${mark}`}
            aria-pressed={isPicked}
            disabled={state.solved && !isPicked}
            onClick={() => !state.solved && onChange({ choice: i, solved: Boolean(option.correct) })}
          >
            {option.text}
          </button>
        );
      })}
      {picked && (
        <p className={`feedback ${picked.correct ? 'feedback--right' : 'feedback--wrong'}`} aria-live="polite">
          {picked.feedback}
          {!picked.correct && ' Try another.'}
        </p>
      )}
    </fieldset>
  );
}

interface NumberViewProps {
  id: string;
  question: NumberQuestion;
  state: QuestionState;
  onChange: (state: QuestionState) => void;
}

export function NumberView({ id, question, state, onChange }: NumberViewProps) {
  const [value, setValue] = useState('');
  const finished = Boolean(state.solved || state.revealed);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const verdict = checkNumber(question, value);
    onChange({ ...state, verdict, solved: verdict === 'correct' });
  };

  let feedback: string | null = null;
  if (state.solved) feedback = `Correct. ${question.working}`;
  else if (state.revealed) feedback = question.working;
  else if (state.verdict === 'low') feedback = `Too low. ${question.hint}`;
  else if (state.verdict === 'high') feedback = `Too high. ${question.hint}`;
  else if (state.verdict === 'invalid') feedback = 'Type a number, for example 40 or 3.9k.';

  return (
    <div className="question">
      <label htmlFor={id}>{question.prompt}</label>
      {!finished && (
        <form className="answer" onSubmit={submit}>
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <span className="answer__unit">{question.unit}</span>
          <button type="submit" className="button" disabled={value.trim() === ''}>
            Check
          </button>
        </form>
      )}
      {feedback && (
        <p className={`feedback ${state.solved ? 'feedback--right' : finished ? '' : 'feedback--wrong'}`} aria-live="polite">
          {feedback}
        </p>
      )}
      {!finished && (state.verdict === 'low' || state.verdict === 'high') && (
        <button type="button" className="button button--quiet" onClick={() => onChange({ ...state, revealed: true })}>
          Show the working
        </button>
      )}
    </div>
  );
}
