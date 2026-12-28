import {
  argvSuffixCandidatesFromTokens,
  buildNormalizedDenyCandidates,
  effectiveCommandSlice,
  isTaintedCommandSlice,
} from './shell-normalize.ts';

export { stripBinPrefix, unquoteToken } from './shell-normalize.ts';

interface ScanCursor {
  text: string;
  index: number;
}

type Push = (value: string) => void;

const SHELL_C_FLAG_RE =
  /(?:^|[\s/])(?:sh|bash|zsh|dash|ksh|fish)(?:\s+-[a-zA-Z]+)*\s+(?:-[a-zA-Z]*c|--command)\b/;

function splitWithOperators(command: string): Array<{ kind: 'segment' | 'op'; value: string }> {
  const cursor: ScanCursor = { text: command, index: 0 };
  const parts: Array<{ kind: 'segment' | 'op'; value: string }> = [];
  let current = '';
  const flush = (): void => {
    const trimmed = current.trim();
    if (trimmed.length > 0) {
      parts.push({ kind: 'segment', value: trimmed });
    }
    current = '';
  };
  while (cursor.index < cursor.text.length) {
    const chunk = takeQuoted(cursor) ?? takeEscaped(cursor);
    if (chunk !== null) {
      current += chunk;
      continue;
    }
    if (takeClobberRedirect(cursor)) {
      current += '>|';
      continue;
    }
    const op = takeOperator(cursor);
    if (op !== null) {
      flush();
      parts.push({ kind: 'op', value: op });
      continue;
    }
    current += peek(cursor);
    cursor.index += 1;
  }
  flush();
  return parts;
}

export function segmentCommand(command: string): string[] {
  return splitWithOperators(command)
    .filter((part) => part.kind === 'segment')
    .map((part) => part.value);
}

export function extractNested(command: string): string[] {
  const found: string[] = [];
  const push: Push = (value) => {
    const trimmed = value.trim();
    if (trimmed.length > 0 && !found.includes(trimmed)) {
      found.push(trimmed);
    }
  };
  collectSubstitutions(command, push);
  collectBackticks(command, push);
  collectFlagPayloads(command, push);
  return found;
}

export function isTainted(segment: string): boolean {
  if (
    segment.includes('$(') ||
    segment.includes('`') ||
    segment.includes('<(') ||
    segment.includes('>(')
  ) {
    return true;
  }
  if (/\beval\b/.test(segment) || /\bxargs\b/.test(segment) || SHELL_C_FLAG_RE.test(segment)) {
    return true;
  }
  return isTaintedCommandSlice(effectiveCommandSlice(tokenizeArgv(segment)));
}

