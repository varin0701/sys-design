import type { ComponentsConfig } from './sim';
import type { Lesson } from './lesson';
import type { Topic } from './learnEngine';
import type { Problem } from './types';
import componentsJson from '../config/components.json';

/** Capacities, latencies, costs and info cards. Edit config/components.json to tune. */
export const componentsConfig = componentsJson as unknown as ComponentsConfig;

// Every JSON file in problems/ and lessons/ is picked up automatically.
const problemModules = import.meta.glob<Problem>('../problems/*.json', {
  eager: true,
  import: 'default',
});
const lessonModules = import.meta.glob<Lesson>('../lessons/*.json', {
  eager: true,
  import: 'default',
});

const DIFFICULTY_ORDER = ['Foundation', 'Core', 'Advanced'];
const rank = (problem: Problem) => {
  const index = DIFFICULTY_ORDER.indexOf(problem.practice?.difficulty ?? '');
  return index === -1 ? DIFFICULTY_ORDER.length : index;
};

/** Easiest first, then by title. */
export const problems: Problem[] = Object.values(problemModules).sort(
  (a, b) => rank(a) - rank(b) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0),
);

export const lessons: Lesson[] = Object.values(lessonModules);

const topicModules = import.meta.glob<Topic>('../learn/*.json', { eager: true, import: 'default' });

/** The explain-first lessons in learn/: foundations first, then patterns, each in its own order. */
export const topics: Topic[] = Object.values(topicModules).sort(
  (a, b) => (a.track === b.track ? a.order - b.order : a.track === 'foundations' ? -1 : 1),
);

export function lessonFor(problemId: string): Lesson | null {
  return lessons.find((lesson) => lesson.problemId === problemId) ?? null;
}
