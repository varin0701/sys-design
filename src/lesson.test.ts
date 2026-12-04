import { describe, expect, it } from 'vitest';
import {
  checkNumber,
  evaluateChecks,
  isStepComplete,
  parseAnswer,
  setupToApply,
  taskNowDone,
  type Check,
  type Lesson,
  type LessonStep,
  type NumberQuestion,
} from './lesson';
import { simulate, type ComponentsConfig, type ComponentType, type Graph, type SimParams } from './sim';
import defaultComponents from '../config/components.json';
import urlShortener from '../problems/url-shortener.json';
import lessonJson from '../lessons/url-shortener.json';

const config = defaultComponents as unknown as ComponentsConfig;
const lesson = lessonJson as unknown as Lesson;

interface Design {
  apps: number;
  lb?: boolean;
  cdn?: boolean;
  cache?: boolean;
  replicas?: number;
}

function build(design: Design): Graph {
  const nodes: Graph['nodes'] = [];
  const edges: Graph['edges'] = [];
  const node = (id: string, type: ComponentType) => nodes.push({ id, type });
  const edge = (source: string, target: string) => edges.push({ source, target });

  node('client', 'client');
  let entry = 'client';
  if (design.cdn) {
    node('cdn', 'cdn');
    edge(entry, 'cdn');
    entry = 'cdn';
  }
  if (design.lb) {
    node('lb', 'loadBalancer');
    edge(entry, 'lb');
    entry = 'lb';
  }
  node('db', 'database');
  if (design.cache) node('cache', 'cache');
  for (let i = 1; i <= design.apps; i++) {
    node(`app${i}`, 'appServer');
    edge(entry, `app${i}`);
    edge(`app${i}`, 'db');
    if (design.cache) edge(`app${i}`, 'cache');
  }
  for (let i = 1; i <= (design.replicas ?? 0); i++) {
    node(`replica${i}`, 'readReplica');
    edge('db', `replica${i}`);
  }
  return { nodes, edges };
}

function run(design: Design, params: Partial<SimParams> = {}) {
  const full: SimParams = { trafficRps: 3900, cacheHitRate: 0.9, ...params };
  const result = simulate(build(design), config, urlShortener, full);
  return { result, trafficRps: full.trafficRps, cacheHitRate: full.cacheHitRate };
}

const step = (id: string): LessonStep => {
  const found = lesson.steps.find((s) => s.id === id);
  if (!found) throw new Error(`No lesson step called ${id}`);
  return found;
};

const passes = (id: string, design: Design, params: Partial<SimParams> = {}) =>
  evaluateChecks(step(id).task!.checks, run(design, params)).every((c) => c.passed);

