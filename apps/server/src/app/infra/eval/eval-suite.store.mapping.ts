import {
  type EvalSuite,
  type EvalSuiteDefinition,
  EvalSuiteDefinitionSchema,
  EvalSuiteSchema,
  EvalSuiteSourceKindSchema,
  type EvalSuiteSummary,
  EvalSuiteSummarySchema,
  type EvalSuiteVersion,
  EvalSuiteVersionSchema,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { assertEvalSuiteDefinitionValid, evalSuiteHash } from '../../domain/eval/eval-suite.ts';
import type {
  EvalSuitesTable,
  EvalSuiteVersionsTable,
} from '../persistence/schema/org-db.eval-lab.ts';

export type SuiteRow = Selectable<EvalSuitesTable>;
export type VersionRow = Selectable<EvalSuiteVersionsTable>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new EvalLabValidation('suite_json_invalid');
  }
}

export function suiteFromRow(row: SuiteRow): EvalSuite {
  const parsed = EvalSuiteSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    description: row.description,
    sourceKind: EvalSuiteSourceKindSchema.parse(row.source_kind),
    latestVersion: row.latest_version,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

export function summaryFromRow(row: SuiteRow, definition: EvalSuiteDefinition): EvalSuiteSummary {
  const requiresCommands = definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'command'),
  );
  const requiresJudge = definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'judge'),
  );
  const parsed = EvalSuiteSummarySchema.safeParse({
    id: row.id,
    name: row.name,
    description: row.description,
    sourceKind: row.source_kind,
    latestVersion: row.latest_version,
    caseCount: definition.cases.length,
    tags: definition.tags,
    requiresCommands,
    requiresJudge,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_summary_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

export function versionFromRow(row: VersionRow): EvalSuiteVersion {
  const definitionParsed = EvalSuiteDefinitionSchema.safeParse(parseJson(row.definition_json));
  if (!definitionParsed.success) {
    throw new EvalLabValidation('suite_definition_invalid', {
      issues: definitionParsed.error.issues,
    });
  }
  const definition = assertEvalSuiteDefinitionValid(definitionParsed.data);
  const actualHash = evalSuiteHash(definition);
  if (actualHash !== row.hash) {
    throw new EvalLabValidation('suite_hash_mismatch', {
      expected: row.hash,
      actual: actualHash,
    });
  }
  const parsed = EvalSuiteVersionSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    suiteId: row.suite_id,
    version: row.version,
    hash: row.hash,
    definition,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_version_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

export function validateDefinitionAndHash(
  definition: EvalSuiteDefinition,
  hash: string,
): EvalSuiteDefinition {
  const valid = assertEvalSuiteDefinitionValid(definition);
  const actual = evalSuiteHash(valid);
  if (actual !== hash) {
    throw new EvalLabValidation('suite_hash_mismatch', { expected: hash, actual });
  }
  return valid;
}
