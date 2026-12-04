import type { ComponentType } from './sim';
import type { PracticeSpec } from './practiceEngine';

/**
 * Learn walks through a lesson, Practice runs a question through every
 * interview stage, Sandbox is the free canvas, Library is the notes.
 */
export type Mode = 'learn' | 'practice' | 'sandbox' | 'library';

export interface FailureDrill {
  id: string;
  title: string;
  setup: {
    trafficRps?: number;
    cacheHitRate?: number;
    /** Kill the first live component of this type. */
    killType?: ComponentType;
  };
  question: string;
  whatToNotice: string;
}

export interface RubricDimension {
  id: string;
  name: string;
  strong: string;
  weak: string;
}

/**
 * Shape of a file in problems/. Add a new JSON file there to add a problem.
 * Only id, title, summary and scale are required; the "practice" block makes
 * the problem appear as a question in Practice.
 */
export interface Problem {
  id: string;
  title: string;
  summary: string;
  /** Chapter of the notes in notes-source/ that covers this problem, if any. */
  notesChapter?: number;
  requirements?: {
    functional: string[];
    nonFunctional: string[];
    outOfScope: string[];
  };
  scale: {
    readWriteRatio: number;
    /** Total requests per second the design must carry on the canvas. */
    designTrafficRps: number;
    /** The facts an interviewer would state. Shown in the problem statement. */
    given?: string[];
    /** The worked estimates. Hidden behind a click so they don't spoil the lesson. */
    notes?: string[];
    [key: string]: unknown;
  };
  api?: Array<{ method: string; path: string; request: string; response: string; kind: string }>;
  expectedComponents?: Array<{ type: ComponentType; required: boolean; why: string }>;
  failureDrills?: FailureDrill[];
  rubric?: RubricDimension[];
  practice?: PracticeSpec;
}
