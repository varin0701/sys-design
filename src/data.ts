import type { ComponentsConfig } from './sim';
import type { Lesson } from './lesson';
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

export const problems: Problem[] = Object.values(problemModules).sort((a, b) =>
  a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
);

export const lessons: Lesson[] = Object.values(lessonModules);

export function lessonFor(problemId: string): Lesson | null {
  return lessons.find((lesson) => lesson.problemId === problemId) ?? null;
}
