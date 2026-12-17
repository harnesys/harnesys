import type {
  CreateEvalSuiteInput,
  CreateEvalSuiteVersionInput,
  EvalSuite,
  EvalSuiteSummary,
  EvalSuiteVersion,
} from '@harnesys/contracts';

export abstract class EvalSuiteRepositoryPort {
  abstract listSuites(orgId: string): Promise<EvalSuiteSummary[]>;
  abstract getSuite(orgId: string, suiteId: string): Promise<EvalSuite | null>;
  abstract listVersions(orgId: string, suiteId: string): Promise<EvalSuiteVersion[]>;
  abstract getVersion(
    orgId: string,
    suiteId: string,
    version: number,
  ): Promise<EvalSuiteVersion | null>;
  abstract getLatestVersion(orgId: string, suiteId: string): Promise<EvalSuiteVersion | null>;
  abstract createSuite(orgId: string, input: CreateEvalSuiteInput): Promise<EvalSuiteVersion>;
  abstract createVersion(
    orgId: string,
    suiteId: string,
    input: CreateEvalSuiteVersionInput,
  ): Promise<EvalSuiteVersion>;
  abstract deleteSuite(orgId: string, suiteId: string): Promise<void>;
}