export function programOf(segment: string): string {
  const token = segment.trim().split(/\s+/)[0] ?? '';
  return token.replace(/^['"]+|['"]+$/g, '');
}

function peek(cursor: ScanCursor): string {
  return cursor.text[cursor.index] ?? '';
}

function takeClobberRedirect(cursor: ScanCursor): boolean {
  if (peek(cursor) === '>' && (cursor.text[cursor.index + 1] ?? '') === '|') {
    cursor.index += 2;
    return true;
  }
  return false;
}

function takeQuoted(cursor: ScanCursor): string | null {
  const quote = peek(cursor);
  if (quote !== '"' && quote !== "'") {
    return null;
  }
  let out = quote;
  cursor.index += 1;
  while (cursor.index < cursor.text.length) {
    const inner = peek(cursor);
    if (inner === quote) {
      cursor.index += 1;
      return out + inner;
    }
    const escaped = quote === '"' ? takeEscaped(cursor) : null;
    if (escaped !== null) {
      out += escaped;
      continue;
    }
    out += inner;
    cursor.index += 1;
  }
  return out;
}

function takeEscaped(cursor: ScanCursor): string | null {
  if (peek(cursor) !== '\\' || cursor.index + 1 >= cursor.text.length) {
    return null;
  }
  const out = `\\${cursor.text[cursor.index + 1] ?? ''}`;
  cursor.index += 2;
  return out;
}

function takeOperator(cursor: ScanCursor): string | null {
  const char = peek(cursor);
  const following = cursor.text[cursor.index + 1] ?? '';
  if (isDoubleOperator(char, following)) {
    cursor.index += 2;
    return char + following;
  }
  if (char === ';' || char === '|' || char === '&' || char === '\n') {
    cursor.index += 1;
    return char === '\n' ? ';' : char;
  }
  return null;
}

function isDoubleOperator(char: string, following: string): boolean {
  return (char === '&' && following === '&') || (char === '|' && following === '|');
}

function takeSingleQuoted(cursor: ScanCursor): string | null {
  if (peek(cursor) !== "'") {
    return null;
  }
  let out = "'";
  cursor.index += 1;
  while (cursor.index < cursor.text.length) {
    const inner = peek(cursor);
    out += inner;
    cursor.index += 1;
    if (inner === "'") {
      return out;
    }
  }
  return out;
}

interface QuoteState {
  inDoubleQuote: boolean;
}

function advanceOutsideSingleQuotes(cursor: ScanCursor, state: QuoteState): boolean {
  if (!state.inDoubleQuote && takeSingleQuoted(cursor) !== null) {
    return true;
  }
  if (peek(cursor) === '"') {
    state.inDoubleQuote = !state.inDoubleQuote;
    cursor.index += 1;
    return true;
  }
  return takeEscaped(cursor) !== null;
}

function collectSubstitutions(command: string, push: Push): void {
  const cursor: ScanCursor = { text: command, index: 0 };
  const state: QuoteState = { inDoubleQuote: false };
  while (cursor.index < cursor.text.length) {
    if (advanceOutsideSingleQuotes(cursor, state)) {
      continue;
    }
    if (peek(cursor) === '$' && (cursor.text[cursor.index + 1] ?? '') === '(') {
      const end = findClosingParen(command, cursor.index + 2);
      if (end === null) {
        return;
      }
      push(command.slice(cursor.index + 2, end));
      cursor.index = end + 1;
      continue;
    }
    cursor.index += 1;
  }
}

function findClosingParen(command: string, start: number): number | null {
  const cursor: ScanCursor = { text: command, index: start };
  let depth = 1;
  while (cursor.index < cursor.text.length) {
    if (takeQuoted(cursor) !== null || takeEscaped(cursor) !== null) {
      continue;
    }
    depth += parenDelta(peek(cursor));
    if (depth === 0) {
      return cursor.index;
    }
    cursor.index += 1;
  }
  return null;
}

function parenDelta(char: string): number {
  if (char === '(') {
    return 1;
  }
  if (char === ')') {
    return -1;
  }
  return 0;
}

function collectBackticks(command: string, push: Push): void {
  const cursor: ScanCursor = { text: command, index: 0 };
  const state: QuoteState = { inDoubleQuote: false };
  while (cursor.index < cursor.text.length) {
    if (advanceOutsideSingleQuotes(cursor, state)) {
      continue;
    }
    if (peek(cursor) !== '`') {
      cursor.index += 1;
      continue;
    }
    const end = findClosingBacktick(command, cursor.index + 1);
    if (end === null) {
      return;
    }
    push(command.slice(cursor.index + 1, end));
    cursor.index = end + 1;
  }
}

function findClosingBacktick(command: string, start: number): number | null {
  const cursor: ScanCursor = { text: command, index: start };
  while (cursor.index < cursor.text.length) {
    if (takeEscaped(cursor) !== null) {
      continue;
    }
    if (peek(cursor) === '`') {
      return cursor.index;
    }
    cursor.index += 1;
  }
  return null;
}

function collectFlagPayloads(command: string, push: Push): void {
  const shellFlag =
    /(?:^|[\s;&|(`])(?:\/(?:usr\/local\/|usr\/)?s?bin\/)?(?:sh|bash|zsh|dash|ksh|fish)(?:\s+-[a-zA-Z]+)*\s+(?:-[a-zA-Z]*c|--command)\s+("[^"]*"|'[^']*'|\S+)/g;
  const evalFlag = /\beval\s+("[^"]*"|'[^']*'|\S+)/g;
  const xargsFlag = /\bxargs\s+([^;&|]+)/g;
  for (const pattern of [shellFlag, evalFlag, xargsFlag]) {
    pattern.lastIndex = 0;
    let match = pattern.exec(command);
    while (match !== null) {
      push(stripQuotes((match[1] ?? '').trim()));
      match = pattern.exec(command);
    }
  }
}

function stripQuotes(value: string): string {
  if (value.length >= 2) {
    const first = value[0] ?? '';
    const last = value[value.length - 1] ?? '';
    if ((first === '"' || first === "'") && first === last) {
      return value.slice(1, -1);
    }
  }
  return value;
}

export function tokenizeArgv(segment: string): string[] {
  const cursor: ScanCursor = { text: segment, index: 0 };
  const tokens: string[] = [];
  let current = '';
  let started = false;
  const flush = (): void => {
    if (started) {
      tokens.push(current);
    }
    current = '';
    started = false;
  };
  while (cursor.index < cursor.text.length) {
    const quoted = takeQuoted(cursor);
    if (quoted !== null) {
      current += quoted;
      started = true;
      continue;
    }
    const escaped = takeEscaped(cursor);
    if (escaped !== null) {
      current += escaped;
      started = true;
      continue;
    }
    if (/\s/.test(peek(cursor))) {
      flush();
      cursor.index += 1;
      continue;
    }
    current += peek(cursor);
    started = true;
    cursor.index += 1;
  }
  flush();
  return tokens;
}

export function argvSuffixCandidates(segment: string): string[] {
  return argvSuffixCandidatesFromTokens(tokenizeArgv(segment));
}

export function normalizedDenyCandidates(
  command: string,
  segments: readonly string[],
  nested: readonly string[],
): string[] {
  return buildNormalizedDenyCandidates(command, segments, nested, {
    tokenize: tokenizeArgv,
    segment: segmentCommand,
    splitWithOperators,
  });
}
