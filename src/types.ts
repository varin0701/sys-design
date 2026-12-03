import type { ComponentType } from './sim';

/** Learn walks through a lesson, Sandbox is the free canvas, Library is the notes. */
export type Mode = 'learn' | 'sandbox' | 'library';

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

/** Shape of a file in problems/. Add a new JSON file there to add a problem. */
export interface Problem {
  id: string;
  title: string;
  summary: string;
  /** Chapter of the notes in notes-source/ that covers this problem, if any. */
  notesChapter?: number;
  requirements: {
    functional: string[];
    nonFunctional: string[];
    outOfScope: string[];
  };
  scale: {
    readWriteRatio: number;
    /** Average total requests per second the design must carry. */
    designTrafficRps: number;
    /** The facts an interviewer would state. Shown in the problem statement. */
    given?: string[];
    /** The worked estimates. Hidden behind a click so they don't spoil the lesson. */
    notes: string[];
    [key: string]: unknown;
  };
  api: Array<{ method: string; path: string; request: string; response: string; kind: string }>;
  expectedComponents: Array<{ type: ComponentType; required: boolean; why: string }>;
  failureDrills: FailureDrill[];
  rubric: RubricDimension[];
}
