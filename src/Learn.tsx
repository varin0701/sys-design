import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { lessonFor, problems, topics } from './data';
import { TRACK_NAMES, type Topic } from './learnEngine';
import type { PracticeSpec, ReferencePoint } from './practiceEngine';
import { load, save } from './storage';
import type { Problem } from './types';
import { Figure } from './components/Figure';

type Design = Problem & { practice: PracticeSpec };

/** One thing you can learn: an authored lesson, or the worked answer to a design question. */
type Entry =
  | { key: string; kind: 'topic'; title: string; summary: string; heading: string; topic: Topic }
  | { key: string; kind: 'design'; title: string; summary: string; heading: string; design: Design };

const designs = problems.filter((p): p is Design => p.practice !== undefined);

const entries: Entry[] = [
  ...topics.map(
    (topic): Entry => ({
      key: `topic:${topic.id}`,
      kind: 'topic',
      title: topic.title,
      summary: topic.summary,
      heading: topic.track === 'foundations' ? TRACK_NAMES.foundations : (topic.group ?? TRACK_NAMES.patterns),
      topic,
    }),
  ),
  ...designs.map(
    (design): Entry => ({
      key: `design:${design.id}`,
      kind: 'design',
      title: design.title,
      summary: design.summary,
      heading: `${design.practice.difficulty} designs`,
      design,
    }),
  ),
];

/** The catalogue's three parts, each a list of headed groups. */
const PARTS: Array<{ name: string; blurb: string; match: (entry: Entry) => boolean }> = [
  {
    name: 'Foundations',
    blurb: 'Start here. How the interview runs, how to estimate, and the path from one server to millions of users.',
    match: (e) => e.kind === 'topic' && e.topic.track === 'foundations',
  },
  {
    name: 'Patterns',
    blurb: 'The building blocks every design is made from. Each lesson covers one: what it solves, how it works, what it costs and how it fails.',
    match: (e) => e.kind === 'topic' && e.topic.track === 'patterns',
  },
  {
    name: 'Designs',
    blurb: 'Complete answers to interview questions, stage by stage. Read one, then do the same question yourself in Practice.',
    match: (e) => e.kind === 'design',
  },
];

