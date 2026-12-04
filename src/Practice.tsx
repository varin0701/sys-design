import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { problems } from './data';
import {
  EMPTY_WRITTEN,
  STAGES,
  emptyPracticeState,
  evaluateAnswer,
  stageResult,
  summarise,
  type PracticeSpec,
  type PracticeState,
  type ReferencePoint,
  type StageId,
  type StageResult,
  type WrittenState,
} from './practiceEngine';
import { isRecord, load, save } from './storage';
import type { Problem } from './types';
import { Workspace, type DesignTask } from './Workspace';
import { NumberView } from './components/LessonPanel';

type Question = Problem & { practice: PracticeSpec };

const questions = problems.filter((p): p is Question => p.practice !== undefined);
const DIFFICULTIES: Array<PracticeSpec['difficulty']> = ['Foundation', 'Core', 'Advanced'];
const DIFFICULTY_NOTES: Record<PracticeSpec['difficulty'], string> = {
  Foundation: 'Start here',
  Core: 'Asked at mid level and above',
  Advanced: 'Senior-level depth',
};

function loadSession(problemId: string): PracticeState {
  const saved = load(`practice:${problemId}`);
  const fresh = emptyPracticeState();
  return isRecord(saved) && typeof saved.stage === 'number' ? { ...fresh, ...(saved as Partial<PracticeState>) } : fresh;
}

const STATUS_WORDS: Record<StageResult['status'], string> = {
  todo: 'Not done',
  passed: 'Passable',
  needsWork: 'Needs work',
};

interface PracticeProps {
  /** Chapter numbers the Library can open. */
  availableChapters: number[];
  onOpenChapter: (chapterNumber: number) => void;
}

export function Practice({ availableChapters, onOpenChapter }: PracticeProps) {
  const [currentId, setCurrentId] = useState<string | null>(() => {
    const saved = load('practice:current');
    return typeof saved === 'string' && questions.some((q) => q.id === saved) ? saved : null;
  });
  const [sessions, setSessions] = useState<Record<string, PracticeState>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, loadSession(q.id)])),
  );

  useEffect(() => save('practice:current', currentId), [currentId]);
  useEffect(() => {
    for (const [id, session] of Object.entries(sessions)) save(`practice:${id}`, session);
  }, [sessions]);

  const question = questions.find((q) => q.id === currentId) ?? null;
  const chapterFor = (q: Question) =>
    q.notesChapter !== undefined && availableChapters.includes(q.notesChapter) ? q.notesChapter : null;

  if (!question) {
    return (
      <QuestionPicker
        sessions={sessions}
        chapterFor={chapterFor}
        onOpen={setCurrentId}
        onOpenChapter={onOpenChapter}
      />
    );
  }

  const update = (patch: Partial<PracticeState>) =>
    setSessions((current) => ({ ...current, [question.id]: { ...current[question.id], ...patch } }));

  const restart = () => {
    const sure = window.confirm('Start this question again? Your answers and your design for it will be cleared.');
    if (!sure) return;
    save(`canvas:practice:${question.id}`, null);
    setSessions((current) => ({ ...current, [question.id]: emptyPracticeState() }));
  };

  const chapter = chapterFor(question);
  return (
    <Session
      // A fresh session view per question, so nothing typed leaks between them.
      key={question.id}
      question={question}
      state={sessions[question.id]}
      update={update}
      onExit={() => setCurrentId(null)}
      onRestart={restart}
      onOpenChapter={chapter !== null ? () => onOpenChapter(chapter) : undefined}
    />
  );
}

// ---------------------------------------------------------------------------
// Choosing a question
// ---------------------------------------------------------------------------

type Progress = 'notStarted' | 'inProgress' | 'finished';
const PROGRESS_FILTERS: Array<{ id: Progress | 'all'; label: string }> = [
  { id: 'all', label: 'Any progress' },
  { id: 'notStarted', label: 'Not started' },
  { id: 'inProgress', label: 'In progress' },
  { id: 'finished', label: 'Finished' },
];

