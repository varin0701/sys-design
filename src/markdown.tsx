/**
 * Turns markdown into React elements. marked does the parsing; this file only
 * decides what each parsed piece becomes. Nothing is ever injected as raw
 * HTML, so a notes file cannot run scripts or restyle the app: HTML in the
 * notes is read only for its images, and anything else is shown as text.
 */

import { createElement, type ReactNode } from 'react';
import { lexer, type Token, type Tokens } from 'marked';
import { slugify } from './notesIndex';

export interface Heading {
  id: string;
  text: string;
  /** 2 for a main section, 3 and 4 for the levels beneath it. */
  depth: number;
}

export interface RenderedMarkdown {
  /** The page's first top-level heading, which the reader shows as its title. */
  title: string | null;
  headings: Heading[];
  body: ReactNode;
}

export interface MarkdownOptions {
  /** Maps an image path as written in the notes to a URL the browser can load. */
  resolveImage: (src: string) => string | null;
}

/** Tags that only format or wrap. Their contents arrive as separate pieces, so the tags are dropped. */
const WRAPPER_TAGS = new Set([
  'a', 'b', 'br', 'center', 'details', 'div', 'em', 'i', 'img', 'p', 'small',
  'span', 'strong', 'sub', 'summary', 'sup', 'u',
]);

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** marked hands some text over already HTML-escaped. React escapes on output, so undo it first. */
function plain(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

function safeHref(href: string): string | null {
  return /^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : null;
}

export function renderMarkdown(source: string, options: MarkdownOptions): RenderedMarkdown {
  const usedSlugs = new Set<string>();
  const headings: Heading[] = [];
  let title: string | null = null;
  let nextKey = 0;
  const key = () => `md-${nextKey++}`;

  /** A figure when the image stands alone; a bare image when it sits inside a sentence. */
  const image = (src: string, alt: string, width: string | null, standalone: boolean): ReactNode => {
    const url = options.resolveImage(src);
    if (!url) return null;
    const maxWidth = width && /^\d+$/.test(width) ? Number(width) : undefined;
    const img = (
      <img key={key()} src={url} alt={alt} loading="lazy" style={maxWidth ? { maxWidth } : undefined} />
    );
    return standalone ? (
      <figure key={key()} className="md-figure">
        {img}
      </figure>
    ) : (
      img
    );
  };

  /** HTML in the notes: keep the images, show unknown tags (like "<shortURL>") as the text they are. */
  const html = (raw: string, standalone: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    const tag = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
    let last = 0;
    const text = (piece: string) => {
      if (piece.trim() !== '') out.push(plain(piece));
    };
    for (let match = tag.exec(raw); match; match = tag.exec(raw)) {
      text(raw.slice(last, match.index));
      last = match.index + match[0].length;
      const name = match[1].toLowerCase();
      if (name === 'img') {
        const src = attribute(match[0], 'src');
        if (src) {
          out.push(image(src, attribute(match[0], 'alt') ?? '', attribute(match[0], 'width'), standalone));
        }
      } else if (!WRAPPER_TAGS.has(name)) {
        out.push(match[0]);
      }
    }
    text(raw.slice(last));
    return out;
  };

  const inline = (tokens: Token[] | undefined): ReactNode[] =>
    (tokens ?? []).map((token): ReactNode => {
      const t = token as Tokens.Generic;
      switch (t.type) {
        case 'text':
          return t.tokens && t.tokens.length > 0 ? inline(t.tokens) : plain(t.text ?? '');
        case 'escape':
          return plain(t.text ?? '');
        case 'strong':
          return <strong key={key()}>{inline(t.tokens)}</strong>;
        case 'em':
          return <em key={key()}>{inline(t.tokens)}</em>;
        case 'del':
          return <del key={key()}>{inline(t.tokens)}</del>;
        case 'codespan':
          return <code key={key()}>{plain(t.text ?? '')}</code>;
        case 'br':
          return <br key={key()} />;
        case 'link': {
          const href = safeHref(String(t.href ?? ''));
          const label = inline(t.tokens);
          return href ? (
            <a key={key()} href={href} target="_blank" rel="noreferrer noopener">
              {label}
            </a>
          ) : (
            <span key={key()}>{label}</span>
          );
        }
        case 'image':
          return image(String(t.href ?? ''), String(t.text ?? ''), null, false);
        case 'html':
          return html(t.raw, false);
        default:
          return plain(t.raw ?? '');
      }
    });

  const blocks = (tokens: Token[]): ReactNode[] =>
    tokens.map((token): ReactNode => {
      const t = token as Tokens.Generic;
      switch (t.type) {
        case 'space':
        case 'def':
          return null;
        case 'heading': {
          const text = plain(String(t.text ?? '')).replace(/[*_`]/g, '');
          if (t.depth === 1 && title === null) {
            title = text;
            return null;
          }
          const depth = Math.min(Math.max(Number(t.depth), 2), 4);
          const id = slugify(text, usedSlugs);
          headings.push({ id, text, depth });
          // The app's own title is the h1 and the chapter title the h2, so sections start at h3.
          return createElement(
            `h${depth + 1}`,
            { key: key(), id, className: `md-heading md-heading--${depth}`, tabIndex: -1 },
            inline(t.tokens),
          );
        }
        case 'paragraph':
          return <p key={key()}>{inline(t.tokens)}</p>;
        case 'text':
          return <span key={key()}>{t.tokens ? inline(t.tokens) : plain(t.text ?? '')}</span>;
        case 'hr':
          return <hr key={key()} />;
        case 'code':
          return (
            <pre key={key()} className="md-code">
              <code>{String(t.text ?? '')}</code>
            </pre>
          );
        case 'blockquote':
          return <blockquote key={key()}>{blocks(t.tokens ?? [])}</blockquote>;
        case 'list': {
          const list = t as Tokens.List;
          const items = list.items.map((item) => <li key={key()}>{blocks(item.tokens)}</li>);
          return list.ordered ? (
            <ol key={key()} start={typeof list.start === 'number' && list.start !== 1 ? list.start : undefined}>
              {items}
            </ol>
          ) : (
            <ul key={key()}>{items}</ul>
          );
        }
        case 'table': {
          const table = t as Tokens.Table;
          const align = (i: number) => table.align[i] ?? undefined;
          return (
            <div key={key()} className="md-table">
              <table>
                <thead>
                  <tr>
                    {table.header.map((cell, i) => (
                      <th key={key()} style={{ textAlign: align(i) }}>
                        {inline(cell.tokens)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={key()}>
                      {row.map((cell, i) => (
                        <td key={key()} style={{ textAlign: align(i) }}>
                          {inline(cell.tokens)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        case 'html': {
          const pieces = html(t.raw, true).filter((piece) => piece !== null);
          if (pieces.length === 0) return null;
          // Images stand alone; if there is stray text too, keep the pieces together.
          return pieces.every((piece) => typeof piece !== 'string') ? (
            pieces
          ) : (
            <div key={key()} className="md-html">
              {pieces}
            </div>
          );
        }
        default:
          return t.raw ? <p key={key()}>{plain(t.raw)}</p> : null;
      }
    });

  const body = blocks(lexer(source));
  return { title, headings, body };
}
