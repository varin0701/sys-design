/**
 * Lesson engine for Learn mode. Pure functions only: the UI passes in the
 * latest simulation result and gets back what is done and what is not.
 *
 * A lesson is a JSON file in lessons/. Each step can have, in this order:
 *   concept    paragraphs explaining the idea
 *   predict    a question the learner answers BEFORE touching the canvas
 *   task       instructions plus checks evaluated against the live design
 *   reveal     what happened and why, shown once the checks pass
 *   questions  a short quiz
 *   levels     what a mid-level and a senior answer look like
 *   sayIt      how you might phrase it in an interview
 */

import type { ComponentType, NodeStatus, SimResult } from './sim';
import { formatPercent, formatRps } from './format';

// ---------------------------------------------------------------------------
// Lesson file shape
// ---------------------------------------------------------------------------

export interface ChoiceOption {
  text: string;
  correct?: boolean;
  /** Shown when this option is picked: why it is right or wrong. */
  feedback: string;
}

export interface Prediction {
  prompt: string;
  options: ChoiceOption[];
}

export interface ChoiceQuestion extends Prediction {
  kind: 'choice';
}

export interface NumberQuestion {
  kind: 'number';
  prompt: string;
  unit: string;
  /** Any answer from min to max counts as correct. */
  min: number;
  max: number;
  hint: string;
  working: string;
}

export type Question = ChoiceQuestion | NumberQuestion;

interface CheckBase {
  /** What the learner sees in the checklist. */
  label: string;
}

export type Check = CheckBase &
  (
    | { type: 'connected'; component: ComponentType; min?: number }
    | { type: 'traffic'; min?: number; max?: number }
    | { type: 'cacheHitRate'; min?: number; max?: number }
    | { type: 'errorRate'; min?: number; max?: number }
    /** Every live, connected component of this type is within the range. */
    | { type: 'utilization'; component: ComponentType; min?: number; max?: number }
    /** At least one component of this type has this status. */
    | { type: 'status'; component: ComponentType; is: NodeStatus }
    | { type: 'killed'; component: ComponentType; min?: number }
    | { type: 'noWarnings' }
  );

/** Applied once, the first time the learner opens the step. */
export interface StepSetup {
  trafficRps?: number;
  cacheHitRate?: number;
  reviveAll?: boolean;
}

export interface LessonStep {
  id: string;
  title: string;
  /** Which stage of the interview this step belongs to. */
  stage: string;
  concept: string[];
  setup?: StepSetup;
  predict?: Prediction;
  task?: { steps: string[]; checks: Check[] };
  reveal?: string[];
  questions?: Question[];
  levels?: { mid: string; senior: string };
  sayIt?: string;
  takeaway: string;
}

