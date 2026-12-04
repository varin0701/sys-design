/**
 * Practice mode engine. Pure functions only.
 *
 * A practice session walks one question through the stages of a real
 * interview. At each stage the learner writes their own answer first, and
 * only then sees a reference to compare against.
 *
 * CHECKING ANSWERS. Today `evaluateAnswer` is a rough local check: each
 * reference point lists key words, and a point counts as covered when the
 * answer contains one of them. It will misjudge sometimes, so the learner can
 * correct any tick by hand. When an AI evaluator is added, it replaces this
 * one function: send the answer and the reference points, return the same
 * `Evaluation` shape, and nothing else in the app has to change.
 */

import type { Check, NumberQuestion, QuestionState } from './lesson';

// ---------------------------------------------------------------------------
// Question file shape (the "practice" block of a file in problems/)
// ---------------------------------------------------------------------------

export interface ReferencePoint {
  text: string;
  /**
   * Any one of these appearing in the answer counts as covering the point.
   * Join words with "+" when all of them must appear, e.g. "cache+expire".
   */
  keywords: string[];
  /** Essential points decide pass or fail. Defaults to true. */
  must?: boolean;
  why?: string;
}

export interface PracticePrompt {
  prompt: string;
  points: ReferencePoint[];
}

export type PracticeDesign =
  /** Built on the canvas and checked against the simulation. */
  | { mode: 'canvas'; checks: Check[]; reference: ReferencePoint[] }
  /** For systems the simulator can't model: described in words. */
  | { mode: 'written'; reference: ReferencePoint[] };

export interface PracticeSpec {
  /** The one line an interviewer would open with. */
  prompt: string;
  difficulty: 'Foundation' | 'Core' | 'Advanced';
  topics: string[];
  /** Questions you can put to the interviewer, with the answers you'd get. */
  clarify: Array<{ ask: string; answer: string }>;
  functional: ReferencePoint[];
  nonFunctional: ReferencePoint[];
  estimates: NumberQuestion[];
  api: ReferencePoint[];
  design: PracticeDesign;
  deepDive: PracticePrompt[];
  failures: PracticePrompt[];
}

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

