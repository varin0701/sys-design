import { describe, expect, it } from 'vitest';
import {
  SCORED_STAGES,
  emptyPracticeState,
  evaluateAnswer,
  matchesKeyword,
  neededToPass,
  stageResult,
  summarise,
  type PracticeSpec,
  type PracticeState,
  type ReferencePoint,
  type WrittenState,
} from './practiceEngine';
import { evaluateChecks } from './lesson';
import { simulate, type ComponentsConfig, type ComponentType, type Graph } from './sim';
import type { Problem } from './types';
import { validateQuestion } from './questionChecks';
import defaultComponents from '../config/components.json';

const config = defaultComponents as unknown as ComponentsConfig;

// Every file in problems/ is picked up, so a new question is tested as soon as it is added.
const problemFiles = import.meta.glob<Problem>('../problems/*.json', { eager: true, import: 'default' });
const problems = Object.values(problemFiles);
const byId = (id: string): Problem => {
  const found = problems.find((p) => p.id === id);
  if (!found) throw new Error(`No problem file with id "${id}"`);
  return found;
};
const specOf = (problem: Problem): PracticeSpec => {
  if (!problem.practice) throw new Error(`${problem.id} has no practice block`);
  return problem.practice;
};

const reference: ReferencePoint[] = [
  { text: 'Create a short link.', keywords: ['shorten', 'short link'] },
  { text: 'Redirect to the original.', keywords: ['redirect'] },
  { text: 'Fast.', keywords: ['latency', 'fast'] },
  { text: 'Custom aliases.', keywords: ['alias'], must: false },
];

const submitted = (answer: string, overrides: Record<number, boolean> = {}): WrittenState => ({
  answer,
  submitted: true,
  overrides,
});

describe('key word matching', () => {
  it('matches at the start of a word, in any case', () => {
    expect(matchesKeyword('Redirects must be FAST', 'redirect')).toBe(true);
    expect(matchesKeyword('high availability', 'availab')).toBe(true);
    expect(matchesKeyword('a low-latency path', 'latency')).toBe(true);
  });

  it('does not match in the middle of a word', () => {
    expect(matchesKeyword('it is already threaded', 'read')).toBe(false);
    expect(matchesKeyword('breakfast', 'fast')).toBe(false);
  });

  it('handles phrases, symbols and words that must appear together', () => {
    expect(matchesKeyword('use a token bucket here', 'token bucket')).toBe(true);
    expect(matchesKeyword('return 429 with Retry-After', 'retry-after')).toBe(true);
    expect(matchesKeyword('codes are 62^7 long', '62^')).toBe(true);
    expect(matchesKeyword('cache entries expire', 'cache+expire')).toBe(true);
    expect(matchesKeyword('cache entries', 'cache+expire')).toBe(false);
    expect(matchesKeyword('anything', '')).toBe(false);
  });
});

describe('checking a written answer', () => {
  it('needs 60% of the essentials, rounded up', () => {
    expect([1, 2, 3, 4, 5].map(neededToPass)).toEqual([1, 2, 2, 3, 3]);
  });

  it('passes an answer that covers enough essentials', () => {
    const e = evaluateAnswer('shorten a URL\nredirect to the original', reference);
    expect(e.coveredMust).toBe(2);
    expect(e.totalMust).toBe(3);
    expect(e.needed).toBe(2);
    expect(e.passed).toBe(true);
    expect(e.points.map((p) => p.covered)).toEqual([true, true, false, false]);
  });

  it('fails a thin or empty answer', () => {
    expect(evaluateAnswer('it should redirect', reference).passed).toBe(false);
    expect(evaluateAnswer('', reference).passed).toBe(false);
  });

  it('does not let nice-to-haves decide the result', () => {
    const e = evaluateAnswer('custom alias support', reference);
    expect(e.points[3].covered).toBe(true);
    expect(e.coveredMust).toBe(0);
    expect(e.passed).toBe(false);
  });

  it('lets the learner correct a tick in either direction', () => {
    const upgraded = evaluateAnswer('it should redirect', reference, { 2: true });
    expect(upgraded.passed).toBe(true);
    expect(upgraded.points[2]).toMatchObject({ covered: true, auto: false });

    const downgraded = evaluateAnswer('shorten and redirect', reference, { 0: false });
    expect(downgraded.passed).toBe(false);
    expect(downgraded.points[0]).toMatchObject({ covered: false, auto: true });
  });
});