function grouped(list: Entry[]): Array<{ heading: string; entries: Entry[] }> {
  const groups: Array<{ heading: string; entries: Entry[] }> = [];
  for (const entry of list) {
    const group = groups.find((g) => g.heading === entry.heading);
    if (group) group.entries.push(entry);
    else groups.push({ heading: entry.heading, entries: [entry] });
  }
  return groups;
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

interface LearnProps {
  /** Chapter numbers the Library can open. */
  availableChapters: number[];
  onOpenChapter: (chapterNumber: number) => void;
  onPractise: (questionId: string) => void;
  /** Opens the hands-on canvas lab for a problem that has one. */
  onOpenLab: (problemId: string) => void;
}

export function Learn({ availableChapters, onOpenChapter, onPractise, onOpenLab }: LearnProps) {
  const [currentKey, setCurrentKey] = useState<string | null>(() => {
    const saved = load('learn:current');
    return typeof saved === 'string' && entries.some((e) => e.key === saved) ? saved : null;
  });
  const [learned, setLearned] = useState<string[]>(() => {
    const saved = load('learn:done');
    return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : [];
  });
  const [query, setQuery] = useState('');
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => save('learn:current', currentKey), [currentKey]);
  useEffect(() => save('learn:done', learned), [learned]);
  useEffect(() => {
    articleRef.current?.scrollTo?.({ top: 0 });
  }, [currentKey]);

  const current = entries.find((e) => e.key === currentKey) ?? null;
  const learnedCount = entries.filter((e) => learned.includes(e.key)).length;

  // ---- Catalogue ----------------------------------------------------------

  if (!current) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (entry: Entry) => {
      const haystack = `${entry.title} ${entry.summary} ${entry.heading}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    };
    const visible = entries.filter(matches);

    return (
      <div className="learn learn--catalogue">
        <div className="learn__page">
          <header className="practice__intro">
            <h2 className="practice__heading">Learn</h2>
            <p>
              Every lesson explains its subject in full before anything is asked of you: the problem, how the
              solution works, the numbers, the trade-offs and how it fails. Pick any lesson, in any order.
            </p>
          </header>

          <div className="picker-tools">
            <div className="picker-tools__field">
              <label htmlFor="learn-search">Search the lessons</label>
              <input
                id="learn-search"
                type="search"
                placeholder="For example cache, sharding or chat"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          </div>
          <p className="picker-count" aria-live="polite">
            {words.length > 0 ? `Showing ${visible.length} of ${entries.length} lessons. ` : `${entries.length} lessons. `}
            {learnedCount} learned.
          </p>
          {visible.length === 0 && <p>No lesson matches. Try a different word.</p>}

          {PARTS.map((part) => {
            const list = visible.filter(part.match);
            if (list.length === 0) return null;
            return (
              <section key={part.name} className="learn__part">
                <h3>{part.name}</h3>
                <p className="learn__blurb">{part.blurb}</p>
                {grouped(list).map((group) => (
                  <div key={group.heading} className="learn__group">
                    {group.heading !== part.name && <h4>{group.heading}</h4>}
                    <ul>
                      {group.entries.map((entry) => {
                        const done = learned.includes(entry.key);
                        return (
                          <li key={entry.key}>
                            <button type="button" className="lesson-row" onClick={() => setCurrentKey(entry.key)}>
                              <span className={`tick${done ? ' is-done' : ''}`} aria-hidden="true">
                                {done ? '✓' : ''}
                              </span>
                              <span className="lesson-row__text">
                                <span className="lesson-row__title">{entry.title}</span>
                                <span className="lesson-row__summary">{entry.summary}</span>
                              </span>
                              <span className="lesson-row__meta">
                                {entry.kind === 'topic' ? `${entry.topic.minutes} min` : 'Worked answer'}
                                {done && <span className="visually-hidden">, learned</span>}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  // ---- Reader -------------------------------------------------------------

  const index = entries.indexOf(current);
  const previous = index > 0 ? entries[index - 1] : null;
  const next = index < entries.length - 1 ? entries[index + 1] : null;
  const isLearned = learned.includes(current.key);
  const toggleLearned = () =>
    setLearned((keys) => (keys.includes(current.key) ? keys.filter((k) => k !== current.key) : [...keys, current.key]));

  const headings =
    current.kind === 'topic'
      ? [...current.topic.sections.map((s) => s.heading), 'In the interview', 'Remember']
      : DESIGN_SECTIONS;

  const jumpTo = (heading: string) => {
    const target = document.getElementById(slug(heading));
    if (!target) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  };

  const chapterButtons = (numbers: number[]) =>
    numbers
      .filter((n) => availableChapters.includes(n))
      .map((n) => (
        <button key={n} type="button" className="button button--quiet" onClick={() => onOpenChapter(n)}>
          Read chapter {n} of the notes
        </button>
      ));

  return (
    <div className="library learn">
      <nav className="library__chapters" aria-label="Lessons">
        <button type="button" className="button button--quiet learn__back" onClick={() => setCurrentKey(null)}>
          All lessons
        </button>
        <p className="library__count">
          {learnedCount} of {entries.length} learned
        </p>
        {grouped(entries).map((group) => (
          <section key={group.heading}>
            <h2 className="panel-heading">{group.heading}</h2>
            <ol>
              {group.entries.map((entry) => {
                const done = learned.includes(entry.key);
                return (
                  <li key={entry.key}>
                    <button
                      type="button"
                      className={`library__link${entry.key === current.key ? ' is-current' : ''}`}
                      aria-current={entry.key === current.key ? 'page' : undefined}
                      onClick={() => setCurrentKey(entry.key)}
                    >
                      <span className="library__name">{entry.title}</span>
                      {done && (
                        <span className="tick is-done" aria-hidden="true">
                          ✓
                        </span>
                      )}
                      {done && <span className="visually-hidden"> (learned)</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </nav>

      <article className="library__article" ref={articleRef}>
        <div className="library__page learn__lesson">
          {current.kind === 'topic' ? (
            <TopicLesson
              topic={current.topic}
              onPractise={onPractise}
              chapterButtons={chapterButtons(current.topic.notesChapters)}
            />
          ) : (
            <DesignLesson
              design={current.design}
              onPractise={() => onPractise(current.design.id)}
              onOpenTopic={(id) => setCurrentKey(`topic:${id}`)}
              onOpenLab={lessonFor(current.design.id) ? () => onOpenLab(current.design.id) : undefined}
              chapterButtons={chapterButtons(current.design.notesChapter !== undefined ? [current.design.notesChapter] : [])}
            />
          )}

          <footer className="library__foot">
            <button
              type="button"
              className={`button${isLearned ? ' button--quiet' : ''}`}
              aria-pressed={isLearned}
              onClick={toggleLearned}
            >
              {isLearned ? 'Marked as learned' : 'Mark as learned'}
            </button>
            <div className="library__turn">
              {previous && (
                <button type="button" className="button button--quiet" onClick={() => setCurrentKey(previous.key)}>
                  Previous: {previous.title}
                </button>
              )}
              {next && (
                <button type="button" className="button button--quiet" onClick={() => setCurrentKey(next.key)}>
                  Next: {next.title}
                </button>
              )}
            </div>
          </footer>
        </div>
      </article>

      <aside className="library__sections" aria-label="On this page">
        <h2 className="panel-heading">On this page</h2>
        <ol>
          {headings.map((heading) => (
            <li key={heading}>
              <button type="button" className="library__jump" onClick={() => jumpTo(heading)}>
                {heading}
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// An authored lesson
// ---------------------------------------------------------------------------

function SectionHeading({ children }: { children: string }) {
  return (
    <h3 id={slug(children)} className="md-heading md-heading--2" tabIndex={-1}>
      {children}
    </h3>
  );
}

interface TopicLessonProps {
  topic: Topic;
  onPractise: (questionId: string) => void;
  chapterButtons: ReactNode[];
}

function TopicLesson({ topic, onPractise, chapterButtons }: TopicLessonProps) {
  const related = useMemo(() => designs.filter((d) => topic.usedIn.includes(d.id)), [topic]);
  return (
    <>
      <header className="library__head">
        <p className="library__kicker">
          {topic.track === 'foundations' ? TRACK_NAMES.foundations : `Pattern: ${topic.group}`}, about {topic.minutes}{' '}
          minutes
        </p>
        <h2 className="library__title">{topic.title}</h2>
        <p className="learn__summary">{topic.summary}</p>
      </header>

      <div className="md">
        {topic.sections.map((section) => (
          <section key={section.heading} className="learn__section">
            <SectionHeading>{section.heading}</SectionHeading>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.points && (
              <ul>
                {section.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            )}
            {section.table && (
              <div className="md-table">
                <table>
                  <thead>
                    <tr>
                      {section.table.columns.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {section.example && (
              <div className="worked">
                <p className="worked__title">Worked example: {section.example.title}</p>
                <ol>
                  {section.example.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ol>
              </div>
            )}
            {section.figure && <Figure figure={section.figure} />}
          </section>
        ))}

        <section className="learn__section">
          <SectionHeading>In the interview</SectionHeading>
          <p>How you might put it:</p>
          <blockquote className="say-it">{topic.interview.say}</blockquote>
          <dl className="levels">
            <dt>At mid level</dt>
            <dd>{topic.interview.mid}</dd>
            <dt>At senior level</dt>
            <dd>{topic.interview.senior}</dd>
          </dl>
          <p>Common mistakes:</p>
          <ul>
            {topic.interview.mistakes.map((mistake) => (
              <li key={mistake}>{mistake}</li>
            ))}
          </ul>
        </section>

        <section className="learn__section">
          <SectionHeading>Remember</SectionHeading>
          <ul className="recap">
            {topic.recap.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
      </div>

      {(related.length > 0 || chapterButtons.length > 0) && (
        <section className="learn__next">
          {related.length > 0 && (
            <>
              <h3>Now use it</h3>
              <p>These practice questions lean on this lesson. Do one from a blank page.</p>
              <div className="learn__buttons">
                {related.map((design) => (
                  <button key={design.id} type="button" className="button" onClick={() => onPractise(design.id)}>
                    Practise: {design.title}
                  </button>
                ))}
              </div>
            </>
          )}
          {chapterButtons.length > 0 && <div className="learn__buttons">{chapterButtons}</div>}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// The worked answer to a design question, built from its question file
// ---------------------------------------------------------------------------

const DESIGN_SECTIONS = [
  'The question',
  'Requirements',
  'Estimates',
  'API',
  'High-level design',
  'Deep dive',
  'Failures',
  'Patterns it uses',
];

function Points({ points }: { points: ReferencePoint[] }) {
  return (
    <ul>
      {points.map((point) => (
        <li key={point.text}>
          {point.text}
          {point.must === false && <span className="reference__tag"> A good extra, not essential.</span>}
          {point.why && <span className="reference__why">{point.why}</span>}
        </li>
      ))}
    </ul>
  );
}

interface DesignLessonProps {
  design: Design;
  onPractise: () => void;
  onOpenTopic: (topicId: string) => void;
  onOpenLab?: () => void;
  chapterButtons: ReactNode[];
}

function DesignLesson({ design, onPractise, onOpenTopic, onOpenLab, chapterButtons }: DesignLessonProps) {
  const spec = design.practice;
  const patterns = useMemo(() => topics.filter((t) => t.usedIn.includes(design.id)), [design]);

  return (
    <>
      <header className="library__head">
        <p className="library__kicker">Worked answer, {spec.difficulty.toLowerCase()} level</p>
        <h2 className="library__title">{design.title}</h2>
        <p className="learn__summary">{design.summary}</p>
      </header>

      <div className="md">
        <section className="learn__section">
          <SectionHeading>The question</SectionHeading>
          <blockquote className="say-it">{spec.prompt}</blockquote>
          <p>
            This page is the whole answer, in the order you would give it in an interview. Read it through. When it
            makes sense, do the same question yourself in Practice, where nothing is shown until you have written
            your own answer.
          </p>
        </section>

        <section className="learn__section">
          <SectionHeading>Requirements</SectionHeading>
          <p>
            The one-line question leaves almost everything open, so the first few minutes go on asking. These are
            the questions worth asking here, and what the interviewer would tell you.
          </p>
          <div className="md-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">You ask</th>
                  <th scope="col">You learn</th>
                </tr>
              </thead>
              <tbody>
                {spec.clarify.map((item) => (
                  <tr key={item.ask}>
                    <td>{item.ask}</td>
                    <td>{item.answer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>From those answers, what the system must do (the functional requirements):</p>
          <Points points={spec.functional} />
          <p>And how well it must do it (the non-functional requirements):</p>
          <Points points={spec.nonFunctional} />
        </section>

        <section className="learn__section">
          <SectionHeading>Estimates</SectionHeading>
          <p>Next, turn what you were told into sizes. Round hard; the aim is the right order of magnitude.</p>
          {spec.estimates.map((estimate) => (
            <div key={estimate.prompt} className="worked">
              <p className="worked__title">{estimate.prompt}</p>
              <p>{estimate.working}</p>
            </div>
          ))}
        </section>

        <section className="learn__section">
          <SectionHeading>API</SectionHeading>
          <p>The interface the system offers. A good answer states these:</p>
          <Points points={spec.api} />
        </section>

        <section className="learn__section">
          <SectionHeading>High-level design</SectionHeading>
          <p>The main parts of the design, and the reason each one is there:</p>
          <Points points={spec.design.reference} />
          {spec.design.mode === 'canvas' && (
            <p>In Practice you build this design on the canvas and send traffic through it.</p>
          )}
        </section>

        <section className="learn__section">
          <SectionHeading>Deep dive</SectionHeading>
          <p>The interviewer now picks the hard parts. For this question, expect these.</p>
          {spec.deepDive.map((prompt) => (
            <div key={prompt.prompt}>
              <h4 className="md-heading md-heading--3">{prompt.prompt}</h4>
              <Points points={prompt.points} />
            </div>
          ))}
        </section>

        <section className="learn__section">
          <SectionHeading>Failures</SectionHeading>
          <p>Finally, what happens when parts of it break. Trace where the traffic or the data goes next.</p>
          {spec.failures.map((prompt) => (
            <div key={prompt.prompt}>
              <h4 className="md-heading md-heading--3">{prompt.prompt}</h4>
              <Points points={prompt.points} />
            </div>
          ))}
        </section>

        <section className="learn__section">
          <SectionHeading>Patterns it uses</SectionHeading>
          {patterns.length === 0 ? (
            <p>No pattern lesson is linked to this design yet.</p>
          ) : (
            <>
              <p>Each of these has its own lesson, if any part of the answer above was new to you.</p>
              <div className="learn__buttons">
                {patterns.map((topic) => (
                  <button key={topic.id} type="button" className="button button--quiet" onClick={() => onOpenTopic(topic.id)}>
                    {topic.title}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="learn__next">
        <h3>Now do it yourself</h3>
        <p>Open this question in Practice and answer it from a blank page, stage by stage.</p>
        <div className="learn__buttons">
          <button type="button" className="button" onClick={onPractise}>
            Practise this question
          </button>
          {onOpenLab && (
            <button type="button" className="button button--quiet" onClick={onOpenLab}>
              Build it step by step on the canvas
            </button>
          )}
          {chapterButtons}
        </div>
      </section>
    </>
  );
}