export const STAGES = [
  { id: 'requirements', name: 'Requirements' },
  { id: 'estimates', name: 'Estimates' },
  { id: 'api', name: 'API' },
  { id: 'design', name: 'High-level design' },
  { id: 'deepDive', name: 'Deep dive' },
  { id: 'failures', name: 'Failures' },
  { id: 'review', name: 'Review' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
/** The stages that are scored. Review only summarises them. */
export const SCORED_STAGES: StageId[] = ['requirements', 'estimates', 'api', 'design', 'deepDive', 'failures'];

// ---------------------------------------------------------------------------
// Session state
// ---------------------------------------------------------------------------

export interface WrittenState {
  answer: string;
  submitted: boolean;
  /** Ticks the learner corrected by hand, by reference point index. */
  overrides: Record<number, boolean>;
}

export interface PracticeState {
  stage: number;
  /** Clarifying questions already asked, by index. */
  asked: number[];
  functional: WrittenState;
  nonFunctional: WrittenState;
  estimates: Record<number, QuestionState>;
  api: WrittenState;
  /** Written designs only. */
  design: WrittenState;
  /** Canvas designs only: the checklist as it stood when last checked. */
  designChecks: Array<{ label: string; passed: boolean }> | null;
  deepDive: Record<number, WrittenState>;
  failures: Record<number, WrittenState>;
}

export const EMPTY_WRITTEN: WrittenState = { answer: '', submitted: false, overrides: {} };

export function emptyPracticeState(): PracticeState {
  return {
    stage: 0,
    asked: [],
    functional: EMPTY_WRITTEN,
    nonFunctional: EMPTY_WRITTEN,
    estimates: {},
    api: EMPTY_WRITTEN,
    design: EMPTY_WRITTEN,
    designChecks: null,
    deepDive: {},
    failures: {},
  };
}

// ---------------------------------------------------------------------------
// Checking a written answer
// ---------------------------------------------------------------------------

/** The share of essential points an answer needs to be passable. */
export const PASS_MARK = 0.6;

export interface PointResult {
  text: string;
  why?: string;
  must: boolean;
  covered: boolean;
  /** What the automatic check decided, before any correction by the learner. */
  auto: boolean;
}

export interface Evaluation {
  points: PointResult[];
  coveredMust: number;
  totalMust: number;
  /** How many essential points are needed to pass. */
  needed: number;
  passed: boolean;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the word (or every "+"-joined word) starts a word somewhere in the answer. */
export function matchesKeyword(answer: string, keyword: string): boolean {
  const text = answer.toLowerCase();
  const parts = keyword
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((part) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(part)}`).test(text));
}

export function neededToPass(totalMust: number): number {
  return Math.ceil(totalMust * PASS_MARK - 1e-9);
}

export function evaluateAnswer(
  answer: string,
  reference: ReferencePoint[],
  overrides: Record<number, boolean> = {},
): Evaluation {
  const points: PointResult[] = reference.map((point, i) => {
    const auto = point.keywords.some((keyword) => matchesKeyword(answer, keyword));
    return {
      text: point.text,
      why: point.why,
      must: point.must !== false,
      auto,
      covered: overrides[i] ?? auto,
    };
  });
  const essentials = points.filter((p) => p.must);
  const totalMust = essentials.length;
  const coveredMust = essentials.filter((p) => p.covered).length;
  const needed = neededToPass(totalMust);
  return { points, coveredMust, totalMust, needed, passed: totalMust > 0 && coveredMust >= needed };
}

// ---------------------------------------------------------------------------
// Stage results
// ---------------------------------------------------------------------------

export type StageStatus = 'todo' | 'passed' | 'needsWork';

export interface StageResult {
  status: StageStatus;
  /** One line for the review, e.g. "3 of 4 essentials". */
  detail: string;
  /** Essential points that were missed, for the "go back over" list. */
  missed: string[];
}

const TODO: StageResult = { status: 'todo', detail: 'Not done yet', missed: [] };

function written(state: WrittenState | undefined, reference: ReferencePoint[]): Evaluation | null {
  return state?.submitted ? evaluateAnswer(state.answer, reference, state.overrides) : null;
}

function missedIn(evaluation: Evaluation): string[] {
  return evaluation.points.filter((p) => p.must && !p.covered).map((p) => p.text);
}

function fromEvaluations(evaluations: Array<Evaluation | null>, unit: string): StageResult {
  if (evaluations.length === 0 || evaluations.some((e) => e === null)) return TODO;
  const done = evaluations as Evaluation[];
  const covered = done.reduce((sum, e) => sum + e.coveredMust, 0);
  const total = done.reduce((sum, e) => sum + e.totalMust, 0);
  return {
    status: done.every((e) => e.passed) ? 'passed' : 'needsWork',
    detail: `${covered} of ${total} ${unit}`,
    missed: done.flatMap(missedIn),
  };
}

function fromPrompts(prompts: PracticePrompt[], states: Record<number, WrittenState>): StageResult {
  const evaluations = prompts.map((p, i) => written(states[i], p.points));
  if (evaluations.length === 0 || evaluations.some((e) => e === null)) return TODO;
  const done = evaluations as Evaluation[];
  const passed = done.filter((e) => e.passed).length;
  return {
    status: passed >= neededToPass(done.length) ? 'passed' : 'needsWork',
    detail: `${passed} of ${done.length} questions answered well`,
    missed: done.flatMap(missedIn),
  };
}

export function stageResult(spec: PracticeSpec, state: PracticeState, stage: StageId): StageResult {
  switch (stage) {
    case 'requirements':
      return fromEvaluations(
        [written(state.functional, spec.functional), written(state.nonFunctional, spec.nonFunctional)],
        'essential requirements',
      );
    case 'estimates': {
      const answers = spec.estimates.map((_, i) => state.estimates[i]);
      if (answers.length === 0 || answers.some((a) => !a?.solved && !a?.revealed)) return TODO;
      const solved = answers.filter((a) => a?.solved).length;
      return {
        status: solved >= neededToPass(answers.length) ? 'passed' : 'needsWork',
        detail: `${solved} of ${answers.length} estimates right`,
        missed: spec.estimates.filter((_, i) => !answers[i]?.solved).map((q) => q.working),
      };
    }
    case 'api':
      return fromEvaluations([written(state.api, spec.api)], 'essential endpoints');
    case 'design': {
      if (spec.design.mode === 'written') {
        return fromEvaluations([written(state.design, spec.design.reference)], 'essential parts');
      }
      const checks = state.designChecks;
      if (!checks) return TODO;
      const passed = checks.filter((c) => c.passed).length;
      return {
        status: checks.length > 0 && passed === checks.length ? 'passed' : 'needsWork',
        detail: `${passed} of ${checks.length} design checks`,
        missed: checks.filter((c) => !c.passed).map((c) => c.label),
      };
    }
    case 'deepDive':
      return fromPrompts(spec.deepDive, state.deepDive);
    case 'failures':
      return fromPrompts(spec.failures, state.failures);
    case 'review':
      return { status: 'todo', detail: '', missed: [] };
  }
}

export interface PracticeSummary {
  results: Array<{ id: StageId; name: string; result: StageResult }>;
  passed: number;
  attempted: number;
  total: number;
  /** Every scored stage has been attempted. */
  finished: boolean;
}

export function summarise(spec: PracticeSpec, state: PracticeState): PracticeSummary {
  const results = STAGES.filter((s) => SCORED_STAGES.includes(s.id)).map((s) => ({
    id: s.id,
    name: s.name,
    result: stageResult(spec, state, s.id),
  }));
  const attempted = results.filter((r) => r.result.status !== 'todo').length;
  return {
    results,
    passed: results.filter((r) => r.result.status === 'passed').length,
    attempted,
    total: results.length,
    finished: attempted === results.length,
  };
}
