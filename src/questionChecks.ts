/**
 * Quality rules for a practice question file. Used by the test suite, so a
 * question that would misjudge learners fails the build instead of reaching
 * them. Returns a list of problems in plain words; an empty list means the
 * file is good.
 */

import { evaluateAnswer, type PracticeSpec, type ReferencePoint } from './practiceEngine';
import type { Problem } from './types';

const DIFFICULTIES = ['Foundation', 'Core', 'Advanced'];
/** An answer with no substance. No list may pass it. */
const EMPTY_ANSWER = 'I would think carefully and build something good that works well for everyone.';
/** Words so common they would tick a point for almost any answer. */
const TOO_GENERIC = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'is', 'it', 'be', 'for', 'with', 'on',
  'system', 'data', 'use', 'user', 'users', 'service', 'server', 'request', 'requests', 'design', 'good', 'need',
]);

function filled(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function checkPoints(where: string, points: ReferencePoint[] | undefined, minimum: number, problems: string[]): void {
  if (!Array.isArray(points) || points.length < minimum) {
    problems.push(`${where}: needs at least ${minimum} reference points.`);
    return;
  }
  if (points.filter((p) => p.must !== false).length === 0) {
    problems.push(`${where}: every point is marked nice-to-have, so nothing decides pass or fail.`);
  }
  for (const point of points) {
    const name = `${where} "${String(point.text).slice(0, 48)}"`;
    if (!filled(point.text)) {
      problems.push(`${where}: a point has no text.`);
      continue;
    }
    if (!/[.?!]$/.test(point.text.trim())) problems.push(`${name}: should be a full sentence ending in a full stop.`);
    if (!Array.isArray(point.keywords) || point.keywords.length === 0) {
      problems.push(`${name}: has no key words, so it can never be ticked automatically.`);
      continue;
    }
    for (const keyword of point.keywords) {
      if (!filled(keyword) || keyword.trim().length < 2) problems.push(`${name}: key word "${keyword}" is too short.`);
      else if (TOO_GENERIC.has(keyword.trim().toLowerCase())) {
        problems.push(`${name}: key word "${keyword}" is so common it would match almost any answer.`);
      }
    }
    // Someone who writes what the reference says must get the tick.
    if (!evaluateAnswer(point.text, [point]).points[0].covered) {
      problems.push(`${name}: its own wording doesn't match any of its key words.`);
    }
  }
  if (evaluateAnswer(EMPTY_ANSWER, points).passed) {
    problems.push(`${where}: an answer that says nothing would pass. Make the key words more specific.`);
  }
}

export function validateQuestion(problem: Problem): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(problem.id ?? '')) problems.push('id: use lower-case words joined by hyphens.');
  if (!filled(problem.title)) problems.push('title: missing.');
  if (!filled(problem.summary)) problems.push('summary: missing.');

  const scale = problem.scale;
  if (!scale || !(scale.readWriteRatio > 0) || !(scale.designTrafficRps > 0)) {
    problems.push('scale: readWriteRatio and designTrafficRps must both be positive numbers.');
  } else if (!Array.isArray(scale.given) || scale.given.length < 3) {
    problems.push('scale.given: list at least three facts the interviewer would state.');
  }

  const spec: PracticeSpec | undefined = problem.practice;
  if (!spec) return [...problems, 'practice: missing, so this problem will not appear as a practice question.'];

  if (!filled(spec.prompt)) problems.push('practice.prompt: missing.');
  if (!DIFFICULTIES.includes(spec.difficulty)) problems.push(`practice.difficulty: must be one of ${DIFFICULTIES.join(', ')}.`);
  if (!Array.isArray(spec.topics) || spec.topics.length < 2 || spec.topics.length > 4) {
    problems.push('practice.topics: give two to four topics.');
  }

  if (!Array.isArray(spec.clarify) || spec.clarify.length < 5) {
    problems.push('practice.clarify: give at least five questions to ask the interviewer.');
  } else {
    for (const item of spec.clarify) {
      if (!filled(item.ask) || !filled(item.answer)) problems.push('practice.clarify: every item needs a question and an answer.');
      else if (!item.ask.trim().endsWith('?')) problems.push(`practice.clarify "${item.ask.slice(0, 40)}": should be a question.`);
    }
  }

  checkPoints('practice.functional', spec.functional, 3, problems);
  checkPoints('practice.nonFunctional', spec.nonFunctional, 3, problems);
  checkPoints('practice.api', spec.api, 2, problems);

  if (!Array.isArray(spec.estimates) || spec.estimates.length < 3) {
    problems.push('practice.estimates: give at least three estimates.');
  } else {
    spec.estimates.forEach((q, i) => {
      const name = `practice.estimates[${i}]`;
      if (q.kind !== 'number') problems.push(`${name}: kind must be "number".`);
      if (!filled(q.prompt) || !filled(q.unit) || !filled(q.hint) || !filled(q.working)) {
        problems.push(`${name}: needs a prompt, unit, hint and working.`);
      }
      if (!(q.min > 0) || !(q.max >= q.min)) problems.push(`${name}: min and max must be positive, with max at least min.`);
      else if (q.max > q.min * 2) problems.push(`${name}: the accepted range is wider than a factor of two, so it barely checks anything.`);
      if (q.min >= 1_000_000 && !/^(million|billion)\b/i.test(String(q.unit).trim())) {
        problems.push(`${name}: answers in the millions should use a unit such as "million rows", so nobody has to type out the zeros.`);
      }
    });
  }

  if (!spec.design || (spec.design.mode !== 'canvas' && spec.design.mode !== 'written')) {
    problems.push('practice.design.mode: must be "canvas" or "written".');
  } else if (spec.design.mode === 'written') {
    checkPoints('practice.design.reference', spec.design.reference, 4, problems);
    for (const point of spec.design.reference ?? []) {
      if (!filled(point.why)) problems.push(`practice.design.reference "${String(point.text).slice(0, 48)}": say why this part is there.`);
    }
  } else {
    if (!Array.isArray(spec.design.checks) || spec.design.checks.length === 0) problems.push('practice.design.checks: a canvas design needs checks.');
    if (!Array.isArray(spec.design.reference) || spec.design.reference.length === 0) problems.push('practice.design.reference: describe what a strong design has.');
  }

  for (const [name, prompts] of [
    ['practice.deepDive', spec.deepDive],
    ['practice.failures', spec.failures],
  ] as const) {
    if (!Array.isArray(prompts) || prompts.length < 2) {
      problems.push(`${name}: give at least two questions.`);
      continue;
    }
    prompts.forEach((prompt, i) => {
      if (!filled(prompt.prompt)) problems.push(`${name}[${i}]: missing its question.`);
      checkPoints(`${name}[${i}]`, prompt.points, 2, problems);
    });
  }

  return problems;
}
