import { describe, expect, it } from 'vitest';
import {
  simulate,
  type ComponentsConfig,
  type ComponentType,
  type Graph,
  type ProblemScale,
  type SimParams,
} from './sim';
import defaultComponents from '../config/components.json';
import urlShortener from '../problems/url-shortener.json';

// A fixed config with round numbers, so these tests keep passing when
// config/components.json is retuned.
const config: ComponentsConfig = {
  simulation: {
    maxLatencyMs: 2000,
    warnUtilization: 0.7,
    criticalUtilization: 0.9,
    queueDrainTargetUtilization: 0.8,
  },
  components: {
    client: { label: 'Client', capacityRps: null, baseLatencyMs: 0, monthlyCostUsd: 0 },
    cdn: { label: 'CDN', capacityRps: 100000, baseLatencyMs: 5, monthlyCostUsd: 50, readOffloadRatio: 0.5 },
    loadBalancer: { label: 'Load Balancer', capacityRps: 100000, baseLatencyMs: 1, monthlyCostUsd: 20 },
    appServer: { label: 'App Server', capacityRps: 1000, baseLatencyMs: 10, monthlyCostUsd: 100 },
    cache: { label: 'Cache', capacityRps: 50000, baseLatencyMs: 1, monthlyCostUsd: 50 },
    queue: { label: 'Queue', capacityRps: 10000, baseLatencyMs: 2, monthlyCostUsd: 40 },
    database: { label: 'Database', capacityRps: 2000, baseLatencyMs: 10, monthlyCostUsd: 300 },
    readReplica: { label: 'Read Replica', capacityRps: 2000, baseLatencyMs: 10, monthlyCostUsd: 200 },
  },
};

/** 9 reads per write: 4,000 req/s = 3,600 reads + 400 writes. */
const problem: ProblemScale = { scale: { readWriteRatio: 9 } };

interface BuildOptions {
  apps?: number;
  lb?: boolean;
  cdn?: boolean;
  /** 'aside': app → cache and app → db. 'through': app → cache → db only. */
  cache?: 'aside' | 'through';
  queue?: boolean;
  replicas?: number;
}

function build(options: BuildOptions = {}): Graph {
  const nodes: Graph['nodes'] = [];
  const edges: Graph['edges'] = [];
  const node = (id: string, type: ComponentType) => nodes.push({ id, type });
  const edge = (source: string, target: string) => edges.push({ source, target });

  node('client', 'client');
  let entry = 'client';
  if (options.cdn) {
    node('cdn', 'cdn');
    edge(entry, 'cdn');
    entry = 'cdn';
  }
  if (options.lb) {
    node('lb', 'loadBalancer');
    edge(entry, 'lb');
    entry = 'lb';
  }
  node('db', 'database');
  if (options.cache) node('cache', 'cache');
  if (options.queue) node('queue', 'queue');

  for (let i = 1; i <= (options.apps ?? 1); i++) {
    const app = `app${i}`;
    node(app, 'appServer');
    edge(entry, app);
    if (options.cache) edge(app, 'cache');
    if (options.cache !== 'through') edge(app, 'db');
    if (options.queue) edge(app, 'queue');
  }
  if (options.cache === 'through') edge('cache', 'db');
  if (options.queue) edge('queue', 'db');
  for (let i = 1; i <= (options.replicas ?? 0); i++) {
    node(`replica${i}`, 'readReplica');
    edge('db', `replica${i}`);
  }
  return { nodes, edges };
}

function run(graph: Graph, params: Partial<SimParams> = {}, p: ProblemScale = problem) {
  return simulate(graph, config, p, { trafficRps: 4000, cacheHitRate: 0.9, ...params });
}

