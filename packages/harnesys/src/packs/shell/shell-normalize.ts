const SHELL_INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const SHELL_WRAPPERS = new Set([
  'sudo',
  'env',
  'command',
  'builtin',
  'exec',
  'nohup',
  'time',
  'xargs',
]);
const SIMPLE_WRAPPERS = new Set(['builtin', 'command', 'exec', 'nohup', 'time']);
const BIN_PREFIX_RE = /^\/(?:usr\/local\/|usr\/)?s?bin\//;
const ENV_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;

export function stripBinPrefix(token: string): string {
  return token.replace(BIN_PREFIX_RE, '');
}

function unquoteDoubleEscape(token: string, index: number): { char: string; advance: number } {
  const next = token[index + 1] ?? '';
  if (next === '"' || next === '\\' || next === '$' || next === '`') {
    return { char: next, advance: 2 };
  }
  return { char: '\\', advance: 1 };
}

function unquoteOutside(
  token: string,
  index: number,
): {
  char: string;
  advance: number;
  quote: '"' | "'" | null;
} {
  const ch = token[index] ?? '';
  if (ch === "'" || ch === '"') {
    return { char: '', advance: 1, quote: ch };
  }
  if (ch === '\\' && index + 1 < token.length) {
    return { char: token[index + 1] ?? '', advance: 2, quote: null };
  }
  return { char: ch, advance: 1, quote: null };
}

export function unquoteToken(token: string): string {
  let out = '';
  let index = 0;
  let quote: '"' | "'" | null = null;
  while (index < token.length) {
    if (quote === null) {
      const step = unquoteOutside(token, index);
      out += step.char;
      quote = step.quote;
      index += step.advance;
      continue;
    }
    const ch = token[index] ?? '';
    if (ch === quote) {
      quote = null;
      index += 1;
      continue;
    }
    if (quote === '"' && ch === '\\' && index + 1 < token.length) {
      const esc = unquoteDoubleEscape(token, index);
      out += esc.char;
      index += esc.advance;
      continue;
    }
    out += ch;
    index += 1;
  }
  return out;
}

export function isWholeQuotedToken(token: string): boolean {
  if (token.length < 2) {
    return false;
  }
  const first = token[0];
  const last = token[token.length - 1];
  if ((first !== '"' && first !== "'") || first !== last) {
    return false;
  }
  return !token.slice(1, -1).includes(first);
}

export function isShellWrapper(token: string | undefined): boolean {
  if (token === undefined) {
    return false;
  }
  return SHELL_WRAPPERS.has(stripBinPrefix(unquoteToken(token)));
}

function skipSimpleWrapperArgs(tokens: readonly string[], start: number): number {
  let index = start;
  while (index < tokens.length && (tokens[index] ?? '').startsWith('-')) {
    index += 1;
  }
  return index;
}

function skipEnvWrapperArgs(tokens: readonly string[], start: number): number {
  let index = start;
  while (index < tokens.length) {
    const arg = unquoteToken(tokens[index] ?? '');
    if (!arg.startsWith('-') && !ENV_ASSIGNMENT_RE.test(arg)) {
      break;
    }
    index += 1;
  }
  return index;
}

export function effectiveCommandSlice(tokens: readonly string[]): string[] {
  let index = 0;
  while (index < tokens.length) {
    const unquoted = unquoteToken(tokens[index] ?? '');
    if (ENV_ASSIGNMENT_RE.test(unquoted)) {
      index += 1;
      continue;
    }
    const base = stripBinPrefix(unquoted);
    if (SIMPLE_WRAPPERS.has(base)) {
      index = skipSimpleWrapperArgs(tokens, index + 1);
      continue;
    }
    if (base === 'env' || base === 'sudo') {
      index = skipEnvWrapperArgs(tokens, index + 1);
      continue;
    }
    break;
  }
  return tokens.slice(index);
}

function hasShellExecFlag(args: readonly string[]): boolean {
  for (const raw of args) {
    const arg = unquoteToken(raw);
    if (arg === '--' || !arg.startsWith('-')) {
      return false;
    }
    if (/^-[a-zA-Z]*c$/.test(arg) || arg === '--command') {
      return true;
    }
  }
  return false;
}

export function isTaintedCommandSlice(cmdSlice: readonly string[]): boolean {
  const headRaw = cmdSlice[0];
  if (headRaw === undefined) {
    return false;
  }
  const head = stripBinPrefix(unquoteToken(headRaw));
  if (head === 'eval' || head === 'xargs' || head === 'source' || head === '.') {
    return true;
  }
  if (SHELL_INTERPRETERS.has(head)) {
    return hasShellExecFlag(cmdSlice.slice(1));
  }
  return false;
}

export function normalizeArgToken(token: string, stripPath: boolean): string {
  const unquoted = unquoteToken(token);
  if (/\s/.test(unquoted)) {
    return token;
  }
  return stripPath ? stripBinPrefix(unquoted) : unquoted;
}

export function normalizeSegmentTokens(tokens: readonly string[]): string[] {
  return tokens.map((token, index) => normalizeArgToken(token, index === 0));
}

function pushUnique(found: string[], value: string): void {
  const trimmed = value.trim();
  if (trimmed.length > 0 && !found.includes(trimmed)) {
    found.push(trimmed);
  }
}

function stripFlagValue(token: string): string {
  return token.startsWith('-') && token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
}

export function argvSuffixCandidatesFromTokens(tokens: readonly string[]): string[] {
  const found: string[] = [];
  for (let start = 0; start < tokens.length; start += 1) {
    pushUnique(found, tokens.slice(start).join(' '));
    pushUnique(found, tokens.slice(start).map(stripFlagValue).join(' '));
  }
  return found;
}

export function collectNormalizedSegmentCandidates(
  found: string[],
  tokens: readonly string[],
): void {
  if (tokens.length === 0) {
    return;
  }
  const normalizedAll = normalizeSegmentTokens(tokens);
  pushUnique(found, normalizedAll.join(' '));
  pushUnique(found, normalizedAll.map(stripFlagValue).join(' '));
  for (let start = 0; start < tokens.length; start += 1) {
    const slice = tokens.slice(start);
    if (
      slice.length === 1 &&
      start > 0 &&
      isWholeQuotedToken(slice[0] ?? '') &&
      !isShellWrapper(tokens[start - 1])
    ) {
      continue;
    }
    const normalizedSlice = slice.map((token, offset) => normalizeArgToken(token, offset === 0));
    pushUnique(found, normalizedSlice.join(' '));
    pushUnique(found, normalizedSlice.map(stripFlagValue).join(' '));
  }
}

export function buildNormalizedDenyCandidates(
  command: string,
  segments: readonly string[],
  nested: readonly string[],
  helpers: {
    tokenize: (segment: string) => string[];
    segment: (cmd: string) => string[];
    splitWithOperators: (cmd: string) => Array<{ kind: 'segment' | 'op'; value: string }>;
  },
): string[] {
  const found: string[] = [];
  const normalizeWhole = (cmd: string): string =>
    helpers
      .splitWithOperators(cmd)
      .map((part) =>
        part.kind === 'op'
          ? part.value
          : normalizeSegmentTokens(helpers.tokenize(part.value)).join(' '),
      )
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  pushUnique(found, normalizeWhole(command));
  for (const segment of segments) {
    collectNormalizedSegmentCandidates(found, helpers.tokenize(segment));
  }
  for (const payload of nested) {
    pushUnique(found, normalizeWhole(payload));
    for (const nestedSeg of helpers.segment(payload)) {
      collectNormalizedSegmentCandidates(found, helpers.tokenize(nestedSeg));
    }
  }
  return found;
}