describe('checks', () => {
  const naive = run({ apps: 1 });
  const check = (c: Check, ctx = naive) => evaluateChecks([c], ctx)[0];

  it('counts connected components', () => {
    expect(check({ type: 'connected', component: 'appServer', label: '' }).passed).toBe(true);
    expect(check({ type: 'connected', component: 'appServer', min: 2, label: '' }).passed).toBe(false);
    expect(check({ type: 'connected', component: 'cache', label: '' })).toEqual({
      label: '',
      passed: false,
      current: 'none connected yet',
    });
  });

  it('ignores components that are on the canvas but not wired in', () => {
    const graph = build({ apps: 1 });
    graph.nodes.push({ id: 'stray', type: 'cache' });
    const result = simulate(graph, config, urlShortener, { trafficRps: 3900, cacheHitRate: 0.9 });
    const ctx = { result, trafficRps: 3900, cacheHitRate: 0.9 };
    expect(check({ type: 'connected', component: 'cache', label: '' }, ctx).passed).toBe(false);
  });

  it('checks traffic and hit rate against a range, showing the current value', () => {
    expect(check({ type: 'traffic', min: 3900, label: '' }).passed).toBe(true);
    const low = check({ type: 'traffic', min: 3900, label: 'Traffic' }, run({ apps: 1 }, { trafficRps: 500 }));
    expect(low).toEqual({ label: 'Traffic', passed: false, current: 'now 500 req/s' });
    expect(check({ type: 'cacheHitRate', max: 0.3, label: '' }).passed).toBe(false);
    expect(check({ type: 'cacheHitRate', max: 0.3, label: '' }, run({ apps: 1 }, { cacheHitRate: 0.2 })).passed).toBe(true);
  });

  it('checks utilization across every live component of a type', () => {
    expect(check({ type: 'utilization', component: 'appServer', max: 0.7, label: '' }).passed).toBe(false);
    const six = run({ apps: 6, lb: true });
    expect(check({ type: 'utilization', component: 'appServer', max: 0.7, label: '' }, six).passed).toBe(true);
    // A killed server is not counted against the survivors.
    const oneDown = run({ apps: 6, lb: true }, { killedNodeIds: ['app1'] });
    expect(check({ type: 'utilization', component: 'appServer', max: 0.9, label: '' }, oneDown).passed).toBe(true);
    expect(check({ type: 'utilization', component: 'cache', max: 0.9, label: '' }).passed).toBe(false);
  });

  it('checks status, kills and error rate', () => {
    expect(check({ type: 'status', component: 'appServer', is: 'critical', label: '' }).passed).toBe(true);
    expect(check({ type: 'status', component: 'database', is: 'critical', label: '' }).passed).toBe(false);
    expect(check({ type: 'killed', component: 'appServer', label: '' }).passed).toBe(false);
    expect(check({ type: 'errorRate', max: 0.001, label: '' }).passed).toBe(false);
    expect(check({ type: 'errorRate', min: 0.5, label: '' }).passed).toBe(true);
    expect(check({ type: 'noWarnings', label: '' }).passed).toBe(true);
  });

  it('does not treat an empty canvas as "no errors"', () => {
    const result = simulate({ nodes: [], edges: [] }, config, urlShortener, { trafficRps: 3900, cacheHitRate: 0.9 });
    const empty = { result, trafficRps: 3900, cacheHitRate: 0.9 };
    expect(check({ type: 'errorRate', max: 0.001, label: '' }, empty).passed).toBe(false);
  });
});

describe('number answers', () => {
  const question: NumberQuestion = { kind: 'number', prompt: '', unit: '', min: 3000, max: 5000, hint: '', working: '' };

  it('reads the ways people type numbers', () => {
    expect(parseAnswer('3900')).toBe(3900);
    expect(parseAnswer('3,900')).toBe(3900);
    expect(parseAnswer(' ~3.9k ')).toBe(3900);
    expect(parseAnswer('4 thousand reads')).toBe(4000);
    expect(parseAnswer('6 billion')).toBe(6e9);
    expect(parseAnswer('3 TB')).toBe(3);
    expect(parseAnswer('500 bytes')).toBe(500);
    expect(parseAnswer('about four')).toBeNull();
    expect(parseAnswer('')).toBeNull();
  });

  it('says whether an answer is in range, low or high', () => {
    expect(checkNumber(question, '3.9k')).toBe('correct');
    expect(checkNumber(question, '5000')).toBe('correct');
    expect(checkNumber(question, '39')).toBe('low');
    expect(checkNumber(question, '39,000')).toBe('high');
    expect(checkNumber(question, 'lots')).toBe('invalid');
  });

  it('accepts a count written out in full when the unit already says "million"', () => {
    const millions: NumberQuestion = { ...question, unit: 'million objects', min: 580, max: 780 };
    expect(checkNumber(millions, '680')).toBe('correct');
    expect(checkNumber(millions, '680 million')).toBe('correct');
    expect(checkNumber(millions, '680,000,000')).toBe('correct');
    expect(checkNumber(millions, '0.68 billion')).toBe('correct');
    expect(checkNumber(millions, '68')).toBe('low');
    expect(checkNumber(millions, '6,800,000,000')).toBe('high');

    const small: NumberQuestion = { ...question, unit: 'million updates/s', min: 2.9, max: 4 };
    expect(checkNumber(small, '3.5')).toBe('correct');
    expect(checkNumber(small, '3.5m')).toBe('correct');
    expect(checkNumber(small, '3,500,000')).toBe('correct');
    expect(checkNumber(small, '35')).toBe('high');
  });
});

