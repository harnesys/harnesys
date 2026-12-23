import {
  extractTemplateExpressions,
  type ParsedReferencePath,
  parseReferencePath,
  resolveReferencePath,
  resolveReferenceSegments,
} from './references.ts';
import {
  type WorkflowExpressionContext,
  WorkflowSemanticError,
  type WorkflowStepContextValue,
} from './types.ts';

export interface ExpressionContextInput {
  inputs?: Record<string, unknown>;
  steps?: Record<string, WorkflowStepContextValue>;
  item?: unknown;
  index?: number;
  items?: readonly unknown[];
  iteration?: number;
}

export function createExpressionContext(
  input: ExpressionContextInput = {},
): WorkflowExpressionContext {
  const context: WorkflowExpressionContext = {
    inputs: input.inputs ?? {},
    steps: input.steps ?? {},
  };
  if (input.item !== undefined) {
    context.item = input.item;
  }
  if (input.index !== undefined) {
    context.index = input.index;
  }
  if (input.items !== undefined) {
    context.items = input.items;
  }
  if (input.iteration !== undefined) {
    context.iteration = input.iteration;
  }
  return context;
}

export function deriveExpressionContext(
  base: WorkflowExpressionContext,
  patch: {
    steps?: Record<string, WorkflowStepContextValue>;
    item?: unknown;
    index?: number;
    items?: readonly unknown[];
    iteration?: number;
  },
): WorkflowExpressionContext {
  const next: WorkflowExpressionContext = {
    inputs: base.inputs,
    steps: patch.steps ?? base.steps,
  };
  const item = 'item' in patch ? patch.item : base.item;
  const index = patch.index ?? base.index;
  const items = patch.items ?? base.items;
  const iteration = patch.iteration ?? base.iteration;
  if (item !== undefined) {
    next.item = item;
  }
  if (index !== undefined) {
    next.index = index;
  }
  if (items !== undefined) {
    next.items = items;
  }
  if (iteration !== undefined) {
    next.iteration = iteration;
  }
  return next;
}

function stringifyTemplateValue(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

function parsedPathOrThrow(expression: string): ParsedReferencePath {
  const parsed = parseReferencePath(expression);
  if (!parsed.ok) {
    throw new WorkflowSemanticError({
      code: 'internal_error',
      message: `template expression must be a data reference: ${parsed.message}`,
      details: { expression },
    });
  }
  return parsed.path;
}

/** Whole-template binding keeps the raw value; mixed templates substitute strings. */
export function renderTemplateValue(template: string, context: WorkflowExpressionContext): unknown {
  const trimmed = template.trim();
  if (trimmed.startsWith('{{') && trimmed.indexOf('}}', 2) === trimmed.length - 2) {
    const parsed = extractTemplateExpressions(trimmed);
    if (parsed.ok && parsed.expressions.length === 1) {
      const path = parsedPathOrThrow(parsed.expressions[0] ?? '');
      const value = resolveReferencePath(path, context);
      // Preserve the output key for a missing path as explicit null instead of
      // dropping it during JSON serialization.
      return value === undefined ? null : value;
    }
  }
  if (!template.includes('{{')) {
    return template;
  }
  const parsed = extractTemplateExpressions(template);
  if (!parsed.ok) {
    throw new WorkflowSemanticError({
      code: 'internal_error',
      message: parsed.message ?? 'invalid template',
      details: { template },
    });
  }
  let rendered = '';
  let cursor = 0;
  for (const expression of parsed.expressions) {
    const open = template.indexOf('{{', cursor);
    const close = template.indexOf('}}', open + 2);
    rendered += template.slice(cursor, open);
    const path = parsedPathOrThrow(expression);
    rendered += stringifyTemplateValue(resolveReferenceSegments(path.segments, context));
    cursor = close + 2;
  }
  rendered += template.slice(cursor);
  return rendered;
}

export function renderTemplate(template: string, context: WorkflowExpressionContext): string {
  return stringifyTemplateValue(renderTemplateValue(template, context));
}

export function renderTemplatesDeep(value: unknown, context: WorkflowExpressionContext): unknown {
  if (typeof value === 'string') {
    return renderTemplateValue(value, context);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => renderTemplatesDeep(entry, context));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = renderTemplatesDeep(entry, context);
    }
    return out;
  }
  return value;
}
