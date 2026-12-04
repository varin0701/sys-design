import { useEffect, useMemo, useRef, useState } from 'react';
import { renderMarkdown, type RenderedMarkdown } from './markdown';
import {
  FURTHER_READING_ID,
  NOTES_REPOSITORY,
  chapters,
  hasFurtherReading,
  loadChapter,
  loadFurtherReading,
} from './notes';
import { load, save } from './storage';

interface Entry {
  id: string;
  /** Chapter number, or null for pages that aren't chapters. */
  number: number | null;
  title: string;
  group: string;
}

const entries: Entry[] = [
  ...chapters.map((c) => ({ id: c.id, number: c.number, title: c.title, group: c.group })),
  ...(hasFurtherReading
    ? [{ id: FURTHER_READING_ID, number: null, title: 'Further reading', group: 'More' }]
    : []),
];

const groups: Array<{ name: string; entries: Entry[] }> = [];
for (const entry of entries) {
  const group = groups.find((g) => g.name === entry.group);
  if (group) group.entries.push(entry);
  else groups.push({ name: entry.group, entries: [entry] });
}

type Page =
  | { id: string; status: 'loading' }
  | { id: string; status: 'ready'; rendered: RenderedMarkdown }
  | { id: string; status: 'failed'; message: string };

interface LibraryProps {
  chapterId: string | null;
  onChapterChange: (id: string) => void;
  /** Chapter number → title of the problem you can practise for it. */
  practice: Record<number, string>;
  onPractise: (chapterNumber: number) => void;
}

function loadRead(): string[] {
  const saved = load('library:read');
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
}

export function Library({ chapterId, onChapterChange, practice, onPractise }: LibraryProps) {
  const current = entries.find((e) => e.id === chapterId) ?? entries[0] ?? null;
  const [page, setPage] = useState<Page | null>(null);
  const [read, setRead] = useState<string[]>(loadRead);
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => save('library:read', read), [read]);

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    setPage({ id: current.id, status: 'loading' });
    const chapter = chapters.find((c) => c.id === current.id);
    const loading = chapter ? loadChapter(chapter) : loadFurtherReading();
    loading
      .then(({ source, resolveImage }) => {
        if (cancelled) return;
        setPage({ id: current.id, status: 'ready', rendered: renderMarkdown(source, { resolveImage }) });
        articleRef.current?.scrollTo?.({ top: 0 });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'The file could not be read.';
        setPage({ id: current.id, status: 'failed', message });
      });
    return () => {
      cancelled = true;
    };
  }, [current]);

  const sections = useMemo(
    () => (page?.status === 'ready' ? page.rendered.headings.filter((h) => h.depth === 2) : []),
    [page],
  );

  if (!current) {
    return (
      <div className="library library--empty">
        <div className="library__empty">
          <h2>No notes found</h2>
          <p>
            The Library reads the system design notes from a folder called <code>notes-source</code> inside this
            project. To add them, run this in the project folder and reload:
          </p>
          <pre className="md-code">
            <code>git clone {NOTES_REPOSITORY} notes-source</code>
          </pre>
        </div>
      </div>
    );
  }

  const index = entries.indexOf(current);
  const previous = index > 0 ? entries[index - 1] : null;
  const next = index < entries.length - 1 ? entries[index + 1] : null;
  const isRead = read.includes(current.id);
  const readCount = chapters.filter((c) => read.includes(c.id)).length;
  const practiceTitle = current.number !== null ? practice[current.number] : undefined;

  const toggleRead = () =>
    setRead((ids) => (ids.includes(current.id) ? ids.filter((id) => id !== current.id) : [...ids, current.id]));

  const jumpTo = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  };

  return (
    <div className="library">
      <nav className="library__chapters" aria-label="Chapters">
        <p className="library__count">
          {readCount} of {chapters.length} chapters read
        </p>
        {groups.map((group) => (
          <section key={group.name}>
            <h2 className="panel-heading">{group.name}</h2>
            <ol>
              {group.entries.map((entry) => {
                const done = read.includes(entry.id);
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={`library__link${entry.id === current.id ? ' is-current' : ''}`}
                      aria-current={entry.id === current.id ? 'page' : undefined}
                      onClick={() => onChapterChange(entry.id)}
                    >
                      <span className="library__number">{entry.number ?? ''}</span>
                      <span className="library__name">{entry.title}</span>
                      {done && (
                        <span className="tick is-done" aria-hidden="true">
                          ✓
                        </span>
                      )}
                      {done && <span className="visually-hidden"> (read)</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
        <p className="library__credit">
          Notes by{' '}
          <a href={NOTES_REPOSITORY} target="_blank" rel="noreferrer noopener">
            liquidslr on GitHub
          </a>
          , based on <cite>System Design Interview</cite> by Alex Xu. Read here from your own copy in the
          notes-source folder.
        </p>
      </nav>

      <article className="library__article" ref={articleRef} aria-busy={page?.status === 'loading'}>
        <div className="library__page">
          <header className="library__head">
            {current.number !== null && <p className="library__kicker">Chapter {current.number}</p>}
            <h2 className="library__title">{current.title}</h2>
            {practiceTitle && current.number !== null && (
              <button type="button" className="button" onClick={() => onPractise(current.number!)}>
                Work on this one: {practiceTitle}
              </button>
            )}
          </header>

          {(!page || page.status === 'loading') && <p className="library__status">Opening the chapter.</p>}
          {page?.status === 'failed' && (
            <p className="library__status library__status--failed">
              This chapter could not be opened. {page.message} Check that the notes-source folder is still in
              the project, then reload.
            </p>
          )}
          {page?.status === 'ready' && page.id === current.id && (
            <div className="md">{page.rendered.body}</div>
          )}

          <footer className="library__foot">
            {current.number !== null && (
              <button
                type="button"
                className={`button${isRead ? ' button--quiet' : ''}`}
                aria-pressed={isRead}
                onClick={toggleRead}
              >
                {isRead ? 'Marked as read' : 'Mark as read'}
              </button>
            )}
            <div className="library__turn">
              {previous && (
                <button type="button" className="button button--quiet" onClick={() => onChapterChange(previous.id)}>
                  Previous: {previous.title}
                </button>
              )}
              {next && (
                <button type="button" className="button button--quiet" onClick={() => onChapterChange(next.id)}>
                  Next: {next.title}
                </button>
              )}
            </div>
          </footer>
        </div>
      </article>

      <aside className="library__sections" aria-label="In this chapter">
        {sections.length > 0 && (
          <>
            <h2 className="panel-heading">In this chapter</h2>
            <ol>
              {sections.map((heading) => (
                <li key={heading.id}>
                  <button type="button" className="library__jump" onClick={() => jumpTo(heading.id)}>
                    {heading.text}
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </aside>
    </div>
  );
}
