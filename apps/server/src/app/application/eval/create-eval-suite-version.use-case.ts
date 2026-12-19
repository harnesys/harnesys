import { ConflictException, Inject, Injectable, Logger } from '@harnesys/brix';
import {
  CreateEvalSuiteVersionInputSchema,
  type EvalSuiteDefinition,
  type EvalSuiteVersion,
} from '@harnesys/contracts';
import { EvalLabValidation, EvalSuiteConflict } from '../../domain/eval/eval-lab.error.ts';
import {
  assertEvalSuiteDefinitionValid,
  assertNoCommandCriteria,
  evalSuiteHash,
} from '../../domain/eval/eval-suite.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { assertUniqueEvalSuiteName, requireEvalSuite } from './eval-suite.helpers.ts';

export interface CreateEvalSuiteVersionRequest {
  orgId: string;
  suiteId: string;
  principal: UserPrincipal;
  baseVersion: number;
  definition: EvalSuiteDefinition;
}

@Injectable()
export class CreateEvalSuiteVersionUseCase {
  private readonly log: Logger;

  constructor(
    private readonly suites: EvalSuiteRepositoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-suite-version');
  }

  async execute(request: CreateEvalSuiteVersionRequest): Promise<EvalSuiteVersion> {
    const suite = await requireEvalSuite(this.suites, request.orgId, request.suiteId);
    if (request.baseVersion !== suite.latestVersion) {
      throw new EvalSuiteConflict('suite_version_conflict', {
        suiteId: request.suiteId,
        baseVersion: request.baseVersion,
        latestVersion: suite.latestVersion,
      });
    }
    const definition = assertEvalSuiteDefinitionValid(request.definition);
    if (suite.sourceKind === 'imported') {
      assertNoCommandCriteria(definition);
    }
    await assertUniqueEvalSuiteName(this.suites, request.orgId, definition.name, suite.id);
    const parsed = CreateEvalSuiteVersionInputSchema.safeParse({
      id: crypto.randomUUID(),
      baseVersion: request.baseVersion,
      definition,
      hash: evalSuiteHash(definition),
      createdByUserId: request.principal.userId,
      createdAt: new Date().toISOString(),
    });
    if (!parsed.success) {
      throw new EvalLabValidation('suite_version_invalid', { issues: parsed.error.issues });
    }
    try {
      return await this.suites.createVersion(request.orgId, request.suiteId, parsed.data);
    } catch (error) {
      if (error instanceof EvalSuiteConflict) {
        throw error;
      }
      if (error instanceof ConflictException) {
        this.log.warn(
          { orgId: request.orgId, suiteId: request.suiteId, error: error.message },
          'eval suite version conflict mapped',
        );
        throw new EvalSuiteConflict('suite_version_conflict', {
          suiteId: request.suiteId,
          baseVersion: request.baseVersion,
        });
      }
      throw error;
    }
  }
}
