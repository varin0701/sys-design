# System Design Visualizer

A study tool for system design interviews. You learn a design step by step, practise whole interview questions end to end, break architectures in a traffic simulator, and read the notes behind it all in one place.

## The four tabs

| Tab | What it is for |
|---|---|
| Learn | A guided lesson. Each step explains an idea, asks you to predict what will happen, has you do it on the canvas, then shows the result. |
| Practice | A bank of interview questions. You take one through requirements, estimates, API, high-level design, deep dive and failures, writing your own answer before you see a reference. |
| Sandbox | A free canvas. Build an architecture, send traffic through it, kill components, and watch where it fails. |
| Library | The chapter notes each question is based on. |

## Getting started

You need Node.js 20 or later.

```
npm install
npm run dev
```

Then open the address it prints.

The Library reads its notes from a folder called `notes-source`, which is not part of this repository. To fill it:

```
git clone https://github.com/liquidslr/system-design-notes notes-source
```

Without that folder everything else still works, and the Library explains how to add it.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app for development. |
| `npm test` | Run the test suite: the simulator, the lesson, the notes reader, and every question file. |
| `npm run typecheck` | Check types without building. |
| `npm run build` | Type-check and build for production into `dist/`. |

## How it is put together

| Path | Contents |
|---|---|
| `src/sim.ts` | The traffic simulation. One pure function: the same design and traffic always give the same result. |
| `src/lesson.ts` | The lesson engine: steps, the checks a design must pass, answer checking. |
| `src/practiceEngine.ts` | The practice engine: stages, checking a written answer against reference points, results. |
| `src/questionChecks.ts` | Quality rules every question file must pass. The tests enforce them. |
| `src/Workspace.tsx` | The canvas, shared by Learn, Practice and Sandbox. |
| `config/components.json` | Capacity, latency and cost of each component, and its "what it does" card. |
| `problems/*.json` | One file per problem. A `practice` block makes it a practice question. |
| `lessons/*.json` | One file per guided lesson. |

Progress, answers and canvases are saved in the browser's local storage.

## Adding content

**A practice question.** Add a file to `problems/` shaped like the existing ones, then run `npm test`. The tests read every file in that folder and report, in plain words, anything that would misjudge a learner: a reference point no answer could match, an estimate with a range too wide to mean anything, and so on.

**A lesson.** Add a file to `lessons/` with a `problemId` matching a problem. `lessons/url-shortener.json` is the model.

**Tuning the simulator.** Edit `config/components.json`. If a change makes the lesson's numbers untrue, the tests say which.

## What is not built yet

- An AI evaluator for written answers. Today they are checked by matching key words against reference points, and you can correct any tick by hand. The evaluator will replace one function, `evaluateAnswer` in `src/practiceEngine.ts`.
- An AI tutor and a mock interviewer.
- Guided lessons beyond the URL shortener.
- Simulator support for systems that are not a request-and-response web tier. Those questions are designed in words for now.

## Credits

The Library shows notes by [liquidslr](https://github.com/liquidslr/system-design-notes), which summarise *System Design Interview* by Alex Xu. They are read from your local copy and are not redistributed here. The practice questions and lessons in this repository are written separately.