interface QuestionPickerProps {
  sessions: Record<string, PracticeState>;
  chapterFor: (question: Question) => number | null;
  onOpen: (questionId: string) => void;
  onOpenChapter: (chapterNumber: number) => void;
}

function QuestionPicker({ sessions, chapterFor, onOpen, onOpenChapter }: QuestionPickerProps) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<PracticeSpec['difficulty'] | 'all'>('all');
  const [progress, setProgress] = useState<Progress | 'all'>('all');

  const rows = useMemo(
    () =>
      questions.map((q) => {
        const summary = summarise(q.practice, sessions[q.id] ?? emptyPracticeState());
        const state: Progress = summary.attempted === 0 ? 'notStarted' : summary.finished ? 'finished' : 'inProgress';
        return { q, summary, state };
      }),
    [sessions],
  );

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = rows.filter(({ q, state }) => {
    if (level !== 'all' && q.practice.difficulty !== level) return false;
    if (progress !== 'all' && state !== progress) return false;
    const haystack = `${q.title} ${q.summary} ${q.practice.topics.join(' ')}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const finished = rows.filter((r) => r.state === 'finished').length;
  const filtering = query.trim() !== '' || level !== 'all' || progress !== 'all';

  return (
    <div className="practice practice--picker">
      <div className="practice__page">
        <header className="practice__intro">
          <h2 className="practice__heading">Practice questions</h2>
          <p>
            Pick a question and take it through every stage of an interview: requirements, estimates, API,
            high-level design, deep dive, and failures. You write your own answer at each stage before you see a
            reference to compare it with.
          </p>
        </header>

        {questions.length === 0 ? (
          <p>No practice questions yet. A problem file needs a "practice" block to show up here.</p>
        ) : (
          <>
            <div className="picker-tools">
              <div className="picker-tools__field">
                <label htmlFor="question-search">Search</label>
                <input
                  id="question-search"
                  type="search"
                  placeholder="For example cache, queue or payment"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <div className="picker-tools__field">
                <label htmlFor="question-level">Level</label>
                <select
                  id="question-level"
                  value={level}
                  onChange={(event) => setLevel(event.target.value as PracticeSpec['difficulty'] | 'all')}
                >
                  <option value="all">Any level</option>
                  {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="picker-tools__field">
                <label htmlFor="question-progress">Progress</label>
                <select
                  id="question-progress"
                  value={progress}
                  onChange={(event) => setProgress(event.target.value as Progress | 'all')}
                >
                  {PROGRESS_FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="picker-count" aria-live="polite">
              {filtering ? `Showing ${visible.length} of ${rows.length} questions. ` : `${rows.length} questions. `}
              {finished} finished.
              {filtering && (
                <button
                  type="button"
                  className="picker-count__clear"
                  onClick={() => {
                    setQuery('');
                    setLevel('all');
                    setProgress('all');
                  }}
                >
                  Clear filters
                </button>
              )}
            </p>

            {visible.length === 0 && <p>No question matches. Try a different word, or clear the filters.</p>}

            {DIFFICULTIES.map((difficulty) => {
              const group = visible.filter((r) => r.q.practice.difficulty === difficulty);
              if (group.length === 0) return null;
              return (
                <section key={difficulty} className="practice__group">
                  <h3>
                    {difficulty} <span>{DIFFICULTY_NOTES[difficulty]}</span>
                  </h3>
                  <ul className="question-list">
                    {group.map(({ q, summary, state }) => {
                      const chapter = chapterFor(q);
                      const status =
                        state === 'notStarted'
                          ? 'Not started'
                          : state === 'finished'
                            ? `Finished: ${summary.passed} of ${summary.total} stages passable`
                            : `In progress: ${summary.attempted} of ${summary.total} stages done`;
                      return (
                        <li key={q.id} className="question-card">
                          <div className="question-card__text">
                            <h4>{q.title}</h4>
                            <p>{q.summary}</p>
                            <p className="question-card__meta">
                              {q.practice.topics.join(', ')}
                              {q.practice.design.mode === 'canvas' ? '. Design on the canvas.' : '. Design in words.'}
                            </p>
                            <p className={`question-card__status${state === 'finished' ? ' is-finished' : ''}`}>
                              {status}
                            </p>
                          </div>
                          <div className="question-card__actions">
                            <button type="button" className="button" onClick={() => onOpen(q.id)}>
                              {state === 'notStarted' ? 'Start' : state === 'finished' ? 'Open review' : 'Continue'}
                            </button>
                            {chapter !== null && (
                              <button
                                type="button"
                                className="button button--quiet"
                                onClick={() => onOpenChapter(chapter)}
                              >
                                Read the chapter first
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One question, stage by stage
// ---------------------------------------------------------------------------

interface SessionProps {
  question: Question;
  state: PracticeState;
  update: (patch: Partial<PracticeState>) => void;
  onExit: () => void;
  onRestart: () => void;
  onOpenChapter?: () => void;
}

function Session({ question, state, update, onExit, onRestart, onOpenChapter }: SessionProps) {
  const spec = question.practice;
  const stageIndex = Math.min(Math.max(0, state.stage), STAGES.length - 1);
  const stage = STAGES[stageIndex];
  const previous = stageIndex > 0 ? STAGES[stageIndex - 1] : null;
  const next = stageIndex < STAGES.length - 1 ? STAGES[stageIndex + 1] : null;
  const goTo = (index: number) => update({ stage: index });

  const design: DesignTask | undefined = useMemo(
    () =>
      spec.design.mode === 'canvas'
        ? {
            checks: spec.design.checks,
            reference: spec.design.reference,
            revealed: state.designChecks !== null,
            onChecked: (results) => update({ designChecks: results }),
          }
        : undefined,
    // `update` is recreated every render but always does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spec.design, state.designChecks !== null],
  );

  const onCanvas = stage.id === 'design' && design !== undefined;

  return (
    <div className="practice practice--session">
      <header className="practice__bar">
        <div className="practice__where">
          <button type="button" className="button button--quiet" onClick={onExit}>
            All questions
          </button>
          <h2 className="practice__question">{spec.prompt}</h2>
        </div>

        <ol className="stepper" aria-label="Interview stages">
          {STAGES.map((s, i) => {
            const status = s.id === 'review' ? 'todo' : stageResult(spec, state, s.id).status;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={`stepper__step stepper__step--${status}${i === stageIndex ? ' is-current' : ''}`}
                  aria-current={i === stageIndex ? 'step' : undefined}
                  onClick={() => goTo(i)}
                >
                  <span className="stepper__number" aria-hidden="true">
                    {status === 'passed' ? '✓' : i + 1}
                  </span>
                  {s.name}
                  {s.id !== 'review' && status !== 'todo' && (
                    <span className="visually-hidden"> ({STATUS_WORDS[status]})</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>

        <div className="practice__turn">
          {previous && (
            <button type="button" className="button button--quiet" onClick={() => goTo(stageIndex - 1)}>
              Back
            </button>
          )}
          {next && (
            <button type="button" className="button" onClick={() => goTo(stageIndex + 1)}>
              Next: {next.name}
            </button>
          )}
        </div>
      </header>

      {onCanvas ? (
        <Workspace
          problem={question}
          lesson={null}
          mode="practice"
          briefOpen={false}
          onToggleBrief={() => undefined}
          design={design}
        />
      ) : (
        <div className="practice__scroll">
          <div className="practice__page">
            <StageBody stage={stage.id} question={question} state={state} update={update} goTo={goTo} />
            {stage.id === 'review' && (
              <footer className="practice__foot">
                {onOpenChapter && (
                  <button type="button" className="button" onClick={onOpenChapter}>
                    Read the chapter on this
                  </button>
                )}
                <button type="button" className="button button--quiet" onClick={onExit}>
                  Pick another question
                </button>
                <button type="button" className="button button--quiet" onClick={onRestart}>
                  Start this question again
                </button>
              </footer>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface StageBodyProps {
  stage: StageId;
  question: Question;
  state: PracticeState;
  update: (patch: Partial<PracticeState>) => void;
  goTo: (index: number) => void;
}

function StageBody({ stage, question, state, update, goTo }: StageBodyProps) {
  const spec = question.practice;

  switch (stage) {
    case 'requirements':
      return (
        <>
          <StageIntro title="Requirements">
            In a real interview, the one line at the top of this page is all you get. Ask before you assume, then
            write down what the system must do and how well it must do it.
          </StageIntro>

          <section className="practice__block">
            <h4>Ask the interviewer</h4>
            <p className="practice__help">
              Pick the questions you would ask. You have asked {state.asked.length} of {spec.clarify.length}.
            </p>
            <ul className="clarify">
              {spec.clarify.map((item, i) => {
                const asked = state.asked.includes(i);
                return (
                  <li key={item.ask}>
                    <button
                      type="button"
                      className="clarify__ask"
                      aria-expanded={asked}
                      disabled={asked}
                      onClick={() => update({ asked: [...state.asked, i] })}
                    >
                      {item.ask}
                    </button>
                    {asked && <p className="clarify__answer">{item.answer}</p>}
                  </li>
                );
              })}
            </ul>
          </section>

          <WrittenAnswer
            id="functional"
            label="Functional requirements"
            help="What must the system do? One per line."
            reference={spec.functional}
            state={state.functional}
            onChange={(functional) => update({ functional })}
          />
          <WrittenAnswer
            id="non-functional"
            label="Non-functional requirements"
            help="How well must it do it? Think about speed, availability, scale and consistency. One per line."
            reference={spec.nonFunctional}
            state={state.nonFunctional}
            onChange={(nonFunctional) => update({ nonFunctional })}
          />
        </>
      );

    case 'estimates':
      return (
        <>
          <StageIntro title="Estimates">
            Turn what the interviewer told you into sizes. Round hard; anything close counts.
            {state.asked.length === 0 && ' You have not asked the interviewer anything yet, so the numbers below may be new to you.'}
          </StageIntro>
          <section className="practice__block">
            {spec.estimates.map((q, i) => (
              <NumberView
                key={q.prompt}
                id={`estimate-${question.id}-${i}`}
                question={q}
                state={state.estimates[i] ?? {}}
                onChange={(answer) => update({ estimates: { ...state.estimates, [i]: answer } })}
              />
            ))}
          </section>
        </>
      );

    case 'api':
      return (
        <>
          <StageIntro title="API">
            Define the contract between clients and your system. It forces you to be exact about what goes in, what
            comes back, and what an error looks like.
          </StageIntro>
          <WrittenAnswer
            id="api"
            label="Your API"
            help="One endpoint or message per line: the method, the path, what it takes and what it returns."
            reference={spec.api}
            state={state.api}
            onChange={(api) => update({ api })}
          />
        </>
      );

    case 'design':
      return (
        <>
          <StageIntro title="High-level design">
            The simulator can't model this kind of system, so describe your design in words. In an interview you
            would draw it while saying the same things.
          </StageIntro>
          <WrittenAnswer
            id="design"
            label="Your design"
            help="Name each main component, say what it does, and trace one request from the client to storage and back."
            rows={10}
            reference={spec.design.reference}
            state={state.design}
            onChange={(design) => update({ design })}
          />
        </>
      );

    case 'deepDive':
    case 'failures': {
      const prompts = stage === 'deepDive' ? spec.deepDive : spec.failures;
      const answers = stage === 'deepDive' ? state.deepDive : state.failures;
      return (
        <>
          {stage === 'deepDive' ? (
            <StageIntro title="Deep dive">
              The interviewer now picks the hard parts and asks you to go deeper. Answer as you would out loud: a
              choice, the reason for it, and what it costs.
            </StageIntro>
          ) : (
            <StageIntro title="Bottlenecks and failures">
              For each failure, trace where the traffic or the data goes next, and say whether the system survives.
            </StageIntro>
          )}
          {prompts.map((prompt, i) => (
            <WrittenAnswer
              key={prompt.prompt}
              id={`${stage}-${i}`}
              label={prompt.prompt}
              help="A few sentences is enough."
              reference={prompt.points}
              state={answers[i] ?? EMPTY_WRITTEN}
              onChange={(answer) => {
                const updated = { ...answers, [i]: answer };
                update(stage === 'deepDive' ? { deepDive: updated } : { failures: updated });
              }}
            />
          ))}
        </>
      );
    }

    case 'review': {
      const summary = summarise(spec, state);
      const toRevisit = summary.results.filter((r) => r.result.missed.length > 0);
      return (
        <>
          <StageIntro title="Review">
            {summary.attempted === 0
              ? 'Nothing to review yet. Work through the stages, then come back here.'
              : `${summary.passed} of ${summary.total} stages are passable${
                  summary.finished ? '.' : `, with ${summary.total - summary.attempted} still to do.`
                }`}
          </StageIntro>

          <table className="review">
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Result</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {summary.results.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="review__stage"
                      onClick={() => goTo(STAGES.findIndex((s) => s.id === r.id))}
                    >
                      {r.name}
                    </button>
                  </th>
                  <td>
                    <span className={`result result--${r.result.status}`}>{STATUS_WORDS[r.result.status]}</span>
                  </td>
                  <td>{r.result.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {toRevisit.length > 0 && (
            <section className="practice__block">
              <h4>Go back over</h4>
              {toRevisit.map((r) => (
                <div key={r.id} className="revisit">
                  <h5>{r.name}</h5>
                  <ul>
                    {r.result.missed.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </>
      );
    }
  }
}

function StageIntro({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="practice__stage">
      <h3>{title}</h3>
      <p>{children}</p>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Write first, then compare with the reference
// ---------------------------------------------------------------------------

interface WrittenAnswerProps {
  id: string;
  label: string;
  help: string;
  rows?: number;
  reference: ReferencePoint[];
  state: WrittenState;
  onChange: (state: WrittenState) => void;
}

function WrittenAnswer({ id, label, help, rows = 5, reference, state, onChange }: WrittenAnswerProps) {
  if (!state.submitted) {
    return (
      <section className="practice__block">
        <label className="written__label" htmlFor={id}>
          {label}
        </label>
        <p className="practice__help" id={`${id}-help`}>
          {help}
        </p>
        <textarea
          id={id}
          className="written__input"
          rows={rows}
          aria-describedby={`${id}-help`}
          value={state.answer}
          onChange={(event) => onChange({ ...state, answer: event.target.value })}
        />
        <button
          type="button"
          className="button"
          disabled={state.answer.trim() === ''}
          onClick={() => onChange({ ...state, submitted: true, overrides: {} })}
        >
          Submit for review
        </button>
      </section>
    );
  }

  const evaluation = evaluateAnswer(state.answer, reference, state.overrides);
  return (
    <section className="practice__block">
      <h4 className="written__label">{label}</h4>
      <p className="written__answer">{state.answer}</p>
      <button type="button" className="button button--quiet" onClick={() => onChange({ ...state, submitted: false })}>
        Revise my answer
      </button>

      <p className={`verdict${evaluation.passed ? '' : ' verdict--failing'}`} aria-live="polite">
        {evaluation.passed
          ? `Passable: you covered ${evaluation.coveredMust} of ${evaluation.totalMust} essentials.`
          : `Not yet: you covered ${evaluation.coveredMust} of ${evaluation.totalMust} essentials, and ${evaluation.needed} are needed.`}
      </p>

      <fieldset className="reference">
        <legend>Compare with the reference</legend>
        <p className="practice__help">
          The check only looks for key words, so it can be wrong. Tick or untick a point if it misjudged your answer.
        </p>
        {evaluation.points.map((point, i) => (
          <label key={point.text} className={`reference__point${point.covered ? ' is-covered' : ''}`}>
            <input
              type="checkbox"
              checked={point.covered}
              onChange={() => onChange({ ...state, overrides: { ...state.overrides, [i]: !point.covered } })}
            />
            <span>
              {point.text}
              {!point.must && <span className="reference__tag"> Nice to have.</span>}
              {point.why && <span className="reference__why">{point.why}</span>}
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}
