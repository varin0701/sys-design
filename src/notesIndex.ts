/**
 * Pure helpers for the Library: turning the folder names of the notes into a
 * chapter list, and resolving the image paths the notes use. No Vite or React
 * here, so these are easy to test.
 *
 * The notes live in notes-source/, one folder per chapter:
 *   notes-source/08. URL Shortener/Readme.md
 *   notes-source/08. URL Shortener/images/url-redirection.png
 */

export interface ChapterRef {
  /** Stable id for saving progress, e.g. "chapter-8". */
  id: string;
  number: number;
  title: string;
  group: string;
  /** Path of the markdown file, as the bundler reports it. */
  sourceKey: string;
  /** Folder of the chapter, with a trailing slash. */
  dir: string;
}

/** How the chapters are grouped in the list. Ranges are chapter numbers, inclusive. */
export const CHAPTER_GROUPS: Array<{ name: string; from: number; to: number }> = [
  { name: 'Foundations', from: 1, to: 3 },
  { name: 'Building blocks', from: 4, to: 7 },
  { name: 'Classic designs', from: 8, to: 15 },
  { name: 'Advanced designs', from: 16, to: 28 },
];

export function groupFor(chapterNumber: number): string {
  return CHAPTER_GROUPS.find((g) => chapterNumber >= g.from && chapterNumber <= g.to)?.name ?? 'More';
}

/** "27.  Digital Wallet" → { number: 27, name: "Digital Wallet" } */
export function parseChapterDir(dirName: string): { number: number; name: string } | null {
  const match = /^(\d+)\.\s*(.+)$/.exec(dirName.trim());
  return match ? { number: Number(match[1]), name: match[2].trim() } : null;
}

/** Reads " * [Chapter 4 - Design A Rate Limiter](./04...)" lines from the notes' own contents page. */
export function parseContentsTitles(readme: string): Map<number, string> {
  const titles = new Map<number, string>();
  const line = /\[Chapter\s+(\d+)\s*[-:–]\s*([^\]]+)\]/g;
  for (let match = line.exec(readme); match; match = line.exec(readme)) {
    titles.set(Number(match[1]), match[2].trim());
  }
  return titles;
}

export function buildChapters(sourceKeys: string[], contentsReadme: string | null): ChapterRef[] {
  const titles = contentsReadme ? parseContentsTitles(contentsReadme) : new Map<number, string>();
  const chapters: ChapterRef[] = [];
  for (const sourceKey of sourceKeys) {
    const parts = sourceKey.split('/');
    const dirName = parts[parts.length - 2] ?? '';
    const parsed = parseChapterDir(dirName);
    if (!parsed || chapters.some((c) => c.number === parsed.number)) continue;
    chapters.push({
      id: `chapter-${parsed.number}`,
      number: parsed.number,
      title: titles.get(parsed.number) ?? parsed.name,
      group: groupFor(parsed.number),
      sourceKey,
      dir: sourceKey.slice(0, sourceKey.lastIndexOf('/') + 1),
    });
  }
  return chapters.sort((a, b) => a.number - b.number);
}

/**
 * The notes point at images with paths relative to the chapter, such as
 * "./images/cache.png". Returns the full path to look up, or null for
 * anything that isn't a plain relative path inside the chapter folder.
 */
export function resolveImageKey(chapterDir: string, src: string): string | null {
  let path = src.trim();
  if (path === '' || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('/')) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not percent-encoded after all; use it as written.
  }
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') return null;
    segments.push(segment);
  }
  return segments.length > 0 ? chapterDir + segments.join('/') : null;
}

/** "Section 4: Load Balancer" → "section-4-load-balancer", made unique within one page. */
export function slugify(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section';
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  used.add(slug);
  return slug;
}

/** The part of the notes' front page that lists further reading, if there is one. */
export function furtherReading(contentsReadme: string): string | null {
  const start = contentsReadme.search(/^#+\s*Addit\w*\s+Resources\s*$/im);
  if (start === -1) return null;
  const body = contentsReadme.slice(start).replace(/^#+[^\n]*\n/, '');
  return body.trim() === '' ? null : body;
}
