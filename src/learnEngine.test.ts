import { describe, expect, it } from 'vitest';
import {
  BOX,
  describeResult,
  layoutFigure,
  simulateFigure,
  validateTopic,
  type DiagramFigure,
  type SimulationFigure,
  type Topic,
} from './learnEngine';
import type { ComponentsConfig } from './sim';
import type { Problem } from './types';
import defaultComponents from '../config/components.json';

const config = defaultComponents as unknown as ComponentsConfig;

// Every file in learn/ and problems/ is picked up, so a new lesson is tested as soon as it is added.
const topicFiles = import.meta.glob<Topic>('../learn/*.json', { eager: true, import: 'default' });
const problemFiles = import.meta.glob<Problem>('../problems/*.json', { eager: true, import: 'default' });
const topics = Object.values(topicFiles);
const questionIds = Object.values(problemFiles)
  .filter((p) => p.practice)
  .map((p) => p.id);
const context = { config, questionIds };

const naive: SimulationFigure = {
  kind: 'simulation',
  caption: 'One server.',
  nodes: [
    { id: 'client', type: 'client' },
    { id: 'app', type: 'appServer' },
    { id: 'db', type: 'database' },
  ],
  edges: [
    ['client', 'app'],
    ['app', 'db'],
  ],
  trafficRps: 3900,
};

const diagram: DiagramFigure = {
  kind: 'diagram',
  caption: 'A read.',
  nodes: [
    { id: 'app', label: 'App server', column: 0 },
    { id: 'cache', label: 'Cache', column: 1, note: 'In memory' },
    { id: 'db', label: 'Database', column: 1 },
  ],
  edges: [
    { from: 'app', to: 'cache', label: '1. look up' },
    { from: 'db', to: 'cache' },
  ],
};

describe('figures', () => {
  it('runs a simulation figure through the real simulator', () => {
    const result = simulateFigure(naive, config);
    expect(result.nodes.app.status).toBe('critical');
    expect(describeResult(result)).toBe('At 3,900 req/s: 74.4% of requests fail, median latency 2,016 ms.');
  });

  it('lays simulation components out left to right in the order requests travel', () => {
    const layout = layoutFigure(naive, config);
    const [client, app, db] = layout.boxes;
    expect(client.x).toBeLessThan(app.x);
    expect(app.x).toBeLessThan(db.x);
    expect(app).toMatchObject({ label: 'App Server', detail: '3,900 of 1,000/s', status: 'critical', fill: 1 });
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[0].x1).toBe(client.x + layout.boxWidth);
    expect(layout.lines[0].x2).toBe(app.x);
    expect(layout.lines.every((line) => line.active)).toBe(true);
  });

  it('shows a killed component as down and its connections as idle', () => {
    const layout = layoutFigure({ ...naive, killed: ['app'] }, config);
    expect(layout.boxes[1]).toMatchObject({ detail: 'Down', status: 'killed' });
    expect(layout.lines[1].active).toBe(false);
  });

  it('lays a diagram out by column and joins a column vertically', () => {
    const layout = layoutFigure(diagram, config);
    const [app, cache, db] = layout.boxes;
    expect(cache.x).toBe(db.x);
    expect(cache.y).toBeLessThan(db.y);
    expect(app.x).toBeLessThan(cache.x);
    expect(layout.result).toBeNull();
    // db → cache runs straight up, from the top of one box to the bottom of the other.
    expect(layout.lines[1].x1).toBe(layout.lines[1].x2);
    expect(layout.lines[1].y1).toBe(db.y);
    expect(layout.lines[1].y2).toBe(cache.y + BOX.height);
  });

  it('keeps every box inside the drawing', () => {
    for (const figure of [naive, diagram]) {
      const layout = layoutFigure(figure, config);
      for (const box of layout.boxes) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + layout.boxWidth).toBeLessThanOrEqual(layout.width);
        expect(box.y + BOX.height).toBeLessThanOrEqual(layout.height);
      }
    }
  });
});

describe('lesson quality rules', () => {
  const good = topics.find((t) => t.id === 'caching');
  if (!good) throw new Error('learn/caching.json, the model lesson, is missing');

  it('accept the model lesson', () => {
    expect(validateTopic(good, context)).toEqual([]);
  });

  it('reject a lesson that is too thin to teach anything', () => {
    const thin: Topic = { ...good, sections: good.sections.slice(0, 2) };
    expect(validateTopic(thin, context)).toContain('sections: a lesson needs at least four sections.');
  });

  it('reject a figure the simulator cannot run', () => {
    const backwards: Topic = {
      ...good,
      sections: [{ ...good.sections[0], figure: { ...naive, edges: [['db', 'client']] } }, ...good.sections.slice(1)],
    };
    expect(validateTopic(backwards, context).join(' ')).toContain("requests can't travel from database to client");
  });

  it('reject a link to a practice question that does not exist', () => {
    const problems = validateTopic({ ...good, usedIn: ['no-such-question'] }, context);
    expect(problems).toContain('usedIn: there is no practice question called "no-such-question".');
  });
});

describe('the lessons', () => {
  it.each(Object.entries(topicFiles))('%s passes the quality rules', (path, topic) => {
    expect(validateTopic(topic, context)).toEqual([]);
    expect(path.endsWith(`/${topic.id}.json`)).toBe(true);
  });

  it('have unique ids and a unique place in their track', () => {
    const ids = topics.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const places = topics.map((t) => `${t.track}:${t.order}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it('cover the three foundations', () => {
    const foundations = topics.filter((t) => t.track === 'foundations').map((t) => t.id);
    expect(foundations.sort()).toEqual(['estimation', 'interview-framework', 'scaling-from-zero']);
  });

  it('give every practice question at least one pattern lesson to learn from', () => {
    const taught = new Set(topics.flatMap((t) => t.usedIn));
    expect(questionIds.filter((id) => !taught.has(id))).toEqual([]);
  });
});