describe('step completion', () => {
  it('needs the prediction, the task and every question', () => {
    const s = step('scale-app-tier');
    expect(isStepComplete(s, undefined)).toBe(false);
    expect(isStepComplete(s, { prediction: 1 })).toBe(false);
    expect(isStepComplete(s, { prediction: 1, taskDone: true })).toBe(false);
    expect(isStepComplete(s, { prediction: 1, taskDone: true, questions: { 0: { solved: true } } })).toBe(true);
    expect(isStepComplete(s, { prediction: 0, taskDone: true, questions: { 0: { revealed: true } } })).toBe(true);
  });
});

describe('when a task counts as done', () => {
  const s = step('naive-design');
  const failing = evaluateChecks(s.task!.checks, run({ apps: 1 }, { trafficRps: 500 }));
  const passing = evaluateChecks(s.task!.checks, run({ apps: 1 }));

  it('applies a step\'s starting point once', () => {
    expect(setupToApply(s, undefined)).toEqual({ trafficRps: 500 });
    expect(setupToApply(s, { setupApplied: true })).toBeNull();
    expect(setupToApply(step('add-cache'), undefined)).toBeNull();
  });

  it('waits for the starting point, the prediction and every check', () => {
    // Checks already pass, but the step hasn't been set up or predicted yet.
    expect(taskNowDone(s, undefined, passing)).toBe(false);
    expect(taskNowDone(s, { setupApplied: true }, passing)).toBe(false);
    expect(taskNowDone(s, { setupApplied: true, prediction: 0 }, failing)).toBe(false);
    expect(taskNowDone(s, { setupApplied: true, prediction: 0 }, passing)).toBe(true);
  });

  it('does not fire again once done, or for steps without a task', () => {
    expect(taskNowDone(s, { setupApplied: true, prediction: 0, taskDone: true }, passing)).toBe(false);
    expect(taskNowDone(step('requirements'), {}, [])).toBe(false);
  });
});

