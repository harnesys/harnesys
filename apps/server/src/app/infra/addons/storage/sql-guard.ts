import { AddonException } from '../../../domain/addons/errors.ts';
import { lexSqlStatements, type SqlToken } from './sql-lexer.ts';

export const ADDON_DB_ALLOWED_PRAGMAS = ['user_version', 'foreign_keys'] as const;

export type { SqlToken, SqlTokenKind } from './sql-lexer.ts';

const ALLOWED_PRAGMAS = new Set<string>(ADDON_DB_ALLOWED_PRAGMAS);

const ALLOWED_STATEMENT_HEADS = new Set<string>([
  'select',
  'values',
  'with',
  'insert',
  'replace',
  'update',
  'delete',
  'create',
  'alter',
  'drop',
  'begin',
  'commit',
  'end',
  'rollback',
  'savepoint',
  'release',
]);

const FROM_CLOSING_KEYWORDS = new Set<string>([
  'where',
  'group',
  'having',
  'window',
  'order',
  'limit',
  'union',
  'intersect',
  'except',
  'set',
  'values',
  'select',
  'returning',
]);

const SUBQUERY_START_KEYWORDS = new Set<string>(['select', 'with', 'values']);

export function tokenizeAddonSqlStatements(sql: string): SqlToken[][] {
  return lexSqlStatements(sql);
}

export function assertAddonSqlAllowed(sql: string): void {
  const statements = lexSqlStatements(sql);
  for (const statement of statements) {
    assertStatementAllowed(statement, true);
  }
}

export function isAddonSqlAllowed(sql: string): boolean {
  try {
    assertAddonSqlAllowed(sql);
    return true;
  } catch {
    return false;
  }
}

function deniedSql(message: string): AddonException {
  return new AddonException('permission_denied', 403, message);
}

function assertStatementAllowed(tokens: readonly SqlToken[], allowExplain: boolean): void {
  assertSafeTokens(tokens);
  const first = tokens[0];
  if (first?.kind !== 'word') {
    throw deniedSql('SQL statement must start with an allowed keyword');
  }
  const head = first.value.toLowerCase();
  if (head === 'pragma') {
    assertPragmaAllowed(tokens);
    return;
  }
  if (head === 'vacuum') {
    assertVacuumAllowed(tokens);
    return;
  }
  if (head === 'explain') {
    if (!allowExplain) {
      throw deniedSql('nested EXPLAIN statements are not allowed for addon databases');
    }
    assertExplainAllowed(tokens);
    return;
  }
  if (ALLOWED_STATEMENT_HEADS.has(head)) {
    return;
  }
  throw deniedSql(`${first.value.toUpperCase()} statements are not allowed for addon databases`);
}

function assertPragmaAllowed(tokens: readonly SqlToken[]): void {
  if (tokens.length < 2) {
    throw deniedSql('PRAGMA statement is not allowed for addon databases');
  }
  if (tokens.length >= 3 && tokens[2]?.kind === 'punct' && tokens[2].value === '.') {
    throw deniedSql('schema-qualified PRAGMA statements are not allowed for addon databases');
  }
  const target = tokens[1];
  if (tokens.length !== 2) {
    throw deniedSql(
      `PRAGMA ${target?.value ?? ''} writes or arguments are not allowed for addon databases`,
    );
  }
  if (target?.kind !== 'word') {
    throw deniedSql('quoted PRAGMA statements are not allowed for addon databases');
  }
  const name = target.value.toLowerCase();
  if (!ALLOWED_PRAGMAS.has(name)) {
    throw deniedSql(`PRAGMA ${name} is not in the addon database whitelist`);
  }
}

function assertVacuumAllowed(tokens: readonly SqlToken[]): void {
  if (tokens.length !== 1) {
    throw deniedSql('VACUUM with arguments is not allowed for addon databases');
  }
}

function assertExplainAllowed(tokens: readonly SqlToken[]): void {
  let offset = 1;
  if (
    tokens[1]?.kind === 'word' &&
    tokens[1].value.toLowerCase() === 'query' &&
    tokens[2]?.kind === 'word' &&
    tokens[2].value.toLowerCase() === 'plan'
  ) {
    offset = 3;
  }
  const inner = tokens.slice(offset);
  if (inner.length === 0) {
    throw deniedSql('EXPLAIN requires an allowed target statement');
  }
  assertStatementAllowed(inner, false);
}

function assertSafeTokens(tokens: readonly SqlToken[]): void {
  const fromStack: boolean[] = [false];
  let prevNonOpenParen: SqlToken | null = null;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    const next = tokens[i + 1] ?? null;
    const inFrom = fromStack[fromStack.length - 1] ?? false;
    assertTokenSafe(token, prevNonOpenParen, next, inFrom);
    updateFromState(fromStack, token, prevNonOpenParen, next);
    if (!(token.kind === 'punct' && token.value === '(')) {
      prevNonOpenParen = token;
    }
  }
}

function assertTokenSafe(
  token: SqlToken,
  prevNonOpenParen: SqlToken | null,
  next: SqlToken | null,
  inFrom: boolean,
): void {
  const lower = token.value.toLowerCase();
  if (token.kind === 'word') {
    if (lower === 'attach') {
      throw deniedSql('ATTACH is not allowed for addon databases');
    }
    if (lower === 'detach') {
      throw deniedSql('DETACH is not allowed for addon databases');
    }
    assertNotForbiddenSymbol(token.value, lower);
    return;
  }
  if (token.kind === 'identifier') {
    assertNotForbiddenSymbol(token.value, lower);
    return;
  }
  if (token.kind === 'string' && lower.startsWith('pragma_')) {
    const isCall = next?.kind === 'punct' && next.value === '(';
    if (isCall || isTableReferencePrefix(prevNonOpenParen, inFrom)) {
      throw deniedSql(`${token.value} is not allowed for addon databases`);
    }
  }
}

function assertNotForbiddenSymbol(raw: string, lower: string): void {
  if (lower === 'load_extension') {
    throw deniedSql('load_extension is not allowed for addon databases');
  }
  if (lower.startsWith('pragma_')) {
    throw deniedSql(`${raw} is not allowed for addon databases`);
  }
}

function updateFromState(
  fromStack: boolean[],
  token: SqlToken,
  prevNonOpenParen: SqlToken | null,
  next: SqlToken | null,
): void {
  if (token.kind === 'punct' && token.value === '(') {
    const inFrom = fromStack[fromStack.length - 1] ?? false;
    const startsSubquery =
      next?.kind === 'word' && SUBQUERY_START_KEYWORDS.has(next.value.toLowerCase());
    fromStack.push(isTableReferencePrefix(prevNonOpenParen, inFrom) && !startsSubquery);
    return;
  }
  if (token.kind === 'punct' && token.value === ')') {
    if (fromStack.length > 1) {
      fromStack.pop();
    }
    return;
  }
  if (token.kind !== 'word') {
    return;
  }
  const lower = token.value.toLowerCase();
  if (lower === 'from' || lower === 'join') {
    fromStack[fromStack.length - 1] = true;
  } else if (FROM_CLOSING_KEYWORDS.has(lower)) {
    fromStack[fromStack.length - 1] = false;
  }
}

function isTableReferencePrefix(prev: SqlToken | null, inFrom: boolean): boolean {
  if (!prev) {
    return false;
  }
  if (prev.kind === 'punct') {
    return prev.value === '.' || (prev.value === ',' && inFrom);
  }
  if (prev.kind === 'word') {
    const lower = prev.value.toLowerCase();
    return lower === 'from' || lower === 'join';
  }
  return false;
}
