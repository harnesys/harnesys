export type CliFailureKind = 'auth' | 'config' | 'failed';
export interface CliTextRedaction {
  readonly panePaths?: readonly string[];
  readonly secrets?: readonly string[];
}
export const EVAL_CLI_TOOL_OUTPUT_MAX_CHARS = 8_000;
const AUTH_FAILURE_PATTERN =
  /(?:^|[^0-9])(?:401|403)(?:[^0-9]|$)|unauthoriz|forbidden|not logged in|login required|log ?in required|authentication (?:failed|required|error)|auth (?:failed|required|error)|providerautherror|invalid (?:api )?key|missing (?:api )?key|credential|oauth|token (?:expired|invalid|revoked)/i;
const CONFIG_FAILURE_PATTERN =
  /model|provider|config|not configured|missing configuration|no (?:default )?model|unknown option|invalid option/i;
const ANSI_PATTERN = /\p{Cc}\[[0-?]*[ -/]*[@-~]/gu;
const QUOTED_ABSOLUTE_PATH_PATTERN = /(["'])\/(?:[^"'\\\r\n]|\\.)*\1/g;
const ROOTED_SPACED_PATH_PATTERN =
  /(?<![A-Za-z0-9_/])\/(?:Users|home|private|var|tmp|etc|opt|usr|mnt|Volumes)\/[^\r\n"'`]+/gi;
const ABSOLUTE_PATH_PATTERN = /(?<![A-Za-z0-9_/])\/(?!\/)(?:[A-Za-z0-9._-]+\/?)+/g;
const HOME_PATH_PATTERN = /(?<![A-Za-z0-9_])~(?:\/[A-Za-z0-9._-]+)+\/?/g;
const CONTROL_CHARS_PATTERN = /\p{Cc}/gu;
const SECRET_KEY_NAME =
  '(?:[A-Za-z0-9]+[_-])*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|authorization|password|passwd|secret|credential)s?';
const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/sk-[A-Za-z0-9_-]{8,}/g, '[redacted]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}\b/g, '[redacted]'],
  [/\bgithub_pat_[A-Za-z0-9_]{8,}\b/g, '[redacted]'],
  [/\bAKIA[0-9A-Z]{12,}\b/g, '[redacted]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g, '[redacted]'],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]'],
  [/(Basic\s+)[A-Za-z0-9+/=]{6,}/gi, '$1[redacted]'],
  [
    /"([^"]*(?:api[_-]?key|token|authorization|password|passwd|secret|credential)[^"]*)"\s*:\s*"[^"]*"/gi,
    '"$1":"[redacted]"',
  ],
  [
    new RegExp(
      `(?<![A-Za-z0-9_])(${SECRET_KEY_NAME})\\s*([:=])\\s*(?:"[^"]*"|'[^']*'|[^\\s,;]+)`,
      'gi',
    ),
    '$1$2[redacted]',
  ],
];
function applyRedaction(input: string, redaction: CliTextRedaction, redactPaths: boolean): string {
  let text = input;
  const panePaths = [...(redaction.panePaths ?? [])]
    .filter((path) => path.length > 1)
    .sort((left, right) => right.length - left.length);
  for (const panePath of panePaths) {
    text = text.split(panePath).join('<pane>');
  }
  const secrets = [...(redaction.secrets ?? [])]
    .filter((secret) => secret.length > 0)
    .sort((left, right) => right.length - left.length);
  for (const secret of secrets) {
    text = text.split(secret).join('[redacted]');
  }
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  if (redactPaths) {
    text = text.replace(
      QUOTED_ABSOLUTE_PATH_PATTERN,
      (match) => `${match[0]}[path]${match[match.length - 1]}`,
    );
    text = text.replace(ROOTED_SPACED_PATH_PATTERN, '[path]');
    text = text.replace(ABSOLUTE_PATH_PATTERN, '[path]');
    text = text.replace(HOME_PATH_PATTERN, '[path]');
  }
  return text;
}
function truncateCliText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 3) {
    return text.slice(0, Math.max(0, maxLength));
  }
  return `${text.slice(0, maxLength - 3)}...`;
}
export function redactCliText(input: string, redaction: CliTextRedaction = {}): string {
  let text = input.replace(ANSI_PATTERN, ' ').replace(/\r\n/g, '\n');
  text = applyRedaction(text, redaction, true);
  return text.replace(CONTROL_CHARS_PATTERN, (char) =>
    char === '\n' || char === '\t' ? char : ' ',
  );
}
export function sanitizeCliOutputText(
  input: string,
  redaction: CliTextRedaction = {},
  maxLength: number = EVAL_CLI_TOOL_OUTPUT_MAX_CHARS,
): string {
  return truncateCliText(redactCliText(input, redaction), maxLength);
}
export function sanitizeCliErrorText(
  input: string,
  maxLength = 300,
  redaction: CliTextRedaction = {},
): string {
  let text = input.replace(ANSI_PATTERN, ' ');
  text = applyRedaction(text, redaction, true);
  text = text.replace(CONTROL_CHARS_PATTERN, ' ').replace(/\s+/g, ' ').trim();
  return truncateCliText(text, maxLength);
}
export function collectAuthSecretValues(content: string): string[] {
  const values = new Set<string>();
  const add = (value: string): void => {
    if (value.length >= 6) {
      values.add(value);
    }
  };
  const visit = (value: unknown, depth: number): void => {
    if (depth > 8) {
      return;
    }
    if (typeof value === 'string') {
      add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item, depth + 1);
      }
      return;
    }
    if (typeof value === 'object' && value !== null) {
      for (const entry of Object.values(value)) {
        visit(entry, depth + 1);
      }
    }
  };
  try {
    visit(JSON.parse(content), 0);
  } catch {
    for (const match of content.matchAll(/[A-Za-z0-9._~+/=-]{8,}/g)) {
      add(match[0]);
    }
  }
  return [...values].sort((left, right) => right.length - left.length).slice(0, 200);
}
interface SanitizeBudget {
  remaining: number;
}
function sanitizeCliStringValue(
  value: string,
  redaction: CliTextRedaction,
  budget: SanitizeBudget,
): string {
  if (budget.remaining <= 0) {
    return '[truncated]';
  }
  const text = sanitizeCliOutputText(
    value,
    redaction,
    Math.min(EVAL_CLI_TOOL_OUTPUT_MAX_CHARS, budget.remaining),
  );
  budget.remaining -= text.length;
  return text;
}
function sanitizeCliArrayValue(
  value: readonly unknown[],
  redaction: CliTextRedaction,
  depth: number,
  budget: SanitizeBudget,
): unknown[] {
  const result: unknown[] = [];
  for (const item of value.slice(0, 50)) {
    if (budget.remaining <= 0) {
      break;
    }
    result.push(sanitizeCliValueInner(item, redaction, depth + 1, budget));
  }
  if (value.length > result.length) {
    result.push('[truncated]');
  }
  return result;
}
function sanitizeCliObjectValue(
  value: object,
  redaction: CliTextRedaction,
  depth: number,
  budget: SanitizeBudget,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const entries = Object.entries(value).slice(0, 50);
  for (const [key, entry] of entries) {
    if (budget.remaining <= 0) {
      result.truncated = true;
      break;
    }
    const safeKey = sanitizeCliOutputText(key, redaction, 120);
    budget.remaining -= safeKey.length;
    result[safeKey] = sanitizeCliValueInner(entry, redaction, depth + 1, budget);
  }
  if (Object.keys(value).length > entries.length) {
    result.truncated = true;
  }
  return result;
}
function sanitizeCliValueInner(
  value: unknown,
  redaction: CliTextRedaction,
  depth: number,
  budget: SanitizeBudget,
): unknown {
  if (typeof value === 'string') {
    return sanitizeCliStringValue(value, redaction, budget);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (value === undefined) {
    return undefined;
  }
  if (budget.remaining <= 0 || depth >= 6) {
    return '[truncated]';
  }
  if (Array.isArray(value)) {
    return sanitizeCliArrayValue(value, redaction, depth, budget);
  }
  if (typeof value === 'object') {
    return sanitizeCliObjectValue(value, redaction, depth, budget);
  }
  return sanitizeCliStringValue(String(value), redaction, budget);
}
export function sanitizeCliToolValue(
  value: unknown,
  redaction: CliTextRedaction = {},
  maxChars: number = EVAL_CLI_TOOL_OUTPUT_MAX_CHARS,
): unknown {
  return sanitizeCliValueInner(value, redaction, 0, { remaining: maxChars });
}
export function classifyCliFailureText(
  stderr: string,
  redaction: CliTextRedaction = {},
): CliFailureKind {
  const normalized = sanitizeCliErrorText(stderr, 4000, redaction);
  if (normalized.length === 0) {
    return 'failed';
  }
  if (AUTH_FAILURE_PATTERN.test(normalized)) {
    return 'auth';
  }
  if (CONFIG_FAILURE_PATTERN.test(normalized)) {
    return 'config';
  }
  return 'failed';
}