describe('the six core scenarios', () => {
  it('overloads the database when there is no cache', () => {
    const r = run(build({ apps: 5, lb: true }));
    const db = r.nodes.db;

    expect(db.incomingRps).toBeCloseTo(4000);
    expect(db.readsRps).toBeCloseTo(3600);
    expect(db.writesRps).toBeCloseTo(400);
    expect(db.utilization).toBeCloseTo(2);
    expect(db.errorRps).toBeCloseTo(2000);
    expect(db.status).toBe('critical');
    expect(db.latencyMs).toBe(2000);
    expect(r.totals.errorRate).toBeCloseTo(0.5);
    expect(db.explanation.lines.join('\n')).toContain('Utilization = 4,000 ÷ 2,000 = 200%');
    expect(db.explanation.why).toContain('Red');
  });

  it('adding a cache fixes the read load on the database', () => {
    const r = run(build({ apps: 5, lb: true, cache: 'aside' }));

    expect(r.nodes.cache.incomingRps).toBeCloseTo(3600);
    expect(r.nodes.cache.cacheHitsRps).toBeCloseTo(3240);
    expect(r.nodes.cache.cacheMissesRps).toBeCloseTo(360);
    // 360 misses + 400 writes
    expect(r.nodes.db.incomingRps).toBeCloseTo(760);
    expect(r.nodes.db.utilization).toBeCloseTo(0.38);
    expect(r.nodes.db.status).toBe('ok');
    expect(r.totals.errorRate).toBeCloseTo(0);
  });

  it('writes bypass the cache and always reach the primary database', () => {
    const perfectCache = run(build({ apps: 5, lb: true, cache: 'aside' }), { cacheHitRate: 1 });
    expect(perfectCache.nodes.cache.writesRps).toBe(0);
    expect(perfectCache.nodes.cache.incomingRps).toBeCloseTo(3600);
    expect(perfectCache.nodes.db.readsRps).toBeCloseTo(0);
    expect(perfectCache.nodes.db.writesRps).toBeCloseTo(400);
    expect(perfectCache.nodes.db.incomingRps).toBeCloseTo(400);

    // Same when the cache is drawn in line (app → cache → db).
    const inline = run(build({ apps: 5, lb: true, cache: 'through' }), { cacheHitRate: 1 });
    expect(inline.nodes.cache.writesRps).toBe(0);
    expect(inline.nodes.db.incomingRps).toBeCloseTo(400);

    const halfCache = run(build({ apps: 5, lb: true, cache: 'aside' }), { cacheHitRate: 0.5 });
    expect(halfCache.nodes.db.incomingRps).toBeCloseTo(1800 + 400);
  });

  it('the load balancer spreads load evenly across app servers', () => {
    const r = run(build({ apps: 4, lb: true, cache: 'aside' }), { trafficRps: 2000 });
    for (const id of ['app1', 'app2', 'app3', 'app4']) {
      expect(r.nodes[id].incomingRps).toBeCloseTo(500);
      expect(r.nodes[id].utilization).toBeCloseTo(0.5);
    }
    expect(r.nodes.lb.incomingRps).toBeCloseTo(2000);

    // A single server with the same traffic is overloaded.
    const single = run(build({ apps: 1, lb: true, cache: 'aside' }), { trafficRps: 2000 });
    expect(single.nodes.app1.utilization).toBeCloseTo(2);
    expect(single.nodes.app1.errorRps).toBeCloseTo(1000);
  });

  it('killing the cache spikes database load', () => {
    const graph = build({ apps: 5, lb: true, cache: 'aside' });
    const before = run(graph);
    const after = run(graph, { killedNodeIds: ['cache'] });

    expect(before.nodes.db.incomingRps).toBeCloseTo(760);
    expect(after.nodes.db.incomingRps).toBeCloseTo(4000);
    expect(after.nodes.db.status).toBe('critical');
    expect(after.nodes.cache.status).toBe('killed');
    expect(after.nodes.cache.incomingRps).toBe(0);
    expect(before.totals.errorRate).toBeCloseTo(0);
    expect(after.totals.errorRate).toBeCloseTo(0.5);

    // Also true when the cache is drawn in line.
    const inline = run(build({ apps: 5, lb: true, cache: 'through' }), { killedNodeIds: ['cache'] });
    expect(inline.nodes.db.incomingRps).toBeCloseTo(4000);
  });

  it('warns about a disconnected node', () => {
    const graph = build({ apps: 5, lb: true, cache: 'aside' });
    const connected = run(graph);
    const withStray: Graph = {
      nodes: [...graph.nodes, { id: 'stray', type: 'readReplica' }],
      edges: graph.edges,
    };
    const r = run(withStray);

    expect(connected.warnings).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ code: 'DISCONNECTED', nodeId: 'stray' });
    expect(r.nodes.stray.status).toBe('idle');
    expect(r.nodes.stray.reachable).toBe(false);
    expect(r.nodes.stray.incomingRps).toBe(0);
    // You still pay for it.
    expect(r.totals.monthlyCostUsd).toBe(connected.totals.monthlyCostUsd + 200);
    expect(r.totals.errorRate).toBeCloseTo(connected.totals.errorRate);
  });
});