export interface Lesson {
  id: string;
  problemId: string;
  title: string;
  steps: LessonStep[];
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export type NumberVerdict = 'correct' | 'low' | 'high' | 'invalid';

export interface QuestionState {
  /** Choice questions: the option picked most recently. */
  choice?: number;
  /** Number questions: how the last attempt compared. */
  verdict?: NumberVerdict;
  solved?: boolean;
  /** The learner asked to see the working. */
  revealed?: boolean;
}

export interface StepProgress {
  setupApplied?: boolean;
  /** Index of the option locked in as the prediction. */
  prediction?: number;
  taskDone?: boolean;
  questions?: Record<number, QuestionState>;
}

export interface LessonProgress {
  stepIndex: number;
  steps: Record<string, StepProgress>;
}

export const EMPTY_PROGRESS: LessonProgress = { stepIndex: 0, steps: {} };

export function isStepComplete(step: LessonStep, progress: StepProgress | undefined): boolean {
  const p = progress ?? {};
  if (step.predict && p.prediction === undefined) return false;
  if (step.task && !p.taskDone) return false;
  return (step.questions ?? []).every((_, i) => {
    const q = p.questions?.[i];
    return Boolean(q?.solved || q?.revealed);
  });
}

/** The starting point a step still needs applied, or null if there is none or it was applied before. */
export function setupToApply(step: LessonStep, progress: StepProgress | undefined): StepSetup | null {
  return step.setup && !progress?.setupApplied ? step.setup : null;
}

/**
 * True at the moment a task should be marked done: its starting point has been
 * applied, the learner has predicted (so the outcome isn't given away early),
 * and every check passes. Once done, a task stays done.
 */
export function taskNowDone(
  step: LessonStep,
  progress: StepProgress | undefined,
  checks: CheckResult[],
): boolean {
  if (!step.task || progress?.taskDone) return false;
  if (setupToApply(step, progress)) return false;
  if (step.predict && progress?.prediction === undefined) return false;
  return checks.length > 0 && checks.every((check) => check.passed);
}

// ---------------------------------------------------------------------------
// Checking the design against a task
// ---------------------------------------------------------------------------

export interface CheckContext {
  result: SimResult;
  trafficRps: number;
  cacheHitRate: number;
}

export interface CheckResult {
  label: string;
  passed: boolean;
  /** The current value, for showing next to a check that hasn't passed yet. */
  current: string;
}

const TOLERANCE = 1e-9;

function within(value: number, min?: number, max?: number): boolean {
  return (
    (min === undefined || value >= min - TOLERANCE) && (max === undefined || value <= max + TOLERANCE)
  );
}

const STATUS_WORDS: Record<NodeStatus, string> = {
  ok: 'healthy',
  warn: 'strained',
  critical: 'overloaded',
  killed: 'down',
  idle: 'not connected',
};
const SEVERITY: NodeStatus[] = ['idle', 'ok', 'warn', 'killed', 'critical'];

export function evaluateCheck(check: Check, ctx: CheckContext): CheckResult {
  const { result } = ctx;
  const ofType = (type: ComponentType) => Object.values(result.nodes).filter((n) => n.type === type);
  const done = (passed: boolean, current: string): CheckResult => ({ label: check.label, passed, current });

  switch (check.type) {
    case 'connected': {
      const count = ofType(check.component).filter((n) => n.reachable).length;
      return done(count >= (check.min ?? 1), count === 0 ? 'none connected yet' : `${count} connected`);
    }
    case 'traffic':
      return done(within(ctx.trafficRps, check.min, check.max), `now ${formatRps(ctx.trafficRps)}`);
    case 'cacheHitRate':
      return done(within(ctx.cacheHitRate, check.min, check.max), `now ${formatPercent(ctx.cacheHitRate)}`);
    case 'errorRate': {
      // With no traffic the error rate is trivially zero, which proves nothing.
      if (result.totals.trafficRps <= 0) return done(false, 'no traffic yet');
      const rate = result.totals.errorRate;
      return done(within(rate, check.min, check.max), `now ${formatPercent(rate)}`);
    }
    case 'utilization': {
      const live = ofType(check.component).filter((n) => n.reachable && !n.killed);
      if (live.length === 0) return done(false, 'none connected yet');
      const values = live.map((n) => n.utilization);
      const worst = check.max !== undefined ? Math.max(...values) : Math.min(...values);
      const prefix = live.length > 1 ? (check.max !== undefined ? 'highest is ' : 'lowest is ') : 'now ';
      return done(
        values.every((v) => within(v, check.min, check.max)),
        `${prefix}${formatPercent(worst)}`,
      );
    }
    case 'status': {
      const nodes = ofType(check.component);
      if (nodes.length === 0) return done(false, 'none on the canvas');
      const worst = nodes.reduce<NodeStatus>(
        (a, n) => (SEVERITY.indexOf(n.status) > SEVERITY.indexOf(a) ? n.status : a),
        'idle',
      );
      return done(
        nodes.some((n) => n.status === check.is),
        `now ${STATUS_WORDS[worst]}`,
      );
    }
    case 'killed': {
      const count = ofType(check.component).filter((n) => n.killed).length;
      return done(count >= (check.min ?? 1), count === 0 ? 'none killed yet' : `${count} down`);
    }
    case 'noWarnings':
      return done(result.warnings.length === 0, `${result.warnings.length} showing`);
  }
}

export function evaluateChecks(checks: Check[], ctx: CheckContext): CheckResult[] {
  return checks.map((check) => evaluateCheck(check, ctx));
}

// ---------------------------------------------------------------------------
// Checking a typed number
// ---------------------------------------------------------------------------

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

/** Reads "39", "3,900", "3.9k", "~4 thousand" or "3 TB". Returns null if there is no number. */
export function parseAnswer(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/,/g, '');
  const match = /^[~≈]?\s*(\d+(?:\.\d+)?|\.\d+)\s*(.*)$/.exec(text);
  if (!match) return null;
  const suffix = /^(thousand|million|billion|bn|k|m|b)\b/.exec(match[2]);
  return Number(match[1]) * (suffix ? MULTIPLIERS[suffix[1]] : 1);
}

/** "million objects" → 1,000,000; a unit with no such word → 1. */
function unitMagnitude(unit: string): number {
  const match = /^(thousand|million|billion)\b/i.exec(unit.trim());
  return match ? MULTIPLIERS[match[1].toLowerCase()] : 1;
}

export function checkNumber(question: NumberQuestion, raw: string): NumberVerdict {
  const typed = parseAnswer(raw);
  if (typed === null) return 'invalid';
  // When the unit already says "million", accept "680", "680 million" and "680,000,000" alike:
  // an answer far above the range was written out in full, so scale it to the unit.
  const magnitude = unitMagnitude(question.unit);
  const value = magnitude > 1 && typed > question.max * 100 ? typed / magnitude : typed;
  if (value < question.min - TOLERANCE) return 'low';
  if (value > question.max + TOLERANCE) return 'high';
  return 'correct';
}
