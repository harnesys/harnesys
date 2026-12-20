import type { WorkflowExpressionContext } from './types.ts';

export type ReferenceSegment = string | number;

export interface ParsedReferencePath {
  raw: string;
  segments: ReferenceSegment[];
}

export type ParseReferenceResult =
  | { ok: true; path: ParsedReferencePath }
  | { ok: false; message: string };

export interface ExtractedReference {
  raw: string;
  segments: ReferenceSegment[];
  dynamicTail: boolean;
}

export interface TemplateExpressionsResult {
  ok: boolean;
  expressions: string[];
  message?: string;
}

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;

function isIdentStart(char: string | undefined): boolean {
  return char !== undefined && IDENT_START.test(char);
}

function isIdentPart(char: string | undefined): boolean {
  return char !== undefined && IDENT_PART.test(char);
}

function skipWhitespace(source: string, start: number): number {
  let index = start;
  while (index < source.length && /\s/.test(source[index] ?? '')) {
    index += 1;
  }
  return index;
}

interface QuotedResult {
  value: string;
  next: number;
}

function readQuoted(source: string, start: number): QuotedResult | null {
  const quote = source[start];
  if (quote !== "'" && quote !== '"' && quote !== '`') {
    return null;
  }
  let value = '';
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === '\\') {
      const next = source[index + 1];
      if (next !== undefined) {
        value += next;
      }
      index += 2;
      continue;
    }
    if (char === quote) {
      return { value, next: index + 1 };
    }
    if (quote !== '`' && (char === '\n' || char === '\r')) {
      return null;
    }
    value += char;
    index += 1;
  }
  return null;
}

function readIdentifier(source: string, start: number): { value: string; next: number } | null {
  if (!isIdentStart(source[start])) {
    return null;
  }
  let index = start + 1;
  while (index < source.length && isIdentPart(source[index])) {
    index += 1;
  }
  return { value: source.slice(start, index), next: index };
}

export function parseReferencePath(source: string): ParseReferenceResult {
  const raw = source.trim();
  if (raw.length === 0) {
    return { ok: false, message: 'reference path is empty' };
  }
  const first = readIdentifier(raw, 0);
  if (first === null) {
    return { ok: false, message: `reference path must start with an identifier: "${raw}"` };
  }
  const segments: ReferenceSegment[] = [first.value];
  let index = first.next;
  while (index < raw.length) {
    index = skipWhitespace(raw, index);
    const char = raw[index];
    if (char === '.') {
      const next = skipWhitespace(raw, index + 1);
      const part = readIdentifier(raw, next);
      if (part === null) {
        return { ok: false, message: `expected property name after "." in "${raw}"` };
      }
      segments.push(part.value);
      index = part.next;
      continue;
    }
    if (char === '[') {
      const next = skipWhitespace(raw, index + 1);
      const quoted = readQuoted(raw, next);
      if (quoted !== null) {
        const close = skipWhitespace(raw, quoted.next);
        if (raw[close] !== ']') {
          return { ok: false, message: `expected "]" in reference path "${raw}"` };
        }
        segments.push(quoted.value);
        index = close + 1;
        continue;
      }
      let digitsEnd = next;
      while (digitsEnd < raw.length && /[0-9]/.test(raw[digitsEnd] ?? '')) {
        digitsEnd += 1;
      }
      if (digitsEnd > next) {
        const close = skipWhitespace(raw, digitsEnd);
        if (raw[close] !== ']') {
          return { ok: false, message: `expected "]" in reference path "${raw}"` };
        }
        segments.push(Number.parseInt(raw.slice(next, digitsEnd), 10));
        index = close + 1;
        continue;
      }
      return { ok: false, message: `unsupported bracket expression in "${raw}"` };
    }
    return { ok: false, message: `unexpected character "${char}" in reference path "${raw}"` };
  }
  return { ok: true, path: { raw, segments } };
}