describe('traffic split', () => {
  it('splits traffic into reads and writes by the problem ratio', () => {
    const r = run(build({ apps: 5, lb: true }), { trafficRps: 10100 }, { scale: { readWriteRatio: 100 } });
    expect(r.totals.readsRps).toBeCloseTo(10000);
    expect(r.totals.writesRps).toBeCloseTo(100);
  });
});

describe('latency', () => {
  it('is base / (1 - utilization) at each hop', () => {
    const r = run(build({ apps: 1 }), { trafficRps: 500 });
    // app: 500/1000 = 50% → 10 / 0.5 = 20 ms. db: 500/2000 = 25% → 10 / 0.75 = 13.33 ms.
    expect(r.nodes.app1.latencyMs).toBeCloseTo(20);
    expect(r.nodes.db.latencyMs).toBeCloseTo(13.3333, 3);
    expect(r.totals.p50LatencyMs).toBeCloseTo(33.3333, 3);
  });

  it('is capped when a node is at or over capacity', () => {
    const r = run(build({ apps: 1 }), { trafficRps: 5000 });
    expect(r.nodes.app1.latencyMs).toBe(2000);
  });

  it('p50 follows the cache-hit path while p99 follows the slower miss path', () => {
    const r = run(build({ apps: 1, cache: 'aside' }), { trafficRps: 500 });
    // app 20 ms; cache 450/50000 → 1/0.991 ms; db (45 misses + 50 writes)/2000 → 10/0.9525 ms.
    const cacheMs = 1 / (1 - 450 / 50000);
    const dbMs = 10 / (1 - 95 / 2000);
    expect(r.totals.p50LatencyMs).toBeCloseTo(20 + cacheMs, 6);
    expect(r.totals.p99LatencyMs).toBeCloseTo(20 + cacheMs + dbMs, 6);
  });

  it('reports no latency when nothing succeeds', () => {
    const r = run({ nodes: [{ id: 'client', type: 'client' }], edges: [] });
    expect(r.totals.p50LatencyMs).toBeNull();
    expect(r.totals.errorRate).toBeCloseTo(1);
    expect(r.warnings[0]).toMatchObject({ code: 'DEAD_END', nodeId: 'client' });
  });
});

describe('read replicas', () => {
  it('absorb reads only; the primary keeps every write', () => {
    const r = run(build({ apps: 5, lb: true, replicas: 2 }));
    // 3,600 reads over primary + 2 replicas = 1,200 each.
    expect(r.nodes.db.readsRps).toBeCloseTo(1200);
    expect(r.nodes.db.writesRps).toBeCloseTo(400);
    expect(r.nodes.db.utilization).toBeCloseTo(0.8);
    for (const id of ['replica1', 'replica2']) {
      expect(r.nodes[id].readsRps).toBeCloseTo(1200);
      expect(r.nodes[id].writesRps).toBe(0);
    }
    expect(r.totals.errorRate).toBeCloseTo(0);
  });

  it('a killed replica hands its reads back to the rest of the pool', () => {
    const r = run(build({ apps: 5, lb: true, replicas: 2 }), { killedNodeIds: ['replica2'] });
    expect(r.nodes.db.readsRps).toBeCloseTo(1800);
    expect(r.nodes.replica1.readsRps).toBeCloseTo(1800);
    expect(r.nodes.replica2.incomingRps).toBe(0);
  });

  it('keep serving reads when the primary dies, but every write fails', () => {
    const r = run(build({ apps: 5, lb: true, replicas: 2 }), { killedNodeIds: ['db'] });
    expect(r.nodes.db.status).toBe('killed');
    expect(r.nodes.db.errorRps).toBeCloseTo(400);
    expect(r.nodes.replica1.readsRps).toBeCloseTo(1800);
    expect(r.totals.errorRps).toBeCloseTo(400);
  });
});

