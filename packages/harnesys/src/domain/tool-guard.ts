export const TOOL_GUARD_DECISIONS = ['allow', 'deny'] as const;
export type ToolGuardDecision = (typeof TOOL_GUARD_DECISIONS)[number];

export const MAX_TOOL_GUARD_RULES = 100;

/** Declarative tool guard rule: first matching rule for a tool call path decides allow/deny. */
export interface ToolGuardRule {
  /** Stable id used in denial messages and diagnostics. */
  id?: string;
  /** Tool name or glob ("edit_file", "edit_*", "*"). */
  tool: string;
  /** Path glob relative to the agent cwd (or absolute); omitted matches the tool itself. */
  path?: string;
  decision: ToolGuardDecision;
  /** Human-readable reason appended to deny messages. */
  reason?: string;
}

const RULE_FIELDS = new Set(['id', 'tool', 'path', 'decision', 'reason']);

export interface ParsedToolGuardRules {
  rules: ToolGuardRule[];
}

interface ErrorResult {
  error: string;
}

export function validateToolGuardRules(
  raw: unknown,
  field = 'guards',
): ParsedToolGuardRules | ErrorResult {
  if (!Array.isArray(raw)) {
    return { error: `${field} must be an array of guard rules` };
  }
  if (raw.length > MAX_TOOL_GUARD_RULES) {
    return {
      error: `${field} allows at most ${MAX_TOOL_GUARD_RULES} rules (got ${raw.length})`,
    };
  }
  const rules: ToolGuardRule[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const parsed = parseRule(raw[index], `${field}[${index}]`, ids);
    if ('error' in parsed) {
      return parsed;
    }
    rules.push(parsed.rule);
  }
  return { rules };
}

function parseRule(
  item: unknown,
  at: string,
  ids: Set<string>,
): { rule: ToolGuardRule } | ErrorResult {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return { error: `${at} must be an object` };
  }
  const record = item as Record<string, unknown>;
  const unknownKey = Object.keys(record).find((key) => !RULE_FIELDS.has(key));
  if (unknownKey !== undefined) {
    return {
      error: `${at}.${unknownKey} is not a guard rule field (allowed: id, tool, path, decision, reason)`,
    };
  }
  const id = parseRuleId(record.id, at, ids);
  if ('error' in id) {
    return id;
  }
  const tool = parseRuleTool(record.tool, at);
  if ('error' in tool) {
    return tool;
  }
  const rulePath = parseRulePath(record.path, at);
  if ('error' in rulePath) {
    return rulePath;
  }
  if (record.decision !== 'allow' && record.decision !== 'deny') {
    return { error: `${at}.decision must be allow or deny` };
  }
  const reason = parseRuleReason(record.reason, at);
  if ('error' in reason) {
    return reason;
  }
  return {
    rule: {
      ...(id.id === undefined ? {} : { id: id.id }),
      tool: tool.tool,
      ...(rulePath.path === undefined ? {} : { path: rulePath.path }),
      decision: record.decision,
      ...(reason.reason === undefined ? {} : { reason: reason.reason }),
    },
  };
}

function parseRuleId(raw: unknown, at: string, ids: Set<string>): { id?: string } | ErrorResult {
  if (raw === undefined) {
    return {};
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: `${at}.id must be a non-empty string` };
  }
  const id = raw.trim();
  if (ids.has(id)) {
    return { error: `${at}.id duplicates "${id}"` };
  }
  ids.add(id);
  return { id };
}

function parseRuleTool(raw: unknown, at: string): { tool: string } | ErrorResult {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: `${at}.tool is required and must be a non-empty string` };
  }
  const tool = raw.trim();
  const globError = validateToolGuardGlob(tool);
  if (globError !== null) {
    return { error: `${at}.tool is not a valid glob: ${globError}` };
  }
  return { tool };
}

function parseRulePath(raw: unknown, at: string): { path?: string } | ErrorResult {
  if (raw === undefined) {
    return {};
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: `${at}.path must be a non-empty string` };
  }
  const rulePath = raw.trim();
  const globError = validateToolGuardGlob(rulePath);
  if (globError !== null) {
    return { error: `${at}.path is not a valid glob: ${globError}` };
  }
  if (rulePath.split('/').includes('..')) {
    return { error: `${at}.path must not contain ".." segments` };
  }
  return { path: rulePath };
}