export function resolveReferenceSegments(
  segments: readonly ReferenceSegment[],
  context: WorkflowExpressionContext,
): unknown {
  let current: unknown = context;
  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    if (Array.isArray(current)) {
      if (typeof segment !== 'number') {
        return undefined;
      }
      current = current[segment];
      continue;
    }
    if (typeof segment !== 'string' || !Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function resolveReferencePath(
  path: string | ParsedReferencePath,
  context: WorkflowExpressionContext,
): unknown {
  if (typeof path === 'string') {
    const parsed = parseReferencePath(path);
    if (!parsed.ok) {
      return undefined;
    }
    return resolveReferenceSegments(parsed.path.segments, context);
  }
  return resolveReferenceSegments(path.segments, context);
}

function skipBalancedBracket(source: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const char = source[index];
    if (char === "'" || char === '"' || char === '`') {
      const quoted = readQuoted(source, index);
      if (quoted !== null) {
        index = quoted.next;
        continue;
      }
    }
    if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return index;
}

function parseChain(
  source: string,
  start: number,
): { reference: ExtractedReference; next: number } | null {
  const first = readIdentifier(source, start);
  if (first === null) {
    return null;
  }
  const segments: ReferenceSegment[] = [first.value];
  let dynamicTail = false;
  let index = first.next;
  let probe = skipWhitespace(source, index);
  while (probe < source.length) {
    const char = source[probe];
    if (char === '.') {
      const afterDot = skipWhitespace(source, probe + 1);
      const part = readIdentifier(source, afterDot);
      if (part === null) {
        break;
      }
      segments.push(part.value);
      index = part.next;
      probe = skipWhitespace(source, index);
      continue;
    }
    if (char === '[') {
      const inner = skipWhitespace(source, probe + 1);
      const quoted = readQuoted(source, inner);
      if (quoted !== null) {
        const close = skipWhitespace(source, quoted.next);
        if (source[close] === ']') {
          segments.push(quoted.value);
          index = close + 1;
          probe = skipWhitespace(source, index);
          continue;
        }
      }
      let digitsEnd = inner;
      while (digitsEnd < source.length && /[0-9]/.test(source[digitsEnd] ?? '')) {
        digitsEnd += 1;
      }
      if (digitsEnd > inner) {
        const close = skipWhitespace(source, digitsEnd);
        if (source[close] === ']') {
          segments.push(Number.parseInt(source.slice(inner, digitsEnd), 10));
          index = close + 1;
          probe = skipWhitespace(source, index);
          continue;
        }
      }
      dynamicTail = true;
      index = skipBalancedBracket(source, probe);
      break;
    }
    break;
  }
  return {
    reference: { raw: source.slice(start, index), segments, dynamicTail },
    next: index,
  };
}

/** Extracts member chains from a JS expression without executing or parsing full syntax. */
export function extractExpressionReferences(expression: string): ExtractedReference[] {
  const references: ExtractedReference[] = [];
  let index = 0;
  let previousSignificant = '';
  while (index < expression.length) {
    const char = expression[index] ?? '';
    if (char === "'" || char === '"' || char === '`') {
      const quoted = readQuoted(expression, index);
      index = quoted === null ? index + 1 : quoted.next;
      previousSignificant = char;
      continue;
    }
    if (char === '/' && expression[index + 1] === '/') {
      const newline = expression.indexOf('\n', index + 2);
      index = newline === -1 ? expression.length : newline + 1;
      continue;
    }
    if (char === '/' && expression[index + 1] === '*') {
      const close = expression.indexOf('*/', index + 2);
      index = close === -1 ? expression.length : close + 2;
      continue;
    }
    if (isIdentStart(char)) {
      const chain = parseChain(expression, index);
      if (chain === null) {
        index += 1;
        continue;
      }
      if (previousSignificant !== '.') {
        references.push(chain.reference);
      }
      index = chain.next;
      previousSignificant = expression[index - 1] ?? '';
      continue;
    }
    if (!/\s/.test(char)) {
      previousSignificant = char;
    }
    index += 1;
  }
  return references;
}

export function extractTemplateExpressions(template: string): TemplateExpressionsResult {
  const expressions: string[] = [];
  let index = 0;
  while (index < template.length) {
    const open = template.indexOf('{{', index);
    if (open === -1) {
      break;
    }
    const close = template.indexOf('}}', open + 2);
    if (close === -1) {
      return {
        ok: false,
        expressions,
        message: `unclosed template expression starting at offset ${open}`,
      };
    }
    const expression = template.slice(open + 2, close).trim();
    if (expression.length === 0) {
      return {
        ok: false,
        expressions,
        message: `empty template expression at offset ${open}`,
      };
    }
    expressions.push(expression);
    index = close + 2;
  }
  return { ok: true, expressions };
}
