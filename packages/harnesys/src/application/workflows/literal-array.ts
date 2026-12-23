const MAX_LITERAL_DEPTH = 64;

interface LiteralParserState {
  source: string;
  index: number;
}

function skipWhitespace(state: LiteralParserState): void {
  while (state.index < state.source.length && /\s/.test(state.source[state.index] ?? '')) {
    state.index += 1;
  }
}

function parseQuotedString(state: LiteralParserState): boolean {
  const quote = state.source[state.index];
  if (quote !== "'" && quote !== '"' && quote !== '`') {
    return false;
  }
  state.index += 1;
  while (state.index < state.source.length) {
    const char = state.source[state.index];
    state.index += 1;
    if (char === '\\') {
      if (state.index >= state.source.length) {
        return false;
      }
      state.index += 1;
      continue;
    }
    if (char === quote) {
      return true;
    }
    if (quote === '`' && char === '$' && state.source[state.index] === '{') {
      return false;
    }
    if (quote !== '`' && (char === '\n' || char === '\r')) {
      return false;
    }
  }
  return false;
}

function parseNumber(state: LiteralParserState): boolean {
  const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(
    state.source.slice(state.index),
  );
  if (match === null) {
    return false;
  }
  state.index += match[0].length;
  return true;
}

function parseIdentifierLiteral(state: LiteralParserState): boolean {
  const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(state.source.slice(state.index));
  if (match === null) {
    return false;
  }
  if (
    match[0] !== 'true' &&
    match[0] !== 'false' &&
    match[0] !== 'null' &&
    match[0] !== 'undefined'
  ) {
    return false;
  }
  state.index += match[0].length;
  return true;
}

function parseObjectLiteral(state: LiteralParserState, depth: number): boolean {
  if (depth > MAX_LITERAL_DEPTH || state.source[state.index] !== '{') {
    return false;
  }
  state.index += 1;
  skipWhitespace(state);
  if (state.source[state.index] === '}') {
    state.index += 1;
    return true;
  }
  for (;;) {
    skipWhitespace(state);
    const char = state.source[state.index];
    if (char === "'" || char === '"' || char === '`') {
      if (!parseQuotedString(state)) {
        return false;
      }
    } else if (!parseIdentifierLiteral(state)) {
      // Object keys may be any identifier, not only keyword literals.
      const keyMatch = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(state.source.slice(state.index));
      if (keyMatch === null) {
        return false;
      }
      state.index += keyMatch[0].length;
    }
    skipWhitespace(state);
    if (state.source[state.index] !== ':') {
      return false;
    }
    state.index += 1;
    if (!parseLiteralValue(state, depth + 1)) {
      return false;
    }
    skipWhitespace(state);
    const separator = state.source[state.index];
    if (separator === ',') {
      state.index += 1;
      skipWhitespace(state);
      if (state.source[state.index] === '}') {
        state.index += 1;
        return true;
      }
      continue;
    }
    if (separator === '}') {
      state.index += 1;
      return true;
    }
    return false;
  }
}

function parseArrayLiteral(state: LiteralParserState, depth: number): number | null {
  if (depth > MAX_LITERAL_DEPTH || state.source[state.index] !== '[') {
    return null;
  }
  state.index += 1;
  skipWhitespace(state);
  if (state.source[state.index] === ']') {
    state.index += 1;
    return 0;
  }
  let count = 0;
  for (;;) {
    if (!parseLiteralValue(state, depth + 1)) {
      return null;
    }
    count += 1;
    skipWhitespace(state);
    const separator = state.source[state.index];
    if (separator === ',') {
      state.index += 1;
      skipWhitespace(state);
      if (state.source[state.index] === ']') {
        state.index += 1;
        return count;
      }
      continue;
    }
    if (separator === ']') {
      state.index += 1;
      return count;
    }
    return null;
  }
}

function parseLiteralValue(state: LiteralParserState, depth: number): boolean {
  if (depth > MAX_LITERAL_DEPTH) {
    return false;
  }
  skipWhitespace(state);
  const char = state.source[state.index];
  if (char === undefined) {
    return false;
  }
  if (char === '[') {
    return parseArrayLiteral(state, depth) !== null;
  }
  if (char === '{') {
    return parseObjectLiteral(state, depth);
  }
  if (char === "'" || char === '"' || char === '`') {
    return parseQuotedString(state);
  }
  if (char === '-' || (char >= '0' && char <= '9')) {
    return parseNumber(state);
  }
  return parseIdentifierLiteral(state);
}

/**
 * Returns the exact element count of a literal array expression such as
 * `[1, 2, 3]` or `['a', 'b']`; returns null for any non-literal or
 * non-array expression so callers fall back to dynamic fan-out estimation.
 */
export function parseLiteralArrayLength(source: string): number | null {
  const state: LiteralParserState = { source, index: 0 };
  skipWhitespace(state);
  if (state.source[state.index] !== '[') {
    return null;
  }
  const count = parseArrayLiteral(state, 0);
  if (count === null) {
    return null;
  }
  skipWhitespace(state);
  return state.index === state.source.length ? count : null;
}
