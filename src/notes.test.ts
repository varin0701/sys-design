import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';
import {
  buildChapters,
  furtherReading,
  groupFor,
  parseChapterDir,
  parseContentsTitles,
  resolveImageKey,
  slugify,
} from './notesIndex';

const render = (source: string, resolveImage: (src: string) => string | null = (src) => `/resolved/${src}`) => {
  const rendered = renderMarkdown(source, { resolveImage });
  return { ...rendered, html: renderToStaticMarkup(createElement('div', null, rendered.body)) };
};

describe('chapter index', () => {
  const readme = [
    '# Notes',
    ' * [Chapter 1 - Scale From Zero To Millions Of Users](./01.%20Scaling/)',
    ' * [Chapter 8 - Design A URL Shortener](./08.%20URL%20Shortener/)',
    '',
    '# Additonal Resources',
    '### Rate Limiting',
    '- [Circuit Breaker](https://example.com/cb)',
  ].join('\n');

  it('reads the number and name from a folder name', () => {
    expect(parseChapterDir('08. URL Shortener')).toEqual({ number: 8, name: 'URL Shortener' });
    expect(parseChapterDir('27.  Digital Wallet')).toEqual({ number: 27, name: 'Digital Wallet' });
    expect(parseChapterDir('images')).toBeNull();
  });

  it('takes titles from the notes\' own contents page', () => {
    const titles = parseContentsTitles(readme);
    expect(titles.get(1)).toBe('Scale From Zero To Millions Of Users');
    expect(titles.get(8)).toBe('Design A URL Shortener');
    expect(titles.size).toBe(2);
  });

  it('builds a sorted chapter list, falling back to the folder name for a title', () => {
    const chapters = buildChapters(
      [
        '../notes-source/08. URL Shortener/Readme.md',
        '../notes-source/01. Scaling/Readme.md',
        '../notes-source/19. Distributed Message Queue/README.md',
        '../notes-source/not a chapter/Readme.md',
      ],
      readme,
    );
    expect(chapters.map((c) => c.number)).toEqual([1, 8, 19]);
    expect(chapters[1]).toEqual({
      id: 'chapter-8',
      number: 8,
      title: 'Design A URL Shortener',
      group: 'Classic designs',
      sourceKey: '../notes-source/08. URL Shortener/Readme.md',
      dir: '../notes-source/08. URL Shortener/',
    });
    expect(chapters[2].title).toBe('Distributed Message Queue');
    expect(buildChapters([], null)).toEqual([]);
  });

  it('groups chapters by number', () => {
    expect(groupFor(2)).toBe('Foundations');
    expect(groupFor(5)).toBe('Building blocks');
    expect(groupFor(12)).toBe('Classic designs');
    expect(groupFor(28)).toBe('Advanced designs');
    expect(groupFor(99)).toBe('More');
  });

  it('finds the further-reading section of the contents page', () => {
    expect(furtherReading(readme)).toBe('### Rate Limiting\n- [Circuit Breaker](https://example.com/cb)');
    expect(furtherReading('# Notes\nNothing else.')).toBeNull();
  });
});

describe('image paths', () => {
  const dir = '../notes-source/01. Scaling/';

  it('resolves paths relative to the chapter folder', () => {
    expect(resolveImageKey(dir, './images/cache.png')).toBe(`${dir}images/cache.png`);
    expect(resolveImageKey(dir, 'images/cache.png')).toBe(`${dir}images/cache.png`);
    expect(resolveImageKey(dir, './images/my%20diagram.png')).toBe(`${dir}images/my diagram.png`);
  });

  it('refuses anything outside the chapter folder', () => {
    expect(resolveImageKey(dir, '../../.env')).toBeNull();
    expect(resolveImageKey(dir, '/etc/passwd')).toBeNull();
    expect(resolveImageKey(dir, 'https://example.com/a.png')).toBeNull();
    expect(resolveImageKey(dir, 'javascript:alert(1)')).toBeNull();
    expect(resolveImageKey(dir, '')).toBeNull();
  });
});

describe('heading ids', () => {
  it('are readable and unique within a page', () => {
    const used = new Set<string>();
    expect(slugify('Section 4: Load Balancer', used)).toBe('section-4-load-balancer');
    expect(slugify('Vertical Scaling', used)).toBe('vertical-scaling');
    expect(slugify('Vertical Scaling', used)).toBe('vertical-scaling-2');
    expect(slugify('???', used)).toBe('section');
  });
});

describe('markdown rendering', () => {
  it('pulls out the title and lists the sections', () => {
    const { title, headings, html } = render('# Chapter 1: Scaling\n\n## Caching\n\nText.\n\n### Details\n\n## Caching');
    expect(title).toBe('Chapter 1: Scaling');
    expect(headings).toEqual([
      { id: 'caching', text: 'Caching', depth: 2 },
      { id: 'details', text: 'Details', depth: 3 },
      { id: 'caching-2', text: 'Caching', depth: 2 },
    ]);
    // The chapter title is shown by the reader, not repeated in the body.
    expect(html).not.toContain('Chapter 1: Scaling');
    expect(html).toContain('<h3 id="caching"');
  });

  it('renders the formatting the notes use', () => {
    const { html } = render(
      '1. **Bold** and `code`\n   - nested\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nGET /v1/<id>\n```\n\n---',
    );
    expect(html).toContain('<ol><li><span><strong>Bold</strong> and <code>code</code></span><ul><li><span>nested</span></li></ul></li></ol>');
    expect(html).toContain('<th>A</th>');
    expect(render('3. third\n4. fourth').html).toContain('<ol start="3">');
    expect(html).toContain('<td>1</td>');
    expect(html).toContain('<pre class="md-code"><code>GET /v1/&lt;id&gt;</code></pre>');
    expect(html).toContain('<hr/>');
  });

  it('shows images written as HTML, at the width the notes ask for', () => {
    const { html } = render('<div style="margin-left:3rem">\n   <img src="./images/cache.png" alt="Cache" width="400" />\n</div>');
    expect(html).toBe(
      '<div><figure class="md-figure"><img src="/resolved/./images/cache.png" alt="Cache" loading="lazy" style="max-width:400px"/></figure></div>',
    );
  });

  it('leaves out images it cannot find', () => {
    expect(render('<p align="center"><img src="./images/missing.png"></p>', () => null).html).toBe('<div></div>');
  });

  it('never passes HTML or script from a notes file through to the page', () => {
    const { html } = render(
      'Hello <script>alert(1)</script>\n\n<div onclick="steal()"><img src="a.png" onerror="steal()"></div>\n\n<iframe src="https://example.com"></iframe>\n\n[click](javascript:alert(1))',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('href="javascript');
    // The script is shown as harmless text instead.
    expect(html).toContain('&lt;script&gt;');
  });

  it('keeps placeholders such as <shortURL> as text', () => {
    const { html } = render('Call GET /v1/<shortURL> as <user>.');
    expect(html).toContain('&lt;shortURL&gt;');
    expect(html).toContain('&lt;user&gt;');
  });

  it('does not double-escape punctuation', () => {
    const { html } = render('It\'s 5 < 6 & "fine" with `a<b>`.');
    expect(html).toContain('It&#x27;s 5 &lt; 6 &amp; &quot;fine&quot; with <code>a&lt;b&gt;</code>.');
  });

  it('opens web links in a new tab', () => {
    const { html } = render('[Snowflake](https://example.com/snowflake)');
    expect(html).toContain('<a href="https://example.com/snowflake" target="_blank" rel="noreferrer noopener">Snowflake</a>');
  });
});
