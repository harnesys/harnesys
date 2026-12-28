// Strict allowlist HTML sanitizer for mammoth-rendered DOCX output.
// Runs inside the sandboxed viewer iframe and in unit tests with zero external dependencies.

import {
  decodeHtmlEntities,
  escapeHtmlAttr,
  escapeHtmlText,
  sanitizeHref,
  sanitizeImageSrc,
} from './sanitize-url.ts';

export { sanitizeHref, sanitizeImageSrc } from './sanitize-url.ts';

const ALLOWED_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'sub',
  'sup',
  'small',
  'mark',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'colgroup',
  'col',
  'caption',
  'a',
  'img',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'col']);

// Elements whose entire inner content must be discarded, not merely unwrapped.
const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'template',
  'noscript',
  'head',
  'meta',
  'link',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'audio',
  'video',
  'source',
  'track',
]);

const ALLOWED_ATTRS: Record<string, ReadonlySet<string>> = {
  a: new Set(['href', 'title', 'id']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan']),
  ol: new Set(['start', 'type']),
  li: new Set(['id']),
  p: new Set(['id']),
  sup: new Set(['id']),
  h1: new Set(['id']),
  h2: new Set(['id']),
  h3: new Set(['id']),
  h4: new Set(['id']),
  h5: new Set(['id']),
  h6: new Set(['id']),
};

const SAFE_ID_RE = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/;
const SAFE_OL_TYPES = new Set(['1', 'a', 'A', 'i', 'I']);

interface ParsedAttr {
  name: string;
  value: string;
}

function skipMatching(raw: string, start: number, pattern: RegExp): number {
  let i = start;
  while (i < raw.length && pattern.test(raw[i] ?? '')) {
    i += 1;
  }
  return i;
}

function readAttrValue(raw: string, start: number): { value: string; next: number } {
  const quote = raw[start];
  if (quote === '"' || quote === "'") {
    const end = raw.indexOf(quote, start + 1);
    return end === -1
      ? { value: raw.slice(start + 1), next: raw.length }
      : { value: raw.slice(start + 1, end), next: end + 1 };
  }
  const end = skipMatching(raw, start, /[^\s>]/);
  return { value: raw.slice(start, end), next: end };
}

function parseAttributes(raw: string): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  let i = 0;
  while (i < raw.length) {
    i = skipMatching(raw, i, /[\s/]/);
    if (i >= raw.length) {
      break;
    }
    const nameEnd = skipMatching(raw, i, /[^\s=/>]/);
    const name = raw.slice(i, nameEnd).toLowerCase();
    i = skipMatching(raw, nameEnd, /\s/);
    let value = '';
    if (raw[i] === '=') {
      i = skipMatching(raw, i + 1, /\s/);
      const parsed = readAttrValue(raw, i);
      value = parsed.value;
      i = parsed.next;
    }
    if (name.length > 0) {
      attrs.push({ name, value });
    }
  }
  return attrs;
}

function parseBoundedInt(value: string, min: number, max: number): string | null {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= min && n <= max ? String(n) : null;
}

function sanitizeAttribute(tag: string, name: string, rawValue: string): string | null {
  if (!ALLOWED_ATTRS[tag]?.has(name)) {
    return null;
  }
  if (name === 'href') {
    return sanitizeHref(rawValue);
  }
  if (name === 'src') {
    return sanitizeImageSrc(rawValue);
  }
  const decoded = decodeHtmlEntities(rawValue).trim();
  if (name === 'id') {
    return SAFE_ID_RE.test(decoded) ? decoded : null;
  }
  if (name === 'colspan' || name === 'rowspan') {
    return parseBoundedInt(decoded, 1, 1000);
  }
  if (name === 'width' || name === 'height') {
    return parseBoundedInt(decoded, 1, 10000);
  }
  if (name === 'start') {
    return parseBoundedInt(decoded, 0, 100000);
  }
  if (name === 'type') {
    return SAFE_OL_TYPES.has(decoded) ? decoded : null;
  }
  return decoded;
}

