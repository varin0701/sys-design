/**
 * Finds the notes in notes-source/ and loads a chapter when it is opened.
 * Nothing from the notes is copied into this project: the Library reads the
 * files where they are. If the folder is missing, the chapter list is empty
 * and the Library explains how to add it.
 */

import { buildChapters, furtherReading, resolveImageKey, type ChapterRef } from './notesIndex';

const markdownLoaders = import.meta.glob<string>('../notes-source/*/*.md', {
  query: '?raw',
  import: 'default',
});
const imageLoaders = import.meta.glob<string>('../notes-source/*/images/*.{png,jpg,jpeg,gif,svg,webp}', {
  query: '?url',
  import: 'default',
});
const frontPages = import.meta.glob<string>('../notes-source/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const frontPage = Object.values(frontPages)[0] ?? null;
const resources = frontPage ? furtherReading(frontPage) : null;

export const NOTES_REPOSITORY = 'https://github.com/liquidslr/system-design-notes';

export const FURTHER_READING_ID = 'further-reading';

export const chapters: ChapterRef[] = buildChapters(Object.keys(markdownLoaders), frontPage);

/** Whether the notes' front page has a reading list worth showing as its own page. */
export const hasFurtherReading = resources !== null;

export interface LoadedChapter {
  source: string;
  /** Turns an image path as written in the chapter into a loadable URL. */
  resolveImage: (src: string) => string | null;
}

export async function loadFurtherReading(): Promise<LoadedChapter> {
  return { source: resources ?? '', resolveImage: () => null };
}

export async function loadChapter(chapter: ChapterRef): Promise<LoadedChapter> {
  const loadSource = markdownLoaders[chapter.sourceKey];
  if (!loadSource) throw new Error(`The file for "${chapter.title}" is no longer in notes-source.`);

  const imageKeys = Object.keys(imageLoaders).filter((key) => key.startsWith(chapter.dir));
  const [source, urls] = await Promise.all([
    loadSource(),
    Promise.all(imageKeys.map((key) => imageLoaders[key]())),
  ]);

  const urlByKey = new Map(imageKeys.map((key, i) => [key, urls[i].replace(/ /g, '%20')]));
  return {
    source,
    resolveImage: (src) => {
      const key = resolveImageKey(chapter.dir, src);
      return (key && urlByKey.get(key)) || null;
    },
  };
}