describe('stage results', () => {
  const spec = specOf(byId('url-shortener'));
  const state = (patch: Partial<PracticeState>): PracticeState => ({ ...emptyPracticeState(), ...patch });

  it('starts with nothing done', () => {
    const summary = summarise(spec, emptyPracticeState());
    expect(summary.attempted).toBe(0);
    expect(summary.finished).toBe(false);
    expect(summary.total).toBe(SCORED_STAGES.length);
    expect(summary.results.every((r) => r.result.status === 'todo')).toBe(true);
  });

  it('requirements need both lists submitted', () => {
    const half = state({ functional: submitted('shorten urls and redirect them') });
    expect(stageResult(spec, half, 'requirements').status).toBe('todo');

    const both = state({
      functional: submitted('shorten urls and redirect them'),
      nonFunctional: submitted('low latency, highly available, scales to the read traffic'),
    });
    expect(stageResult(spec, both, 'requirements')).toMatchObject({ status: 'passed', missed: [] });

    const weak = state({ functional: submitted('shorten urls and redirect them'), nonFunctional: submitted('secure') });
    const result = stageResult(spec, weak, 'requirements');
    expect(result.status).toBe('needsWork');
    expect(result.missed).toHaveLength(3);
  });

  it('estimates count answers you got yourself, not ones you revealed', () => {
    const solved = state({ estimates: { 0: { solved: true }, 1: { solved: true }, 2: { revealed: true } } });
    expect(stageResult(spec, solved, 'estimates')).toMatchObject({ status: 'passed', detail: '2 of 3 estimates right' });
    const revealed = state({ estimates: { 0: { revealed: true }, 1: { revealed: true }, 2: { solved: true } } });
    expect(stageResult(spec, revealed, 'estimates').status).toBe('needsWork');
    expect(stageResult(spec, state({ estimates: { 0: { solved: true } } }), 'estimates').status).toBe('todo');
  });

  it('a canvas design passes only when every check passes', () => {
    expect(stageResult(spec, state({}), 'design').status).toBe('todo');
    const mixed = state({ designChecks: [{ label: 'A', passed: true }, { label: 'B', passed: false }] });
    expect(stageResult(spec, mixed, 'design')).toMatchObject({ status: 'needsWork', missed: ['B'] });
    const good = state({ designChecks: [{ label: 'A', passed: true }, { label: 'B', passed: true }] });
    expect(stageResult(spec, good, 'design').status).toBe('passed');
  });

  it('deep dive and failures need every question answered', () => {
    const one = state({ deepDive: { 0: submitted('a counter in base62, unique by construction') } });
    expect(stageResult(spec, one, 'deepDive').status).toBe('todo');
    const two = state({
      deepDive: {
        0: submitted('a counter in base62, unique by construction'),
        1: submitted('key is the short code, value the long url, in a key-value store, sharded by code'),
      },
    });
    expect(stageResult(spec, two, 'deepDive').status).toBe('passed');
  });
});

describe('the question bank', () => {
  it.each(Object.entries(problemFiles))('%s passes the quality rules', (path, problem) => {
    expect(validateQuestion(problem)).toEqual([]);
    expect(path.endsWith(`/${problem.id}.json`)).toBe(true);
  });

  it('has no two questions sharing an id or a chapter', () => {
    const ids = problems.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const chapters = problems.map((p) => p.notesChapter).filter((n) => n !== undefined);
    expect(new Set(chapters).size).toBe(chapters.length);
  });

  it('covers every design chapter of the notes, 4 to 28', () => {
    const covered = new Set(problems.map((p) => p.notesChapter));
    const missing = Array.from({ length: 25 }, (_, i) => i + 4).filter((chapter) => !covered.has(chapter));
    expect(missing).toEqual([]);
  });

  it('gives every level something to practise', () => {
    const levels = new Set(problems.map((p) => specOf(p).difficulty));
    expect([...levels].sort()).toEqual(['Advanced', 'Core', 'Foundation']);
  });
});

// The canvas questions are checked against the simulator with the real
// config: an empty or naive design must fail, and a sound one must pass.
describe('canvas design checks', () => {
  function build(apps: number, extras: { cache?: boolean; queue?: boolean; lb?: boolean }): Graph {
    const nodes: Graph['nodes'] = [];
    const edges: Graph['edges'] = [];
    const node = (id: string, type: ComponentType) => nodes.push({ id, type });
    const edge = (source: string, target: string) => edges.push({ source, target });
    node('client', 'client');
    node('db', 'database');
    if (extras.lb) {
      node('lb', 'loadBalancer');
      edge('client', 'lb');
    }
    if (extras.cache) node('cache', 'cache');
    if (extras.queue) {
      node('queue', 'queue');
      edge('queue', 'db');
    }
    for (let i = 1; i <= apps; i++) {
      node(`app${i}`, 'appServer');
      edge(extras.lb ? 'lb' : 'client', `app${i}`);
      edge(`app${i}`, 'db');
      if (extras.cache) edge(`app${i}`, 'cache');
      if (extras.queue) edge(`app${i}`, 'queue');
    }
    return { nodes, edges };
  }

  const passes = (problem: Problem, graph: Graph) => {
    const spec = specOf(problem);
    if (spec.design.mode !== 'canvas') throw new Error(`${problem.id} is not a canvas question`);
    const trafficRps = problem.scale.designTrafficRps;
    const result = simulate(graph, config, problem, { trafficRps, cacheHitRate: 0.9 });
    return evaluateChecks(spec.design.checks, { result, trafficRps, cacheHitRate: 0.9 }).every((c) => c.passed);
  };

  it('URL shortener: needs the load balancer, enough servers and the cache', () => {
    const problem = byId('url-shortener');
    expect(passes(problem, { nodes: [], edges: [] })).toBe(false);
    expect(passes(problem, build(1, {}))).toBe(false);
    expect(passes(problem, build(6, { lb: true }))).toBe(false);
    expect(passes(problem, build(5, { lb: true, cache: true }))).toBe(false);
    expect(passes(problem, build(6, { lb: true, cache: true }))).toBe(true);
  });

  it('news feed: also needs the queue', () => {
    const problem = byId('news-feed');
    expect(passes(problem, { nodes: [], edges: [] })).toBe(false);
    expect(passes(problem, build(4, { lb: true, cache: true }))).toBe(false);
    expect(passes(problem, build(3, { lb: true, cache: true, queue: true }))).toBe(false);
    expect(passes(problem, build(4, { lb: true, cache: true, queue: true }))).toBe(true);
  });
});