function renderOpenTag(tagName: string, attrSlice: string): string {
  const safeAttrs: string[] = [];
  const seen = new Set<string>();
  let hasExternalHref = false;
  for (const attr of parseAttributes(attrSlice)) {
    if (seen.has(attr.name)) {
      continue;
    }
    const clean = sanitizeAttribute(tagName, attr.name, attr.value);
    if (clean === null) {
      continue;
    }
    seen.add(attr.name);
    if (tagName === 'a' && attr.name === 'href' && /^https?:\/\//i.test(clean)) {
      hasExternalHref = true;
    }
    safeAttrs.push(`${attr.name}="${escapeHtmlAttr(clean)}"`);
  }
  if (hasExternalHref) {
    safeAttrs.push('target="_blank"', 'rel="noopener noreferrer"');
  }
  return safeAttrs.length > 0 ? `<${tagName} ${safeAttrs.join(' ')}>` : `<${tagName}>`;
}

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function skipSpecialMarkup(html: string, lt: number): number | null {
  if (html.startsWith('<!--', lt)) {
    const end = html.indexOf('-->', lt + 4);
    return end === -1 ? html.length : end + 3;
  }
  if (html[lt + 1] === '!' || html[lt + 1] === '?') {
    const end = html.indexOf('>', lt + 2);
    return end === -1 ? html.length : end + 1;
  }
  return null;
}

function processClosingTag(tagName: string, dropStack: string[], out: string[]): void {
  if (dropStack.length > 0) {
    const topIndex = dropStack.lastIndexOf(tagName);
    if (topIndex !== -1) {
      dropStack.length = topIndex;
    }
    return;
  }
  if (ALLOWED_TAGS.has(tagName) && !VOID_TAGS.has(tagName)) {
    out.push(`</${tagName}>`);
  }
}

function processOpeningTag(
  tagName: string,
  nameLen: number,
  body: string,
  dropStack: string[],
  out: string[],
): void {
  const selfClosing = body.endsWith('/');
  if (DROP_CONTENT_TAGS.has(tagName)) {
    if (!selfClosing && !VOID_TAGS.has(tagName)) {
      dropStack.push(tagName);
    }
    return;
  }
  if (dropStack.length > 0 || !ALLOWED_TAGS.has(tagName)) {
    return;
  }
  const attrSlice = body.slice(nameLen, selfClosing ? body.length - 1 : body.length);
  out.push(renderOpenTag(tagName, attrSlice));
}

function processTag(rawTag: string, dropStack: string[], out: string[]): void {
  const isClosing = rawTag.startsWith('/');
  const body = isClosing ? rawTag.slice(1).trim() : rawTag;
  const nameMatch = /^[A-Za-z][A-Za-z0-9:-]*/.exec(body);
  if (nameMatch === null) {
    return;
  }
  const tagName = nameMatch[0].toLowerCase();
  if (isClosing) {
    processClosingTag(tagName, dropStack, out);
  } else {
    processOpeningTag(tagName, nameMatch[0].length, body, dropStack, out);
  }
}

function pushText(slice: string, dropStack: readonly string[], out: string[]): void {
  if (dropStack.length === 0 && slice.length > 0) {
    out.push(escapeHtmlText(decodeHtmlEntities(slice)));
  }
}

export function sanitizeDocxHtml(html: string): string {
  const out: string[] = [];
  const dropStack: string[] = [];
  let cursor = 0;

  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor);
    if (lt === -1) {
      pushText(html.slice(cursor), dropStack, out);
      break;
    }
    pushText(html.slice(cursor, lt), dropStack, out);
    const skipped = skipSpecialMarkup(html, lt);
    if (skipped !== null) {
      cursor = skipped;
      continue;
    }
    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) {
      if (dropStack.length === 0) {
        out.push(escapeHtmlText(html.slice(lt)));
      }
      break;
    }
    const rawTag = html.slice(lt + 1, gt).trim();
    cursor = gt + 1;
    if (rawTag.length > 0) {
      processTag(rawTag, dropStack, out);
    }
  }

  return out.join('');
}
