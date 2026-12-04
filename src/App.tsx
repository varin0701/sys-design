import { useEffect, useMemo, useState } from 'react';
import { lessonFor, problems } from './data';
import { Learn } from './Learn';
import { Library } from './Library';
import { Practice } from './Practice';
import { chapters } from './notes';
import { load, save } from './storage';
import type { Mode } from './types';
import { Workspace } from './Workspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

const MODES: Array<{ id: Mode; label: string; title: string }> = [
  { id: 'learn', label: 'Learn', title: 'Lessons that explain each topic in full' },
  { id: 'practice', label: 'Practice', title: 'Take a question through every interview stage' },
  { id: 'sandbox', label: 'Sandbox', title: 'Build and break designs freely' },
  { id: 'library', label: 'Library', title: 'Read the system design notes' },
];

/** Problems whose design the simulator can carry: any with a canvas lab, a canvas design, or no practice block. */
const CANVAS_PROBLEMS = problems.filter(
  (p) => lessonFor(p.id) !== null || !p.practice || p.practice.design.mode === 'canvas',
);

function loadMode(): Mode {
  const saved = load('mode');
  return saved === 'practice' || saved === 'sandbox' || saved === 'library' ? saved : 'learn';
}

export default function App() {
  const [problemId, setProblemId] = useState(() => CANVAS_PROBLEMS[0]?.id ?? problems[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>(loadMode);
  const [briefOpen, setBriefOpen] = useState(() => load('briefOpen') !== false);
  const [chapterId, setChapterId] = useState<string | null>(() => {
    const saved = load('library:chapter');
    return typeof saved === 'string' ? saved : null;
  });
  /** The problem whose hands-on canvas lab is open inside Learn, if any. */
  const [labId, setLabId] = useState<string | null>(null);

  useEffect(() => save('mode', mode), [mode]);
  useEffect(() => save('briefOpen', briefOpen), [briefOpen]);
  useEffect(() => save('library:chapter', chapterId), [chapterId]);

  const availableChapters = useMemo(() => chapters.map((c) => c.number), []);

  /** Chapter number → title of the question that practises it. */
  const practice = useMemo(() => {
    const byChapter: Record<number, string> = {};
    for (const p of problems) if (p.notesChapter !== undefined && p.practice) byChapter[p.notesChapter] = p.title;
    return byChapter;
  }, []);

  const openChapter = (chapterNumber: number) => {
    const chapter = chapters.find((c) => c.number === chapterNumber);
    if (!chapter) return;
    setChapterId(chapter.id);
    setMode('library');
  };

  const openPractice = (questionId: string) => {
    // Practice reads its current question from storage when it opens.
    save('practice:current', questionId);
    setMode('practice');
  };

  const practiseChapter = (chapterNumber: number) => {
    const match = problems.find((p) => p.notesChapter === chapterNumber && p.practice);
    if (match) openPractice(match.id);
  };

  const sandboxProblem = CANVAS_PROBLEMS.find((p) => p.id === problemId) ?? CANVAS_PROBLEMS[0] ?? problems[0];
  const labProblem = labId ? problems.find((p) => p.id === labId && lessonFor(p.id)) : undefined;

  if (!sandboxProblem) {
    return (
      <main className="empty">
        <h1>System Design Visualizer</h1>
        <p>No problems found. Add a JSON file to the problems folder and reload.</p>
      </main>
    );
  }

  const notesFor = (chapter: number | undefined) =>
    chapter !== undefined && availableChapters.includes(chapter) ? () => openChapter(chapter) : undefined;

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

        {mode === 'sandbox' && CANVAS_PROBLEMS.length > 1 && (
          <select
            className="topbar__problem"
            aria-label="Problem"
            value={sandboxProblem.id}
            onChange={(event) => setProblemId(event.target.value)}
          >
            {CANVAS_PROBLEMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
      </header>

      {/* Keyed by tab, so a screen that failed is given a fresh start when you come back to it. */}
      <ErrorBoundary key={mode} screen={MODES.find((m) => m.id === mode)?.label ?? 'This screen'}>
        {mode === 'library' && (
          <Library
            chapterId={chapterId}
            onChapterChange={setChapterId}
            practice={practice}
            onPractise={practiseChapter}
          />
        )}

        {mode === 'practice' && <Practice availableChapters={availableChapters} onOpenChapter={openChapter} />}

        {mode === 'learn' && !labProblem && (
          <Learn
            availableChapters={availableChapters}
            onOpenChapter={openChapter}
            onPractise={openPractice}
            onOpenLab={setLabId}
          />
        )}

        {mode === 'learn' && labProblem && (
          <div className="lab">
            <div className="lab__bar">
              <button type="button" className="button button--quiet" onClick={() => setLabId(null)}>
                Back to lessons
              </button>
              <p>Hands-on lab: {labProblem.title}. You build the design on the canvas, one step at a time.</p>
            </div>
            <Workspace
              problem={labProblem}
              lesson={lessonFor(labProblem.id)}
              mode="learn"
              briefOpen={briefOpen}
              onToggleBrief={() => setBriefOpen((open) => !open)}
              onOpenNotes={notesFor(labProblem.notesChapter)}
            />
          </div>
        )}

        {mode === 'sandbox' && (
          <Workspace
            problem={sandboxProblem}
            lesson={null}
            mode="sandbox"
            briefOpen={briefOpen}
            onToggleBrief={() => setBriefOpen((open) => !open)}
            onOpenNotes={notesFor(sandboxProblem.notesChapter)}
          />
        )}
      </ErrorBoundary>
    </div>
  );
}
