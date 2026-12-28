import { AddonException } from '../../../domain/addons/errors.ts';

export type SqlTokenKind =
  | 'word'
  | 'identifier'
  | 'string'
  | 'blob'
  | 'number'
  | 'param'
  | 'punct'
  | 'semicolon';

export interface SqlToken {
  kind: SqlTokenKind;
  value: string;
}

interface ScanResult {
  token: SqlToken;
  nextIndex: number;
}

function lexError(message: string): AddonException {
  return new AddonException('permission_denied', 403, message);
}

export function lexSqlStatements(sql: string): SqlToken[][] {
  return splitTokenStatements(lexSql(sql));
}

function splitTokenStatements(tokens: readonly SqlToken[]): SqlToken[][] {
  const statements: SqlToken[][] = [];
  let current: SqlToken[] = [];
  for (const token of tokens) {
    if (token.kind === 'semicolon') {
      if (current.length > 0) {
        statements.push(current);
        current = [];
      }
      continue;
    }
    current.push(token);
  }
  if (current.length > 0) {
    statements.push(current);
  }
  return statements;
}

function lexSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let index = 0;
  while (index < sql.length) {
    const ch = sql[index] ?? '';
    if (ch === '\0') {
      throw lexError('NUL bytes are not allowed in SQL statements');
    }
    if (isWhitespace(ch)) {
      index += 1;
      continue;
    }
    const skipped = skipComment(sql, index);
    if (skipped !== null) {
      index = skipped;
      continue;
    }
    const scanned = scanNextToken(sql, index);
    tokens.push(scanned.token);
    index = scanned.nextIndex;
  }
  return tokens;
}

function skipComment(sql: string, index: number): number | null {
  const ch = sql[index];
  const next = sql[index + 1];
  if (ch === '-' && next === '-') {
    let cursor = index + 2;
    while (cursor < sql.length && sql[cursor] !== '\n') {
      cursor += 1;
    }
    return cursor < sql.length ? cursor + 1 : cursor;
  }
  if (ch === '/' && next === '*') {
    // SQLite block comments do not nest; they close at the first */.
    const closeAt = sql.indexOf('*/', index + 2);
    if (closeAt === -1) {
      throw lexError('unterminated SQL block comment');
    }
    return closeAt + 2;
  }
  return null;
}

function scanNextToken(sql: string, index: number): ScanResult {
  const ch = sql[index] ?? '';
  const next = sql[index + 1] ?? '';
  if (ch === ';') {
    return { token: { kind: 'semicolon', value: ';' }, nextIndex: index + 1 };
  }
  if ((ch === 'x' || ch === 'X') && next === "'") {
    const quoted = readQuoted(sql, index + 1, "'");
    return { token: { kind: 'blob', value: quoted.value }, nextIndex: quoted.nextIndex };
  }
  if (ch === "'") {
    const quoted = readQuoted(sql, index, "'");
    return { token: { kind: 'string', value: quoted.value }, nextIndex: quoted.nextIndex };
  }
  if (ch === '"' || ch === '`') {
    const quoted = readQuoted(sql, index, ch);
    return { token: { kind: 'identifier', value: quoted.value }, nextIndex: quoted.nextIndex };
  }
  if (ch === '[') {
    return readBracketIdentifier(sql, index);
  }
  return scanUnquotedToken(sql, index, ch, next);
}

function scanUnquotedToken(sql: string, index: number, ch: string, next: string): ScanResult {
  if (ch === '?') {
    return readQuestionParam(sql, index);
  }
  if ((ch === ':' || ch === '@' || ch === '$') && next !== '' && isIdContinue(next)) {
    return readNamedParam(sql, index);
  }
  if (isDigit(ch) || (ch === '.' && isDigit(next))) {
    return readNumber(sql, index);
  }
  if (isIdStart(ch)) {
    return readWord(sql, index);
  }
  return { token: { kind: 'punct', value: ch }, nextIndex: index + 1 };
}

function readQuoted(
  sql: string,
  start: number,
  quote: string,
): { value: string; nextIndex: number } {
  let value = '';
  let index = start + 1;
  while (index < sql.length) {
    const ch = sql[index] ?? '';
    if (ch === '\0') {
      throw lexError('NUL bytes are not allowed in SQL statements');
    }
    if (ch !== quote) {
      value += ch;
      index += 1;
      continue;
    }
    if (sql[index + 1] === quote) {
      value += quote;
      index += 2;
      continue;
    }
    return { value, nextIndex: index + 1 };
  }
  throw lexError('unterminated SQL quoted literal or identifier');
}

function readBracketIdentifier(sql: string, start: number): ScanResult {
  const closeAt = sql.indexOf(']', start + 1);
  if (closeAt === -1) {
    throw lexError('unterminated SQL bracket identifier');
  }
  const value = sql.slice(start + 1, closeAt);
  if (value.includes('\0')) {
    throw lexError('NUL bytes are not allowed in SQL statements');
  }
  return { token: { kind: 'identifier', value }, nextIndex: closeAt + 1 };
}

function readQuestionParam(sql: string, start: number): ScanResult {
  const end = consumeWhile(sql, start + 1, isDigit);
  return { token: { kind: 'param', value: sql.slice(start, end) }, nextIndex: end };
}

function readNamedParam(sql: string, start: number): ScanResult {
  const end = consumeWhile(sql, start + 1, isIdContinue);
  return { token: { kind: 'param', value: sql.slice(start, end) }, nextIndex: end };
}

function readWord(sql: string, start: number): ScanResult {
  const end = consumeWhile(sql, start + 1, isIdContinue);
  return { token: { kind: 'word', value: sql.slice(start, end) }, nextIndex: end };
}

function readNumber(sql: string, start: number): ScanResult {
  if (sql[start] === '0' && (sql[start + 1] === 'x' || sql[start + 1] === 'X')) {
    const end = consumeWhile(sql, start + 2, isHexDigit);
    return { token: { kind: 'number', value: sql.slice(start, end) }, nextIndex: end };
  }
  let end = consumeWhile(sql, start, isDigit);
  if (sql[end] === '.') {
    end = consumeWhile(sql, end + 1, isDigit);
  }
  if (sql[end] === 'e' || sql[end] === 'E') {
    end = readExponent(sql, end);
  }
  return { token: { kind: 'number', value: sql.slice(start, end) }, nextIndex: end };
}

function readExponent(sql: string, eIndex: number): number {
  let cursor = eIndex + 1;
  if (sql[cursor] === '+' || sql[cursor] === '-') {
    cursor += 1;
  }
  if (!isDigit(sql[cursor] ?? '')) {
    return eIndex;
  }
  return consumeWhile(sql, cursor, isDigit);
}

function consumeWhile(sql: string, start: number, predicate: (ch: string) => boolean): number {
  let index = start;
  while (index < sql.length && predicate(sql[index] ?? '')) {
    index += 1;
  }
  return index;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isHexDigit(ch: string): boolean {
  return isDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
}

function isIdStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code >= 0x80;
}

function isIdContinue(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return isIdStart(ch) || (code >= 48 && code <= 57) || code === 36;
}
