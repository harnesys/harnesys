import { ConflictException } from '@harnesys/brix';
import {
  CreateEvalSuiteInputSchema,
  type EvalSuite,
  type EvalSuiteDefinition,
  type EvalSuiteSourceKind,
  type EvalSuiteVersion,
  type EvalSuiteView,
  EvalSuiteViewSchema,
} from '@harnesys/contracts';
import {
  EvalLabValidation,
  EvalSuiteConflict,
  EvalSuiteNotFound,
} from '../../domain/eval/eval-lab.error.ts';
import { assertEvalSuiteDefinitionValid, evalSuiteHash } from '../../domain/eval/eval-suite.ts';
import type { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';

export function toEvalSuiteView(suite: EvalSuite): EvalSuiteView {
  const { orgId: _orgId, ...view } = suite;
  return EvalSuiteViewSchema.parse(view);
}

export async function requireEvalSuite(
  repository: EvalSuiteRepositoryPort,
  orgId: string,
  suiteId: string,
): Promise<EvalSuite> {
  const suite = await repository.getSuite(orgId, suiteId);
  if (suite === null) {
    throw new EvalSuiteNotFound(suiteId);
  }
  return suite;
}

export async function requireEvalSuiteVersion(
  repository: EvalSuiteRepositoryPort,
  orgId: string,
  suiteId: string,
  version: number,
): Promise<EvalSuiteVersion> {
  const row = await repository.getVersion(orgId, suiteId, version);
  if (row === null) {
    throw new EvalLabValidation('suite_version_not_found', { suiteId, version });
  }
  return row;
}

export async function assertUniqueEvalSuiteName(
  repository: EvalSuiteRepositoryPort,
  orgId: string,
  name: string,
  excludeSuiteId?: string,
): Promise<void> {
  const normalized = name.trim().toLowerCase();
  const suites = await repository.listSuites(orgId);
  for (const suite of suites) {
    if (excludeSuiteId !== undefined && suite.id === excludeSuiteId) {
      continue;
    }
    if (suite.name.trim().toLowerCase() === normalized) {
      throw new EvalSuiteConflict('suite_name_conflict', {
        name: name.trim(),
        suiteId: suite.id,
      });
    }
  }
}

export interface InsertEvalSuiteRecordInput {
  orgId: string;
  principal: UserPrincipal;
  name: string;
  description: string;
  sourceKind: EvalSuiteSourceKind;
  definition: EvalSuiteDefinition;
}

export async function insertEvalSuiteRecord(
  repository: EvalSuiteRepositoryPort,
  input: InsertEvalSuiteRecordInput,
): Promise<EvalSuiteVersion> {
  const name = input.name.trim();
  if (name.length === 0 || name.length > 120) {
    throw new EvalLabValidation('suite_name_invalid', { name: input.name });
  }
  if (input.description.length > 4000) {
    throw new EvalLabValidation('suite_description_invalid', { limit: 4000 });
  }
  const definition = assertEvalSuiteDefinitionValid({
    ...input.definition,
    name,
    description: input.description,
  });
  await assertUniqueEvalSuiteName(repository, input.orgId, name);
  const now = new Date().toISOString();
  const parsed = CreateEvalSuiteInputSchema.safeParse({
    id: crypto.randomUUID(),
    versionId: crypto.randomUUID(),
    name,
    description: input.description,
    sourceKind: input.sourceKind,
    definition,
    hash: evalSuiteHash(definition),
    createdByUserId: input.principal.userId,
    createdAt: now,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_create_invalid', { issues: parsed.error.issues });
  }
  try {
    return await repository.createSuite(input.orgId, parsed.data);
  } catch (error) {
    if (error instanceof EvalSuiteConflict) {
      throw error;
    }
    if (error instanceof ConflictException) {
      throw new EvalSuiteConflict('suite_conflict', { name });
    }
    throw error;
  }
}

export async function createEvalSuiteView(
  repository: EvalSuiteRepositoryPort,
  input: InsertEvalSuiteRecordInput,
): Promise<EvalSuiteView> {
  const version = await insertEvalSuiteRecord(repository, input);
  return toEvalSuiteView(await requireEvalSuite(repository, input.orgId, version.suiteId));
}
