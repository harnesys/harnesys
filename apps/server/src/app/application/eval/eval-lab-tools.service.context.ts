import { Injectable } from '@harnesys/brix';
import type { CapabilityScope } from 'harnesys';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { AddEvalParticipantUseCase } from './add-eval-participant.use-case.ts';
import { CancelEvalBenchUseCase } from './cancel-eval-bench.use-case.ts';
import { CancelEvalParticipantUseCase } from './cancel-eval-participant.use-case.ts';
import { CompareEvalVariantsUseCase } from './compare-eval-variants.use-case.ts';
import { CreateEvalExperimentUseCase } from './create-eval-experiment.use-case.ts';
import { CreateEvalSuiteUseCase } from './create-eval-suite.use-case.ts';
import { CreateEvalSuiteVersionUseCase } from './create-eval-suite-version.use-case.ts';
import { CreateEvalVariantUseCase } from './create-eval-variant.use-case.ts';
import { DiffEvalVariantUseCase } from './diff-eval-variant.use-case.ts';
import { EvalLabPrincipalResolver } from './eval-lab-principal.resolver.ts';
import { ExportEvalSuiteUseCase } from './export-eval-suite.use-case.ts';
import { ForkEvalPresetUseCase } from './fork-eval-preset.use-case.ts';
import { GetEvalExperimentReportUseCase } from './get-eval-experiment-report.use-case.ts';
import { GetEvalPresetUseCase } from './get-eval-preset.use-case.ts';
import { GetEvalSuiteUseCase } from './get-eval-suite.use-case.ts';
import { GetEvalTrialTraceUseCase } from './get-eval-trial-trace.use-case.ts';
import { GetEvalVariantUseCase } from './get-eval-variant.use-case.ts';
import { GradeEvalTrialUseCase } from './grade-eval-trial.use-case.ts';
import { ImportEvalSuiteUseCase } from './import-eval-suite.use-case.ts';
import { ListEvalBenchesUseCase } from './list-eval-benches.use-case.ts';
import { ListEvalPresetsUseCase } from './list-eval-presets.use-case.ts';
import {
  ListEvalRunnerModelsUseCase,
  ListEvalRunnersUseCase,
} from './list-eval-runners.use-case.ts';
import { ListEvalSuitesUseCase } from './list-eval-suites.use-case.ts';
import { ListEvalVariantsUseCase } from './list-eval-variants.use-case.ts';
import { PromoteEvalVariantUseCase } from './promote-eval-variant.use-case.ts';
import { RemoveEvalParticipantUseCase } from './remove-eval-participant.use-case.ts';
import { RetryEvalTrialUseCase } from './retry-eval-trial.use-case.ts';
import { RunEvalParticipantUseCase } from './run-eval-participant.use-case.ts';
import { SetEvalVerdictUseCase } from './set-eval-verdict.use-case.ts';
import { StartEvalBenchUseCase } from './start-eval-bench.use-case.ts';
import { UpdateEvalParticipantUseCase } from './update-eval-participant.use-case.ts';

@Injectable()
export class EvalLabToolContext {
  constructor(
    readonly listPresetsUseCase: ListEvalPresetsUseCase,
    readonly getPresetUseCase: GetEvalPresetUseCase,
    readonly listSuitesUseCase: ListEvalSuitesUseCase,
    readonly getSuiteUseCase: GetEvalSuiteUseCase,
    readonly createSuiteUseCase: CreateEvalSuiteUseCase,
    readonly forkPresetUseCase: ForkEvalPresetUseCase,
    readonly createSuiteVersionUseCase: CreateEvalSuiteVersionUseCase,
    readonly importSuiteUseCase: ImportEvalSuiteUseCase,
    readonly exportSuiteUseCase: ExportEvalSuiteUseCase,
    readonly listRunnersUseCase: ListEvalRunnersUseCase,
    readonly listRunnerModelsUseCase: ListEvalRunnerModelsUseCase,
    readonly listVariantsUseCase: ListEvalVariantsUseCase,
    readonly getVariantUseCase: GetEvalVariantUseCase,
    readonly diffVariantUseCase: DiffEvalVariantUseCase,
    readonly createVariantUseCase: CreateEvalVariantUseCase,
    readonly createExperimentUseCase: CreateEvalExperimentUseCase,
    readonly addParticipantUseCase: AddEvalParticipantUseCase,
    readonly updateParticipantUseCase: UpdateEvalParticipantUseCase,
    readonly removeParticipantUseCase: RemoveEvalParticipantUseCase,
    readonly startExperimentUseCase: StartEvalBenchUseCase,
    readonly runParticipantUseCase: RunEvalParticipantUseCase,
    readonly retryTrialUseCase: RetryEvalTrialUseCase,
    readonly cancelParticipantUseCase: CancelEvalParticipantUseCase,
    readonly getReportUseCase: GetEvalExperimentReportUseCase,
    readonly compareUseCase: CompareEvalVariantsUseCase,
    readonly getTraceUseCase: GetEvalTrialTraceUseCase,
    readonly gradeTrialUseCase: GradeEvalTrialUseCase,
    readonly setVerdictUseCase: SetEvalVerdictUseCase,
    readonly cancelExperimentUseCase: CancelEvalBenchUseCase,
    readonly listExperimentsUseCase: ListEvalBenchesUseCase,
    readonly promoteVariantUseCase: PromoteEvalVariantUseCase,
    readonly principals: EvalLabPrincipalResolver,
    readonly audit: OrgAudit,
  ) {}

  async recordAudit(scope: CapabilityScope, action: string, resource: string): Promise<void> {
    await this.audit.append(
      scope.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: 'agent',
        actorId: scope.agentId.length > 0 ? scope.agentId : '_',
        viaNodeId: null,
        action,
        resource,
        result: 'ok',
      }),
    );
  }
}
