import {
  EVAL_MAX_SUITE_ARTIFACT_BYTES,
  type EvalSuiteArtifact,
  EvalSuiteArtifactSchema,
} from '@harnesys/contracts';
import { ApiError } from '@/shared/api/client';

export interface SuiteArtifactValidation {
  artifact: EvalSuiteArtifact | null;
  errors: string[];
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
  const result = EvalSuiteArtifactSchema.safeParse(parsed);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      errors.push(`${path}${issue.message}`);
    }
    return { artifact: null, errors };
  }
  const artifact = result.data;
  for (const item of artifact.definition.cases) {
    for (const criterion of item.criteria) {
      if (criterion.kind === 'command') {
        errors.push(
          `Command criteria are not allowed in imported suites (case "${item.id}", criterion "${criterion.id}")`,
        );
      }
    }
  }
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

export function suiteExportFileName(name: string, version: number): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'suite';
  return `eval-suite-${slug}-v${version}.json`;
}