function parseRuleReason(raw: unknown, at: string): { reason?: string } | ErrorResult {
  if (raw === undefined) {
    return {};
  }
  if (typeof raw !== 'string') {
    return { error: `${at}.reason must be a string` };
  }
  const reason = raw.trim();
  return reason.length > 0 ? { reason } : {};
}

function escapeRegExpChar(char: string): string {
  return /[.+^${}()|[\]\\]/.test(char) ? `\\${char}` : char;
}

function characterClassSource(
  pattern: string,
  openIndex: number,
): { source: string; endIndex: number } {
  const closeIndex = pattern.indexOf(']', openIndex + 1);
  if (closeIndex === -1) {
    throw new Error('unclosed character class');
  }
  const content = pattern.slice(openIndex + 1, closeIndex);
  const negated = content.startsWith('!') || content.startsWith('^');
  const body = negated ? content.slice(1) : content;
  if (body.length === 0) {
    throw new Error('empty character class');
  }
  const escaped = body.replace(/\\/g, '\\\\').replace(/\[/g, '\\[');
  return { source: `[${negated ? '^' : ''}${escaped}]`, endIndex: closeIndex };
}

function segmentGlobSource(pattern: string): string {
  let out = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index] as string;
    if (char === '*') {
      out += '.*';
    } else if (char === '?') {
      out += '.';
    } else if (char === '[') {
      const charClass = characterClassSource(pattern, index);
      out += charClass.source;
      index = charClass.endIndex;
    } else {
      out += escapeRegExpChar(char);
    }
  }
  return out;
}

function validatePatternChars(pattern: string): string | null {
  if (pattern.length === 0) {
    return 'pattern is empty';
  }
  if (/[\0\r\n]/.test(pattern)) {
    return 'pattern contains control characters';
  }
  return null;
}

function compileGlobError(pattern: string): string | null {
  try {
    new RegExp(`^${segmentGlobSource(pattern)}$`);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function validateToolGuardGlob(pattern: string): string | null {
  const charsError = validatePatternChars(pattern);
  if (charsError !== null) {
    return charsError;
  }
  const wholeError = compileGlobError(pattern);
  if (wholeError !== null || !pattern.includes('/')) {
    return wholeError;
  }
  for (const segment of pattern.split('/')) {
    if (segment === '' || segment === '.' || segment === '**') {
      continue;
    }
    const segmentError = compileGlobError(segment);
    if (segmentError !== null) {
      return segmentError;
    }
  }
  return null;
}

export function matchToolGlob(tool: string, pattern: string): boolean {
  try {
    return new RegExp(`^${segmentGlobSource(pattern)}$`).test(tool);
  } catch {
    return false;
  }
}

function pathSegments(value: string): string[] {
  return value.split('/').filter((segment) => segment !== '' && segment !== '.');
}

function matchPathSegments(path: string[], pattern: string[]): boolean {
  if (pattern.length === 0) {
    return path.length === 0;
  }
  const head = pattern[0] as string;
  const rest = pattern.slice(1);
  if (head === '**') {
    for (let index = 0; index <= path.length; index += 1) {
      if (matchPathSegments(path.slice(index), rest)) {
        return true;
      }
    }
    return false;
  }
  if (path.length === 0) {
    return false;
  }
  let regex: RegExp;
  try {
    regex = new RegExp(`^${segmentGlobSource(head)}$`);
  } catch {
    return false;
  }
  return regex.test(path[0] as string) && matchPathSegments(path.slice(1), rest);
}

/** Match a canonical absolute path against a canonical absolute path glob. */
export function matchPathGlob(canonicalPath: string, canonicalPattern: string): boolean {
  if (!canonicalPath.startsWith('/') || !canonicalPattern.startsWith('/')) {
    return false;
  }
  return matchPathSegments(pathSegments(canonicalPath), pathSegments(canonicalPattern));
}
