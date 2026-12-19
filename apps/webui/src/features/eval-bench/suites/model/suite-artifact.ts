import {
  EVAL_MAX_FIXTURE_BYTES,
  EVAL_MAX_REQUIREMENT_ITEM_CHARS,
  EVAL_MAX_REQUIREMENT_ITEMS,
  EVAL_MAX_SUITE_ARTIFACT_BYTES,
  EVAL_WORKSPACE_OWNER_MARKER,
  type EvalCase,
  type EvalCaseWorkspace,
  type EvalSuiteArtifact,
  EvalSuiteArtifactSchema,
  type EvalSuiteDefinition,
  type EvalSuiteSourceKind,
  FORBIDDEN_RECORD_KEYS,
} from '@harnesys/contracts';
import { ApiError } from '@/shared/api/client';

export interface SuiteArtifactValidation {
  artifact: EvalSuiteArtifact | null;
  errors: string[];
}

function hasForbiddenKey(value: unknown, path: string): string | null {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const issue = hasForbiddenKey(item, `${path}[${index}]`);
      if (issue) {
        return issue;
      }
    }
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_RECORD_KEYS.includes(key)) {
      return `${path}.${key}`;
    }
    const issue = hasForbiddenKey(entry, `${path}.${key}`);
    if (issue) {
      return issue;
    }
  }
  return null;
}

function requirementErrors(values: readonly string[] | undefined, label: string): string[] {
  if (!values) {
    return [];
  }
  const errors: string[] = [];
  if (values.length > EVAL_MAX_REQUIREMENT_ITEMS) {
    errors.push(`Requirements: ${label} can have at most ${EVAL_MAX_REQUIREMENT_ITEMS} items`);
  }
  const seen = new Set<string>();
  for (const [index, value] of values.entries()) {
    if (value.trim() !== value || value.length === 0) {
      errors.push(`Requirements: ${label}[${index}] must be trimmed and non-empty`);
    }
    if (value.length > EVAL_MAX_REQUIREMENT_ITEM_CHARS) {
      errors.push(
        `Requirements: ${label}[${index}] is longer than ${EVAL_MAX_REQUIREMENT_ITEM_CHARS} characters`,
      );
    }
    if (seen.has(value)) {
      errors.push(`Requirements: ${label} contains duplicate "${value}"`);
    }
    seen.add(value);
  }
  return errors;
}

function fixtureErrors(
  caseId: string,
  workspace: Extract<EvalCaseWorkspace, { kind: 'fixture' }>,
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const file of workspace.files) {
    if (file.path.split('/').includes(EVAL_WORKSPACE_OWNER_MARKER)) {
      errors.push(`Case "${caseId}": fixture path "${file.path}" is reserved`);
    }
    if (seen.has(file.path)) {
      errors.push(`Case "${caseId}": duplicate fixture path "${file.path}"`);
    }
    seen.add(file.path);
    bytes += new TextEncoder().encode(file.content).length;
  }
  if (bytes > EVAL_MAX_FIXTURE_BYTES) {
    errors.push(`Case "${caseId}": fixture content exceeds ${EVAL_MAX_FIXTURE_BYTES} bytes`);
  }
  return errors;
}

function caseRuleErrors(item: EvalCase, sourceKind: EvalSuiteSourceKind): string[] {
  const errors: string[] = [];
  if (item.workspace.kind === 'fixture') {
    errors.push(...fixtureErrors(item.id, item.workspace));
  }
  if (item.workspace.kind === 'workspaceRef') {
    if (item.workspace.ref.kind !== 'folder') {
      errors.push(
        `Case "${item.id}": only folder workspace references are supported in this version`,
      );
    } else if (
      item.workspace.ref.path.trim().length === 0 ||
      item.workspace.ref.path.includes('\0')
    ) {
      errors.push(`Case "${item.id}": workspace folder path is invalid`);
    }
  }
  if (sourceKind === 'imported') {
    for (const criterion of item.criteria) {
      if (criterion.kind === 'command') {
        errors.push(
          `Command criteria are not allowed in imported suites (case "${item.id}", criterion "${criterion.id}")`,
        );
      }
    }
  }
  return errors;
}

export function definitionRuleErrors(
  definition: EvalSuiteDefinition,
  sourceKind: EvalSuiteSourceKind = 'custom',
): string[] {
  return [
    ...requirementErrors(definition.requirements.tools, 'required tools'),
    ...requirementErrors(definition.requirements.skills, 'required skills'),
    ...requirementErrors(definition.requirements.runnerIds, 'required runner ids'),
    ...definition.cases.flatMap((item) => caseRuleErrors(item, sourceKind)),
  ];
}

export function validateSuiteArtifactJson(raw: string): SuiteArtifactValidation {
  const errors: string[] = [];
  if (raw.trim().length === 0) {
    return { artifact: null, errors: ['Paste or choose a suite JSON file first'] };
  }
  if (new TextEncoder().encode(raw).length > EVAL_MAX_SUITE_ARTIFACT_BYTES) {
    errors.push(`Suite JSON exceeds the ${EVAL_MAX_SUITE_ARTIFACT_BYTES} byte import limit`);
    return { artifact: null, errors };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { artifact: null, errors: ['Suite JSON is not valid JSON'] };
  }
  const forbiddenPath = hasForbiddenKey(parsed, '$');
  if (forbiddenPath) {
    return { artifact: null, errors: [`Forbidden key at ${forbiddenPath}`] };
  }
  const result = EvalSuiteArtifactSchema.safeParse(parsed);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      errors.push(`${path}${issue.message}`);
    }
    return { artifact: null, errors };
  }
  const artifact = result.data;
  const serialized = JSON.stringify(artifact);
  if (new TextEncoder().encode(serialized).length > EVAL_MAX_SUITE_ARTIFACT_BYTES) {
    errors.push(`Suite JSON exceeds the ${EVAL_MAX_SUITE_ARTIFACT_BYTES} byte import limit`);
  }
  errors.push(...definitionRuleErrors(artifact.definition, 'imported'));
  if (errors.length > 0) {
    return { artifact: null, errors };
  }
  return { artifact, errors: [] };
}

function conflictReasonFromBody(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('details' in body)) {
    return null;
  }
  const details = body.details;
  if (!details || typeof details !== 'object' || !('reason' in details)) {
    return null;
  }
  return typeof details.reason === 'string' ? details.reason : null;
}

export function isSuiteConflictError(error: unknown): boolean {
  if (
    error instanceof ApiError &&
    conflictReasonFromBody(error.body) === 'suite_version_conflict'
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return message.includes('suite_version_conflict');
}

export function suiteErrorMessage(error: unknown, fallback: string): string {
  const reason = error instanceof ApiError ? conflictReasonFromBody(error.body) : null;
  if (reason === 'suite_name_conflict') {
    return 'A suite with this name already exists. Pick a different name.';
  }
  if (reason === 'suite_version_conflict') {
    return 'A newer suite version was saved while you were editing.';
  }
  if (reason === 'import_command_criteria_forbidden') {
    return 'Command criteria are not allowed in imported suites.';
  }
  return error instanceof Error ? error.message : fallback;
}

export function suiteExportFileName(name: string, version: number): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'suite';
  return `eval-suite-${slug}-v${version}.json`;
}
