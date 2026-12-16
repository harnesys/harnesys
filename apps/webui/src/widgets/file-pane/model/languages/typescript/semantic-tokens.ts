import type * as monacoNs from 'monaco-editor';
import type { Monaco } from '@/shared/lib/monaco';
import type { LanguageSemanticTokensSupport } from '../types';

type SemanticTokenKind = 'tag' | 'function';
type TokenizedToken = ReturnType<typeof monacoNs.editor.tokenize>[number][number];

interface LineSpan {
  start: number;
  length: number;
}

interface SemanticSpan extends LineSpan {
  lineNumber: number;
  kind: SemanticTokenKind;
}

const TAG_NAME_RE = /<\/?[A-Za-z][\w:.-]*/g;
const FRAGMENT_CLOSE_RE = /<\/(?=[\s>])/g;
const OPENERS = new Set(['(', ')', '{', '}', '[', ']', ';', ',', ':', '?', '&', '|', '=', '>']);
const TAIL_LIMIT = 64;
const IDENTIFIER_TYPES = new Set(['identifier', 'type.identifier']);
const GENERIC_ALLOWED_RE = /[A-Za-z0-9_$.,\s[\]{}|&?:'"()-]/;
const TOKEN_TYPE_INDEX: Record<SemanticTokenKind, number> = { tag: 0, function: 1 };

function opensJsx(prefix: string): boolean {
  const trimmed = prefix.replace(/\s+$/, '');
  if (trimmed === '') {
    return true;
  }
  if (OPENERS.has(trimmed.slice(-1))) {
    return true;
  }
  return /(^|[^\w$])return$/.test(trimmed);
}

function findSelfClose(text: string, from: number): number {
  let inString: string | null = null;
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === '\\') {
        i += 1;
      } else if (char === inString) {
        inString = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = char;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && char === '>') {
      return text[i - 1] === '/' ? i - 1 : -1;
    }
  }
  return -1;
}

function collectLineSpans(text: string, tail: string): LineSpan[] {
  const spans: LineSpan[] = [];
  for (const match of text.matchAll(TAG_NAME_RE)) {
    const raw = match[0];
    const closing = raw.startsWith('</');
    if (closing || opensJsx(tail + text.slice(0, match.index))) {
      spans.push({ start: match.index, length: raw.length });
      if (!closing) {
        const close = findSelfClose(text, match.index + raw.length);
        if (close >= 0) {
          spans.push({ start: close, length: 2 });
        }
      }
    }
  }
  for (const match of text.matchAll(FRAGMENT_CLOSE_RE)) {
    spans.push({ start: match.index, length: 2 });
  }
  return spans;
}

function collectTagSpans(model: monacoNs.editor.ITextModel): SemanticSpan[] {
  const path = model.uri.path.toLowerCase();
  if (!path.endsWith('.tsx') && !path.endsWith('.jsx')) {
    return [];
  }
  const out: SemanticSpan[] = [];
  let tail = '';
  const lineCount = model.getLineCount();
  for (let lineNumber = 1; lineNumber <= lineCount; lineNumber += 1) {
    const text = model.getLineContent(lineNumber);
    const spans = collectLineSpans(text, tail).sort((a, b) => a.start - b.start);
    let lastEnd = -1;
    for (const span of spans) {
      if (span.start < lastEnd) {
        continue;
      }
      lastEnd = span.start + span.length;
      out.push({ lineNumber, start: span.start, length: span.length, kind: 'tag' });
    }
    tail = (tail + text).slice(-TAIL_LIMIT);
  }
  return out;
}

function normalizeTokenType(type: string): string {
  if (type.endsWith('.ts') || type.endsWith('.js')) {
    return type.slice(0, -3);
  }
  return type;
}

function skipSpaces(line: string, from: number): number {
  let index = from;
  while (line[index] === ' ' || line[index] === '\t') {
    index += 1;
  }
  return index;
}

function isCallAt(line: string, from: number): boolean {
  let index = skipSpaces(line, from);
  if (line[index] === '(') {
    return true;
  }
  if (line[index] !== '<') {
    return false;
  }
  let depth = 0;
  const limit = Math.min(line.length, index + 160);
  for (let i = index; i < limit; i += 1) {
    const char = line[i];
    if (char === '<') {
      depth += 1;
      continue;
    }
    if (char === '>') {
      depth -= 1;
      if (depth === 0) {
        index = skipSpaces(line, i + 1);
        return line[index] === '(';
      }
      continue;
    }
    if (!GENERIC_ALLOWED_RE.test(char ?? '')) {
      return false;
    }
  }
  return false;
}

function collectFunctionSpans(
  lineNumber: number,
  line: string,
  tokens: TokenizedToken[],
  out: SemanticSpan[],
): void {
  let previousType = '';
  let previousText = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    const start = token.offset;
    const rawEnd = i + 1 < tokens.length ? (tokens[i + 1]?.offset ?? line.length) : line.length;
    const end = Math.min(rawEnd, line.length);
    if (end <= start) {
      continue;
    }
    const type = normalizeTokenType(token.type);
    const text = line.slice(start, end);
    if (IDENTIFIER_TYPES.has(type)) {
      if (isCallAt(line, end) && !(previousType === 'keyword' && previousText === 'new')) {
        out.push({ lineNumber, start, length: end - start, kind: 'function' });
      }
    }
    if (type !== '' && type !== 'comment' && type !== 'comment.doc') {
      previousType = type;
      previousText = text;
    }
  }
}

function kindOrder(left: SemanticSpan, right: SemanticSpan): number {
  if (left.kind === right.kind) {
    return 0;
  }
  return left.kind === 'tag' ? -1 : 1;
}

function buildTsSemanticTokens(model: monacoNs.editor.ITextModel, monaco: Monaco): Uint32Array {
  const spans = collectTagSpans(model);
  const lineCount = model.getLineCount();
  const tokenized = monaco.editor.tokenize(model.getValue(), model.getLanguageId());
  for (let lineNumber = 1; lineNumber <= lineCount; lineNumber += 1) {
    const tokens = tokenized[lineNumber - 1];
    if (!tokens) {
      continue;
    }
    collectFunctionSpans(lineNumber, model.getLineContent(lineNumber), tokens, spans);
  }
  spans.sort(
    (left, right) =>
      left.lineNumber - right.lineNumber || left.start - right.start || kindOrder(left, right),
  );
  const data: number[] = [];
  let previousLine = 0;
  let previousStart = 0;
  let previousEndLine = 0;
  let previousEnd = -1;
  for (const span of spans) {
    if (span.lineNumber === previousEndLine && span.start < previousEnd) {
      continue;
    }
    const lineIndex = span.lineNumber - 1;
    data.push(
      lineIndex - previousLine,
      lineIndex === previousLine ? span.start - previousStart : span.start,
      span.length,
      TOKEN_TYPE_INDEX[span.kind],
      0,
    );
    previousLine = lineIndex;
    previousStart = span.start;
    previousEndLine = span.lineNumber;
    previousEnd = span.start + span.length;
  }
  return new Uint32Array(data);
}

export const tsSemanticTokens: LanguageSemanticTokensSupport = {
  tokenTypes: ['tag', 'function'],
  provide: (monaco, model) => buildTsSemanticTokens(model, monaco),
};
