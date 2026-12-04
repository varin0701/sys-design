# Handoff: System Design Visualizer

Read this before changing anything. It covers what exists, why it is built this way, what is unverified, and what to do next. `README.md` covers setup and commands.

## Who this is for

The owner is preparing for system design interviews (mid to senior level) and had never done one before starting. They learn best when a topic is **explained in full first**, then practised. They expect production quality and full use of any source material they provide: do not ship small "starter" subsets.

## What the app is

Vite + React + TypeScript, React Flow for the canvas. No backend yet. Four tabs:

| Tab | What it does | Main files |
|---|---|---|
| Learn | Catalogue of 52 explain-first lessons: 3 foundations, 24 patterns (`learn/*.json`), and a worked answer for each of the 25 practice questions (generated from `problems/*.json`). Each lesson ends with links into Practice. The old step-by-step canvas lesson for the URL shortener opens as a "hands-on lab" from its worked answer. | `src/Learn.tsx`, `src/learnEngine.ts`, `src/components/Figure.tsx`, `learn/` |
| Practice | Pick one of 25 questions and take it through Requirements → Estimates → API → High-level design → Deep dive → Failures → Review. The learner writes first, then compares with a reference. | `src/Practice.tsx`, `src/practiceEngine.ts`, `src/components/DesignPanel.tsx`, `problems/` |
| Sandbox | Free canvas: build an architecture, set traffic and cache hit rate, kill nodes, hover any node to see its load math. | `src/Workspace.tsx`, `src/sim.ts`, `src/components/` |
| Library | Renders the 28 chapters of notes from `notes-source/` (not in the repo; clone https://github.com/liquidslr/system-design-notes into it). | `src/Library.tsx`, `src/notes.ts`, `src/markdown.tsx` |

Progress is saved in browser localStorage (`src/storage.ts`, keys prefixed `system-design-visualizer:v1:`).

## Key design decisions

- **`src/sim.ts` is a pure, deterministic function.** Same graph + traffic = same result. Default capacities in `config/components.json` are tuned so the naive design fails at 3,900 req/s and LB + 6 app servers + cache passes. Lesson diagrams of kind `"simulation"` run through the real simulator, so their numbers are true.
- **Content is data, checked by tests.** `src/questionChecks.ts` and `validateTopic` in `src/learnEngine.ts` hold the quality rules. The tests glob every file in `problems/` and `learn/`, so a bad new file fails `npm test` with a plain-English reason. Tests also require exactly one question per notes chapter 4–28, the three foundations, and at least one pattern lesson linked to every question.
- **Answer checking is a placeholder.** `evaluateAnswer` in `src/practiceEngine.ts` matches key words against reference points; 60% of essential points = passable; the learner can correct any tick. **The planned AI evaluator replaces only that function** and must return the same `Evaluation` shape.
- **The notes are third-party** (based on Alex Xu's *System Design Interview*, no licence). They are read locally and gitignored. Lessons and questions are written in our own words; never copy the notes' text into the repo.
- **Filename trap:** macOS is case-insensitive, so `practice.ts` and `Practice.tsx` collide. That is why the engines are named `practiceEngine.ts` and `learnEngine.ts`. Keep that convention.
- **Scroll containers must be plain blocks**, not grids with a `1fr` row; that caused a "white page ends mid-scroll" bug once.
- Visual style: "drafting sheet": ink `#18233a` on paper `#eef1f5`, IBM Plex Sans; saturated colour only for load status (green/amber/red); blue `#2f5bea` only for interactive things.

## State at handoff

- Typecheck passes; 186 tests pass (run under a stand-in runner, since the previous assistant's sandbox could not install packages). The owner had confirmed earlier rounds pass with real `npm test`.
- Every lesson, question and stage renders without errors in a server-side test.
- **Not yet verified in a browser:** the new Learn page and its 84 diagrams (sizing and layout), and the Practice picker filters. Check these first.
- **Content review:** the 21 newer questions and 26 of the 27 lessons were drafted in parallel by sub-agents and passed the automatic rules, but were not all read line by line. Some scale numbers are stated assumptions where the notes give none (consistent hashing, key-value store, message queue, metrics). A careful content review is worthwhile.
- Repo: https://github.com/varin0701/sys-design. The latest work may not be committed yet; run `git status`.

## Next steps, in rough order

1. Open the app (`npm install`, `npm test`, `npm run dev`), check Learn and Practice visually, fix layout issues, commit.
2. **AI evaluator** for Practice answers: a small Node/Express server (API key in `.env`, never in the frontend; `.env.example` exists and Vite proxies `/api` to port 8787) that replaces `evaluateAnswer`. The owner will write AI evals separately.
3. **AI tutor** (explains fully, sees the canvas) and **mock interviewer** (one follow-up at a time, targets the weakest part, never gives the full answer, ends with a rubric scorecard). The original spec put prompts in `prompts/tutor.md` and `prompts/interviewer.md`.
4. More canvas-based questions: the simulator only models request/response web tiers, so 23 of 25 questions use a written design stage.
5. If the app is to be hosted for others: accounts and server-side progress.

## Commands

`npm run dev`, `npm test`, `npm run typecheck`, `npm run build`. See `README.md` for adding questions and lessons.