describe('the URL shortener lesson file', () => {
  it('belongs to the URL shortener problem and has unique step ids', () => {
    expect(lesson.problemId).toBe(urlShortener.id);
    const ids = lesson.steps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(lesson.steps.map((s) => [s.id, s] as [string, LessonStep]))('step "%s" is well formed', (_id, s) => {
    expect(s.title.length).toBeGreaterThan(0);
    expect(s.concept.length).toBeGreaterThan(0);
    expect(s.takeaway.length).toBeGreaterThan(0);
    // Every step asks the learner to do something.
    expect(Boolean(s.predict || s.task || s.questions?.length)).toBe(true);

    const choices = [...(s.predict ? [s.predict] : []), ...(s.questions ?? []).filter((q) => q.kind === 'choice')];
    for (const choice of choices) {
      expect(choice.options.filter((o) => o.correct).length).toBe(1);
      for (const option of choice.options) expect(option.feedback.length).toBeGreaterThan(0);
    }
    for (const q of s.questions ?? []) {
      if (q.kind === 'number') expect(q.min).toBeLessThanOrEqual(q.max);
    }
    if (s.task) {
      expect(s.task.checks.length).toBeGreaterThan(0);
      // An unknown check type would throw or return undefined here.
      for (const r of evaluateChecks(s.task.checks, run({ apps: 1 }))) expect(typeof r.passed).toBe('boolean');
    }
  });
});

// Walks the canvas steps in order with the real config. At each step the task
// must NOT already be satisfied when the learner arrives, and must be satisfied
// once they do what the step asks. If you retune config/components.json and
// this fails, the lesson's instructions or numbers need another look.
describe('the lesson works with the default config', () => {
  const full: Design = { apps: 6, lb: true, cache: true, replicas: 2 };

  it('naive design: breaks only once traffic is raised', () => {
    expect(passes('naive-design', { apps: 1 }, { trafficRps: 500 })).toBe(false);
    expect(passes('naive-design', { apps: 1 })).toBe(true);
  });

  it('scaling the app tier: needs the load balancer and enough servers', () => {
    expect(passes('scale-app-tier', { apps: 1 })).toBe(false);
    expect(passes('scale-app-tier', { apps: 5, lb: true })).toBe(false);
    expect(passes('scale-app-tier', { apps: 6, lb: true })).toBe(true);
  });

  it('cache: needs the cache', () => {
    expect(passes('add-cache', { apps: 6, lb: true })).toBe(false);
    expect(passes('add-cache', { apps: 6, lb: true, cache: true })).toBe(true);
  });

  it('cold cache: needs the hit rate lowered', () => {
    expect(passes('hit-rate', { apps: 6, lb: true, cache: true })).toBe(false);
    expect(passes('hit-rate', { apps: 6, lb: true, cache: true }, { cacheHitRate: 0.2 })).toBe(true);
  });

  it('read replicas: needs two', () => {
    expect(passes('read-replicas', { apps: 6, lb: true, cache: true })).toBe(false);
    expect(passes('read-replicas', { apps: 6, lb: true, cache: true, replicas: 1 })).toBe(false);
    expect(passes('read-replicas', full)).toBe(true);
  });

  it('cache drill: survives only with the replicas', () => {
    expect(passes('drill-cache', full)).toBe(false);
    expect(passes('drill-cache', full, { killedNodeIds: ['cache'] })).toBe(true);
    expect(passes('drill-cache', { apps: 6, lb: true, cache: true }, { killedNodeIds: ['cache'] })).toBe(false);
  });

  it('app server drill: survives losing one', () => {
    expect(passes('drill-app-server', full)).toBe(false);
    expect(passes('drill-app-server', full, { killedNodeIds: ['app3'] })).toBe(true);
    expect(passes('drill-app-server', full, { killedNodeIds: ['app1', 'app2', 'app3'] })).toBe(false);
  });

  it('database drill: only writes fail', () => {
    expect(passes('drill-database', full)).toBe(false);
    expect(passes('drill-database', full, { killedNodeIds: ['db'] })).toBe(true);
  });

  it('CDN: needs the CDN in front', () => {
    expect(passes('cdn', full)).toBe(false);
    expect(passes('cdn', { ...full, cdn: true })).toBe(true);
  });

  it('the numbers quoted in the lesson text match the simulation', () => {
    const naive = run({ apps: 1 }).result;
    expect(naive.nodes.app1.utilization).toBeCloseTo(3.9, 2);
    expect(naive.totals.errorRate).toBeCloseTo(0.744, 2);
    expect(naive.nodes.db.utilization).toBeCloseTo(0.5, 2);

    const scaled = run({ apps: 6, lb: true }).result;
    expect(scaled.nodes.app1.utilization).toBeCloseTo(0.65, 2);
    expect(scaled.nodes.db.utilization).toBeCloseTo(1.95, 2);
    expect(scaled.totals.errorRate).toBeCloseTo(0.487, 2);

    const cached = run({ apps: 6, lb: true, cache: true }).result;
    expect(Math.round(cached.nodes.cache.cacheHitsRps!)).toBe(3475);
    expect(Math.round(cached.nodes.cache.cacheMissesRps!)).toBe(386);
    expect(cached.nodes.db.utilization).toBeCloseTo(0.212, 2);
    expect(cached.totals.p50LatencyMs!).toBeLessThan(cached.totals.p99LatencyMs!);

    const cold = run({ apps: 6, lb: true, cache: true }, { cacheHitRate: 0.2 }).result;
    expect(cold.nodes.db.utilization).toBeCloseTo(1.564, 2);
    expect(cold.totals.errorRate).toBeCloseTo(0.289, 2);

    const oneReplica = run({ apps: 6, lb: true, cache: true, replicas: 1 }, { killedNodeIds: ['cache'] }).result;
    expect(oneReplica.nodes.db.utilization).toBeCloseTo(0.985, 2);

    const cacheDown = run(full, { killedNodeIds: ['cache'] }).result;
    expect(cacheDown.nodes.db.utilization).toBeCloseTo(0.663, 2);
    expect(cacheDown.nodes.replica1.utilization).toBeCloseTo(0.644, 2);
    expect(cacheDown.totals.p50LatencyMs!).toBeGreaterThan(run(full).result.totals.p50LatencyMs!);

    const appDown = run(full, { killedNodeIds: ['app1'] }).result;
    expect(appDown.nodes.app2.utilization).toBeCloseTo(0.78, 2);

    const dbDown = run(full, { killedNodeIds: ['db'] }).result;
    expect(dbDown.totals.errorRate).toBeCloseTo(0.0099, 3);

    const withCdn = run({ ...full, cdn: true }).result;
    expect(Math.round(withCdn.nodes.lb.incomingRps)).toBe(1969);
  });
});