describe('queue', () => {
  const even: ProblemScale = { scale: { readWriteRatio: 1 } };

  it('turns write overload into backlog, not errors', () => {
    // 1,500 reads + 1,500 writes against a 2,000 req/s database.
    const without = run(build({ apps: 4, lb: true }), { trafficRps: 3000 }, even);
    expect(without.nodes.db.utilization).toBeCloseTo(1.5);
    expect(without.totals.errorRps).toBeCloseTo(1000);

    const withQueue = run(build({ apps: 4, lb: true, queue: true }), { trafficRps: 3000 }, even);
    // Reads use 1,500. The queue drains only up to 80% of 2,000 = 1,600, so 100 writes/s.
    expect(withQueue.nodes.queue.incomingRps).toBeCloseTo(1500);
    expect(withQueue.nodes.db.queuedWritesRps).toBeCloseTo(100);
    expect(withQueue.nodes.db.incomingRps).toBeCloseTo(1600);
    expect(withQueue.nodes.db.utilization).toBeCloseTo(0.8);
    expect(withQueue.nodes.queue.backlogGrowthRps).toBeCloseTo(1400);
    expect(withQueue.totals.errorRps).toBeCloseTo(0);
    expect(withQueue.warnings.map((w) => w.code)).toContain('QUEUE_BACKLOG');
  });

  it('drains fully when the database has room', () => {
    const r = run(build({ apps: 4, lb: true, queue: true }), { trafficRps: 1000 }, even);
    expect(r.nodes.db.queuedWritesRps).toBeCloseTo(500);
    expect(r.nodes.queue.backlogGrowthRps).toBeCloseTo(0);
    expect(r.warnings).toEqual([]);
  });

  it('fails writes when the queue itself is killed', () => {
    const r = run(build({ apps: 4, lb: true, queue: true }), { trafficRps: 1000, killedNodeIds: ['queue'] }, even);
    expect(r.nodes.queue.errorRps).toBeCloseTo(500);
    expect(r.totals.errorRps).toBeCloseTo(500);
  });
});

describe('CDN', () => {
  it('answers its share of reads at the edge and forwards the rest', () => {
    const r = run(build({ apps: 5, lb: true, cdn: true, cache: 'aside' }));
    expect(r.nodes.cdn.incomingRps).toBeCloseTo(4000);
    expect(r.nodes.cdn.edgeServedRps).toBeCloseTo(1800);
    // 1,800 remaining reads + 400 writes
    expect(r.nodes.lb.incomingRps).toBeCloseTo(2200);
  });
});

describe('killing nodes', () => {
  it('the load balancer routes around a dead app server', () => {
    const graph = build({ apps: 4, lb: true, cache: 'aside' });
    const r = run(graph, { trafficRps: 2000, killedNodeIds: ['app4'] });
    expect(r.nodes.app4.status).toBe('killed');
    expect(r.nodes.app4.incomingRps).toBe(0);
    expect(r.nodes.app1.incomingRps).toBeCloseTo(2000 / 3);
    expect(r.totals.errorRate).toBeCloseTo(0);

    // Lose too many and the survivor tips over.
    const worse = run(graph, { trafficRps: 2000, killedNodeIds: ['app2', 'app3', 'app4'] });
    expect(worse.nodes.app1.incomingRps).toBeCloseTo(2000);
    expect(worse.totals.errorRps).toBeCloseTo(1000);
  });

  it('without a load balancer, traffic sent to a dead server just fails', () => {
    const r = run(build({ apps: 2 }), { trafficRps: 1000, killedNodeIds: ['app2'] });
    expect(r.nodes.app2.errorRps).toBeCloseTo(500);
    expect(r.totals.errorRate).toBeCloseTo(0.5);
  });

  it('everything fails when all app servers behind the load balancer are dead', () => {
    const r = run(build({ apps: 1, lb: true }), { killedNodeIds: ['app1'] });
    expect(r.totals.errorRate).toBeCloseTo(1);
    expect(r.warnings.map((w) => w.code)).toContain('DEAD_END');
  });
});

describe('warnings', () => {
  it('flags connections that requests cannot travel along', () => {
    const graph = build({ apps: 1 });
    graph.edges.push({ id: 'backwards', source: 'db', target: 'client' });
    const r = run(graph, { trafficRps: 500 });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ code: 'INVALID_EDGE', edgeId: 'backwards' });
    expect(r.edges.find((e) => e.id === 'backwards')).toMatchObject({ valid: false, rps: 0 });
  });

  it('warns when there is no client', () => {
    const r = run({ nodes: [{ id: 'db', type: 'database' }], edges: [] });
    expect(r.warnings.map((w) => w.code)).toEqual(['NO_CLIENT']);
    expect(r.totals.trafficRps).toBe(0);
    expect(r.totals.errorRate).toBe(0);
  });

  it('warns when an app server has no database', () => {
    const r = run({
      nodes: [
        { id: 'client', type: 'client' },
        { id: 'app', type: 'appServer' },
      ],
      edges: [{ source: 'client', target: 'app' }],
    }, { trafficRps: 500 });
    expect(r.warnings[0]).toMatchObject({ code: 'DEAD_END', nodeId: 'app' });
    expect(r.totals.errorRate).toBeCloseTo(1);
  });
});

