import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type {
  CreateEvalSuiteVersionInput,
  EvalSuite,
  EvalSuiteSourceKind,
  EvalSuiteSummary,
  EvalSuiteVersion,
} from '@harnesys/contracts';
import { assertEvalSuiteDefinitionValid } from '../../domain/eval/eval-suite.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import { CreateEvalSuiteVersionUseCase } from './create-eval-suite-version.use-case.ts';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

class FakeSuiteRepository extends EvalSuiteRepositoryPort {
  constructor(private readonly suite: EvalSuite) {
    super();
  }
  override async listSuites(): Promise<EvalSuiteSummary[]> {
    return [];
  }
  override async getSuite(): Promise<EvalSuite | null> {
    return this.suite;
  }
  override async listVersions(): Promise<EvalSuiteVersion[]> {
    return [];
  }
  override async getVersion(): Promise<EvalSuiteVersion | null> {
    return null;
  }
  override async getLatestVersion(): Promise<EvalSuiteVersion | null> {
    return null;
  }
  override async createSuite(): Promise<EvalSuiteVersion> {
    throw new Error('not used');
  }
  override async createVersion(
    _orgId: string,
    _suiteId: string,
    input: CreateEvalSuiteVersionInput,
  ): Promise<EvalSuiteVersion> {
    return {
      id: input.id,
      orgId: 'org-1',
      suiteId: this.suite.id,
      version: this.suite.latestVersion + 1,
      hash: input.hash,
      definition: input.definition,
      createdByUserId: input.createdByUserId,
      createdAt: input.createdAt,
    };
  }
  override async deleteSuite(): Promise<void> {}
}

function suiteFixture(sourceKind: EvalSuiteSourceKind): EvalSuite {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    name: 'Suite',
    description: '',
    sourceKind,
    latestVersion: 1,
    createdByUserId: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function definitionWithCommand() {
  const definition = assertEvalSuiteDefinitionValid({
    schemaVersion: 1,
    name: 'Suite',
    description: '',
    tags: [],
    defaultRepeats: 1,
    scoring: {
      passRule: 'all_required',
      precedence: ['human', 'checker', 'judge'],
      judgeModelRef: null,
    },
    requirements: {},
    cases: [
      {
        id: 'case-1',
        title: 'Case',
        prompt: 'Prompt',
        workspace: { kind: 'none' },
        tags: [],
        criteria: [{ id: 'cmd', kind: 'command', argv: ['bun', 'test'], timeoutMs: 60000 }],
      },
    ],
  });
  return definition;
}

async function run(sourceKind: EvalSuiteSourceKind) {
  const useCase = new CreateEvalSuiteVersionUseCase(
    new FakeSuiteRepository(suiteFixture(sourceKind)),
    new NullLogger(),
  );
  return useCase.execute({
    orgId: 'org-1',
    suiteId: '11111111-1111-4111-8111-111111111111',
    principal: {
      kind: 'user',
      userId: 'user-1',
      orgId: 'org-1',
      capabilities: [],
      isHostAdmin: false,
    },
    baseVersion: 1,
    definition: definitionWithCommand(),
  });
}

describe('CreateEvalSuiteVersionUseCase command policy', () => {
  test('rejects command criteria on imported suites', async () => {
    await expect(run('imported')).rejects.toThrow('import_command_criteria_forbidden');
  });

  test('allows command criteria on custom suites', async () => {
    const version = await run('custom');
    expect(version.definition.cases[0]?.criteria[0]?.kind).toBe('command');
  });
});
