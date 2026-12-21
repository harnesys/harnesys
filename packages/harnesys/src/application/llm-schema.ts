import type { ErrorObject, ValidateFunction } from 'ajv';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';

export const DEFAULT_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS = 5;
export const MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS = 5;

export interface StructuredOutputIssue {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message: string;
  params?: Record<string, unknown>;
}

export interface StructuredOutputValidationResult {
  ok: boolean;
  value?: unknown;
  issues: StructuredOutputIssue[];
  message?: string;
}

const ajv2020 = new Ajv2020({ strict: false, allErrors: true, logger: false });
const ajvDraft07 = new Ajv({ strict: false, allErrors: true, logger: false });
const cache2020 = new Map<string, ValidateFunction>();
const cacheDraft07 = new Map<string, ValidateFunction>();

function isDraft2020(schema: unknown): boolean {
  const dialect = (schema as { $schema?: unknown } | null | undefined)?.$schema;
  return typeof dialect === 'string' && dialect.includes('2020-12');
}

function canonical(schema: unknown): string {
  try {
    return JSON.stringify(schema);
  } catch {
    return String(schema);
  }
}

function compiledValidator(schema: unknown): {
  validate?: ValidateFunction;
  compileError?: StructuredOutputIssue;
} {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return {
      compileError: {
        instancePath: '',
        schemaPath: '#',
        keyword: 'schema',
        message: 'output schema must be a JSON Schema object',
      },
    };
  }
  const draft2020 = isDraft2020(schema);
  const cache = draft2020 ? cache2020 : cacheDraft07;
  const key = canonical(schema);
  const cached = cache.get(key);
  if (cached !== undefined) {
    return { validate: cached };
  }
  try {
    const ajv = draft2020 ? ajv2020 : ajvDraft07;
    const validate = ajv.compile(schema as never);
    cache.set(key, validate);
    return { validate };
  } catch (error) {
    return {
      compileError: {
        instancePath: '',
        schemaPath: '#',
        keyword: 'schema',
        message: `invalid JSON Schema: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
}

function issueOf(error: ErrorObject): StructuredOutputIssue {
  return {
    instancePath: error.instancePath ?? '',
    schemaPath: error.schemaPath ?? '',
    keyword: error.keyword ?? 'schema',
    message: error.message ?? 'failed a schema constraint',
    ...(error.params && typeof error.params === 'object'
      ? { params: error.params as Record<string, unknown> }
      : {}),
  };
}

export function formatStructuredIssue(issue: StructuredOutputIssue): string {
  const at = issue.instancePath === '' ? '(root)' : issue.instancePath;
  const params = issue.params;
  if (issue.keyword === 'required' && typeof params?.missingProperty === 'string') {
    return `${at}: missing required property "${params.missingProperty}"`;
  }
  if (issue.keyword === 'additionalProperties' && typeof params?.additionalProperty === 'string') {
    return `${at}: unexpected property "${params.additionalProperty}"`;
  }
  return `${at}: ${issue.message}`;
}

export function formatStructuredIssues(issues: readonly StructuredOutputIssue[]): string {
  if (issues.length === 0) {
    return '';
  }
  const lines = issues.slice(0, 20).map(formatStructuredIssue);
  if (issues.length > lines.length) {
    lines.push(`+${issues.length - lines.length} more`);
  }
  return lines.join('; ');
}

export function validateStructuredValue(
  schema: unknown,
  value: unknown,
): StructuredOutputValidationResult {
  const { validate, compileError } = compiledValidator(schema);
  if (compileError !== undefined) {
    return {
      ok: false,
      issues: [compileError],
      message: formatStructuredIssue(compileError),
    };
  }
  if (validate === undefined) {
    return { ok: false, issues: [], message: 'output schema validator unavailable' };
  }
  if (validate(value)) {
    return { ok: true, value, issues: [] };
  }
  const issues = (validate.errors ?? []).map(issueOf);
  return {
    ok: false,
    issues,
    message: formatStructuredIssues(issues) || 'value does not match the output schema',
  };
}

export function validateOutputSchema(schema: unknown): StructuredOutputValidationResult {
  const { compileError } = compiledValidator(schema);
  if (compileError !== undefined) {
    return {
      ok: false,
      issues: [compileError],
      message: formatStructuredIssue(compileError),
    };
  }
  return { ok: true, issues: [] };
}

export function parseJsonText(text: string): {
  ok: boolean;
  value?: unknown;
  error?: string;
} {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: 'empty response' };
  }
  const candidates = [trimmed];
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced?.[1] !== undefined) {
    candidates.unshift(fenced[1]);
  }
  for (const candidate of candidates) {
    try {
      return { ok: true, value: JSON.parse(candidate) as unknown };
    } catch {
      // try the next candidate
    }
  }
  return { ok: false, error: 'response is not valid JSON' };
}

export function validateStructuredOutput(
  text: string,
  schema: unknown,
): {
  ok: boolean;
  value?: unknown;
  issues: StructuredOutputIssue[];
  message?: string;
} {
  const parsed = parseJsonText(text);
  if (!parsed.ok) {
    return {
      ok: false,
      issues: [
        {
          instancePath: '',
          schemaPath: '#',
          keyword: 'json',
          message: parsed.error ?? 'invalid JSON',
        },
      ],
      message: parsed.error ?? 'response is not valid JSON',
    };
  }
  return validateStructuredValue(schema, parsed.value);
}

export function repairPromptFor(input: {
  schema: unknown;
  rawText?: string;
  issues: readonly StructuredOutputIssue[];
}): string {
  let schemaText = '';
  try {
    schemaText = JSON.stringify(input.schema);
  } catch {
    schemaText = '{}';
  }
  const diagnostics = formatStructuredIssues(input.issues) || 'response did not match the schema';
  const raw = input.rawText?.trim()
    ? `Previous response:\n${input.rawText.trim().slice(0, 2000)}`
    : 'Previous response: (none)';
  return [
    'Your previous response did not match the required JSON Schema and was rejected.',
    `Schema: ${schemaText}`,
    `Validation errors: ${diagnostics}`,
    raw,
    'Return only the corrected JSON value that matches the schema. No prose, no markdown fences.',
  ].join('\n');
}
