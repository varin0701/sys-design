import { useEffect, useMemo, useState } from 'react';
import { lessonFor, problems } from './data';
import { Library } from './Library';
import { chapters } from './notes';
import { load, save } from './storage';
import type { Mode } from './types';
import { Workspace } from './Workspace';
import './styles.css';

const MODES: Array<{ id: Mode; label: string; title: string }> = [
  { id: 'learn', label: 'Learn', title: 'A guided lesson, step by step' },
  { id: 'sandbox', label: 'Sandbox', title: 'Build and break designs freely' },
  { id: 'library', label: 'Library', title: 'Read the system design notes' },
];

function loadMode(): Mode {
  const saved = load('mode');
  return saved === 'sandbox' || saved === 'library' ? saved : 'learn';
}

export default function App() {
  const [problemId, setProblemId] = useState(problems[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>(loadMode);
  const [briefOpen, setBriefOpen] = useState(() => load('briefOpen') !== false);
  const [chapterId, setChapterId] = useState<string | null>(() => {
    const saved = load('library:chapter');
    return typeof saved === 'string' ? saved : null;
  });

  useEffect(() => save('mode', mode), [mode]);
  useEffect(() => save('briefOpen', briefOpen), [briefOpen]);
  useEffect(() => save('library:chapter', chapterId), [chapterId]);

  const problem = problems.find((p) => p.id === problemId) ?? problems[0];

  /** Chapter number → title of the problem that practises it. */
  const practice = useMemo(() => {
    const byChapter: Record<number, string> = {};
    for (const p of problems) if (p.notesChapter !== undefined) byChapter[p.notesChapter] = p.title;
    return byChapter;
  }, []);

  const openChapter = (chapterNumber: number) => {
    const chapter = chapters.find((c) => c.number === chapterNumber);
    if (!chapter) return;
    setChapterId(chapter.id);
    setMode('library');
  };

  const practise = (chapterNumber: number) => {
    const match = problems.find((p) => p.notesChapter === chapterNumber);
    if (!match) return;
    setProblemId(match.id);
    setMode('learn');
  };

  if (!problem) {
    return (
      <main className="empty">
        <h1>System Design Visualizer</h1>
        <p>No problems found. Add a JSON file to the problems folder and reload.</p>
      </main>
    );
  }

  const notesChapter = problem.notesChapter;
  const openNotes =
    notesChapter !== undefined && chapters.some((c) => c.number === notesChapter)
      ? () => openChapter(notesChapter)
      : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="topbar__title">System Design Visualizer</h1>

        <div className="modes" role="group" aria-label="Mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="modes__button"
              aria-pressed={mode === m.id}
              title={m.title}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {problems.length > 1 && mode !== 'library' && (
          <select
            className="topbar__problem"
            aria-label="Problem"
            value={problem.id}
            onChange={(event) => setProblemId(event.target.value)}
          >
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
      </header>

      {mode === 'library' ? (
        <Library chapterId={chapterId} onChapterChange={setChapterId} practice={practice} onPractise={practise} />
      ) : (
        <Workspace
          problem={problem}
          lesson={lessonFor(problem.id)}
          mode={mode}
          briefOpen={briefOpen}
          onToggleBrief={() => setBriefOpen((open) => !open)}
          onOpenNotes={openNotes}
        />
      )}
    </div>
  );
}