describe('edges', () => {
  it('reports the traffic carried by each connection', () => {
    const r = run(build({ apps: 2, lb: true, cache: 'aside' }), { trafficRps: 1000 });
    const flow = (source: string, target: string) =>
      r.edges.find((e) => e.source === source && e.target === target)!;
    expect(flow('client', 'lb').rps).toBeCloseTo(1000);
    expect(flow('lb', 'app1').rps).toBeCloseTo(500);
    expect(flow('app1', 'cache').readsRps).toBeCloseTo(450);
    expect(flow('app1', 'cache').writesRps).toBe(0);
    // 45 misses + 50 writes
    expect(flow('app1', 'db').rps).toBeCloseTo(95);
  });
});

describe('invariants', () => {
  const scenarios: Array<[string, Graph, Partial<SimParams>]> = [
    ['naive', build({ apps: 1 }), {}],
    ['no cache', build({ apps: 5, lb: true }), {}],
    ['cache', build({ apps: 5, lb: true, cache: 'aside' }), {}],
    ['inline cache', build({ apps: 5, lb: true, cache: 'through' }), { cacheHitRate: 0.3 }],
    ['everything', build({ apps: 3, lb: true, cdn: true, cache: 'aside', queue: true, replicas: 2 }), { trafficRps: 60000 }],
    ['cache killed', build({ apps: 5, lb: true, cache: 'aside', replicas: 1 }), { killedNodeIds: ['cache'] }],
    ['db killed', build({ apps: 5, lb: true, cache: 'aside', queue: true, replicas: 1 }), { killedNodeIds: ['db'] }],
    ['app killed, no lb', build({ apps: 3 }), { killedNodeIds: ['app2'] }],
    ['client killed', build({ apps: 1 }), { killedNodeIds: ['client'] }],
  ];

  it.each(scenarios)('every request either succeeds or fails: %s', (_name, graph, params) => {
    const r = run(graph, params);
    expect(r.totals.successRps + r.totals.errorRps).toBeCloseTo(r.totals.trafficRps, 6);
    for (const node of Object.values(r.nodes)) {
      expect(node.errorRps).toBeGreaterThanOrEqual(0);
      expect(node.servedRps).toBeLessThanOrEqual(node.incomingRps + 1e-9);
      if (node.capacityRps !== null) expect(node.servedRps).toBeLessThanOrEqual(node.capacityRps + 1e-9);
    }
  });

  it.each(scenarios)('is deterministic and ignores input order: %s', (_name, graph, params) => {
    const first = run(graph, params);
    const second = run(graph, params);
    expect(second).toEqual(first);

    const shuffled: Graph = { nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() };
    const third = run(shuffled, params);
    expect(third.nodes).toEqual(first.nodes);
    expect(third.totals).toEqual(first.totals);
    expect(third.warnings).toEqual(first.warnings);
  });

  it('does not mutate its inputs', () => {
    const graph = build({ apps: 2, lb: true, cache: 'aside' });
    const snapshot = JSON.stringify(graph);
    run(graph, { killedNodeIds: ['cache'] });
    expect(JSON.stringify(graph)).toBe(snapshot);
  });
});

// These use the real config/components.json and problems/url-shortener.json.
// The Learn-mode lesson depends on this arc, so if you retune the config and
// one of these fails, the lesson's numbers need another look.
describe('default config teaches the intended lesson', () => {
  const realConfig = defaultComponents as unknown as ComponentsConfig;
  const trafficRps = urlShortener.scale.designTrafficRps;
  const at = (graph: Graph) => simulate(graph, realConfig, urlShortener, { trafficRps, cacheHitRate: 0.9 });

  it('the naive design fails at the design load', () => {
    const r = at(build({ apps: 1 }));
    expect(r.nodes.app1.status).toBe('critical');
    expect(r.totals.errorRate).toBeGreaterThan(0.5);
  });

  it('scaling app servers alone moves the bottleneck to the database', () => {
    const r = at(build({ apps: 6, lb: true }));
    expect(r.nodes.app1.status).toBe('ok');
    expect(r.nodes.db.status).toBe('critical');
    expect(r.totals.errorRate).toBeGreaterThan(0.4);
  });

  it('load balancer + app servers + cache handles the design load', () => {
    const r = at(build({ apps: 6, lb: true, cache: 'aside' }));
    expect(r.totals.errorRate).toBeCloseTo(0);
    expect(r.warnings).toEqual([]);
    for (const node of Object.values(r.nodes)) expect(node.status).toBe('ok');
  });
});
